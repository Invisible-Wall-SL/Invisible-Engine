"""Frame to rig, the cut: one Flipbook frame into a rig template's parts and props (phase F1).

docs/design/frame-to-rig.md §4.3 and §4.3a. The Rigger has tracked the frame (🎥 Motion's
MediaPipe pass) and the author has picked it and moved any joint the tracker missed; this cuts it:

1. **SAM 2.1 hiera small**, prompted from the joints one part at a time (points along the part's
   bone, points on its neighbours as negatives, a box round its joints wide enough for baggy
   clothes), through onnxruntime — the service has no torch. The graphs are exported by
   `tools/frame-to-rig/export_models.py`.
2. **One partition** (`partition`): each pixel inside the character goes to the part it costs least,
   SAM's certainty weighed against how far the pixel lies from the part's shape from the joints (a
   bone, the face's hull), the costs filtered by the frame so the seams follow its edges. Black on
   black (a hoodie's sleeve on its body) SAM cannot tell apart, so the joints decide there; SAM's
   mask is never trusted at its own prompt box's edge. Two parts meeting at a joint split along it
   where SAM cannot tell them apart; the face is the head's; specks and holes join their neighbours.
   Every pixel ends in exactly one part.
   The **neck** is not prompted (SAM took the chain for it): it is the head's and the torso's skin
   below the jaw, above the shoulders and within the neck's width, cut off them by geometry, so the
   head turns on its own bone and the neck on the neck bone.
3. **Props**: MediaPipe's multiclass selfie segmenter (its accessories class, run as ONNX) finds
   worn things, each named by where it sits on the joints, grown by SAM and cut out of the parts
   under it, to ride a bone of its own. One on top of the head (hair or a hat) is never taken.

A frame drawn on an opaque background (a clip a video model made) has it taken off first
(`rig_frame_matte`: a key of the border's colour and SAM prompted with the pose on the CPU, or
BiRefNet on the GPU when the author asks), so the artist never cuts a clip out by hand.

Output, authoring scratch (never baked, rule 8), under `<client>/<project>/rig-from-frame/<job>/`:
`frame.png` (the frame at full size, with alpha), `track.json` (the joints as cut), `labels.png`
(8-bit, each pixel the index of its part or prop in `cut.json`'s `names`, 255 = not the character;
the author's touch-ups rewrite it), `labels.cut.png` (the same map as cut, never rewritten: what a
touch-up took off a part, `rig_frame_parts.not_own`), `overlay.png` and `cut.json`; for a frame whose background was taken off, `source.png` (the frame as
drawn, which the Rigger shows under the mask it brushes) and `cut.json`'s `matte`. Filling what each
part hides and packing the sheet is `rig_frame_parts.py` (F2b); the rig is the launcher's.

The models are not in the image (it stays lean): they are fetched once from R2
`_shared/models/rig-from-frame/<sha12>/` into the staging disk and refused unless their SHA-256 is
the one pinned in MODELS. `RIG_FROM_FRAME_MODELS` names a local folder holding them instead.
"""
from __future__ import annotations

import hashlib
import io
import json
import math
import os
import re
import threading
import time
from dataclasses import dataclass
from pathlib import Path

import cv2
import numpy as np
from PIL import Image, ImageDraw

import rig_frame_matte as M

MODEL_PREFIX = "_shared/models/rig-from-frame"
MODELS = {
    "encoder": ("sam2.1-hiera-small.encoder.onnx",
                "a6b59b874ffd6cfad1d3c9db86ecf2323c180f3ca0383749993594ec7cee1473", 138000438),  # pragma: allowlist secret (a SHA-256)
    "decoder": ("sam2.1-hiera-small.decoder.onnx",
                "86b3767f90bdd151de8d272436907e94390ca00cddb2fa6796077a37cde8ee17", 20742756),  # pragma: allowlist secret (a SHA-256)
    "segmenter": ("selfie-multiclass-256.onnx",
                  "2dab8dcf1affb01208d3b0143b2d42f64ce80f365a2113ece51ea3e772c23c8e", 16433759),  # pragma: allowlist secret (a SHA-256)
}
SAM_SIZE = 1024
MEAN = np.array([0.485, 0.456, 0.406], np.float32)
STD = np.array([0.229, 0.224, 0.225], np.float32)

# The template's `_l` is the PICTURE's left: the performer's right side (pose 12 / 14 / 16).
POSE = {
    "l": {"shoulder": 12, "elbow": 14, "wrist": 16, "hip": 24},
    "r": {"shoulder": 11, "elbow": 13, "wrist": 15, "hip": 23},
}
# The legs (MediaPipe 25–32), read only for a template that has them, by the same picture sides.
LEG_POSE = {
    "l": {"knee": 26, "ankle": 28, "heel": 30, "toe": 32},
    "r": {"knee": 25, "ankle": 27, "heel": 29, "toe": 31},
}
LEGS = ("thigh_l", "shin_l", "foot_l", "thigh_r", "shin_r", "foot_r")
# Cut only for a template with legs: Half body's pelvis slot stays in its torso, as it always was.
LEG_PARTS = ("pelvis", *LEGS)
# What the cut makes. A template names these as slots; front to back comes from its draw order.
CUT_PARTS = ("torso", "neck", "head", "upper_arm_l", "lower_arm_l", "hand_l",
             "upper_arm_r", "lower_arm_r", "hand_r", *LEG_PARTS)
REQUIRED_PARTS = ("torso", "head", "upper_arm_l", "lower_arm_l", "upper_arm_r", "lower_arm_r")
# The pelvis is the body below the waist, this share of the way from the shoulders to the hips; the
# torso stops there when the template has a pelvis to cut.
WAIST = 0.72
# A leg segment with less than this share of its bone inside the picture is not cut (a half-body
# picture's legs are guessed below its edge).
LEG_IN_PICTURE = 0.5
# Half widths of the legs' capsules, shares of the shoulders' width: a thigh (trousers) is about
# twice an upper arm, a shin between.
LEG_WIDTH = {"thigh": 0.22, "shin": 0.16}
# How far each part's box reaches past its joints, shares of the shoulders' width. SAM keeps inside
# its box: one as tight as the bone's capsule gave a baggy sleeve or trouser leg cut square down the
# box's edge, so a limb's box takes in its widest clothes (the partition distrusts the box's edge).
PAD = {"arm": 0.3, "thigh": 0.32, "shin": 0.3, "foot": 0.22, "torso": 0.15}
# Where along a limb segment its positive points may go, nearest the middle first: those inside a
# part drawn over it (an elbow on a knee, a forearm across a thigh or folded over its upper arm, a
# hand) are passed over.
ALONG = (0.5, 0.35, 0.65, 0.25, 0.75, 0.15, 0.85)
FINGERS = [(1, 2, 3, 4), (5, 6, 7, 8), (9, 10, 11, 12), (13, 14, 15, 16), (17, 18, 19, 20)]
# The neck is cut by geometry, not prompted: on a frame its skin is a sliver under the chin, often
# under a collar or a chain (the proof's neck prompt took the chain). Its half width is NECK_WIDTH
# of the jaw's corners (172, 397) apart, or NECK_SHOULDERS of the shoulders' when the head is
# turned and the jaw drawn short; a smaller piece than MIN_NECK_PX is left in the head.
NECK_WIDTH = 0.42
NECK_SHOULDERS = 0.2
MIN_NECK_PX = 40
# MediaPipe's multiclass selfie segmenter: background, hair, body-skin, face-skin, clothes, others
# (accessories). Apache-2.0.
ACCESSORY = 5
SEGMENTER_SIZE = 256
ACCESSORY_THRESHOLD = 0.3
MIN_PROP_PX = 60
EYE_BAND_UP = 0.6
EYE_BAND_SIDE = 0.15
BACKGROUND = 255
MAX_SIDE = 4096
JOB = re.compile(r"^[a-z0-9][a-z0-9-]{5,63}$")
# How an opaque frame's background is taken off, as an earlier Rigger asks: on the CPU, or by
# BiRefNet on the GPU (the CPU's when the GPU does not answer). The author's settings (`matte`,
# rig_frame_matte.settings_of) say it now, and more. A frame on transparency is cut as it is.
BACKGROUNDS = ("cpu", "gpu")
COLOURS = {
    "torso": (240, 200, 40), "neck": (255, 120, 0), "head": (40, 200, 255),
    "upper_arm_l": (60, 220, 60), "lower_arm_l": (30, 120, 255), "hand_l": (255, 60, 200),
    "upper_arm_r": (140, 255, 120), "lower_arm_r": (120, 170, 255), "hand_r": (255, 140, 230),
    "pelvis": (200, 120, 60), "thigh_l": (170, 60, 220), "shin_l": (60, 200, 190),
    "foot_l": (230, 230, 90), "thigh_r": (210, 140, 255), "shin_r": (140, 235, 220),
    "foot_r": (250, 250, 170),
}
PROP_COLOUR = (255, 255, 255)


# --- models -----------------------------------------------------------------------------------


def models_dir() -> Path:
    env = os.environ.get("RIG_FROM_FRAME_MODELS")
    if env:
        return Path(env)
    return Path(os.environ.get("ATLAS_STAGING", "/tmp/atlas-tool")) / "_models" / "rig-from-frame"


def sha256_file(p: Path) -> str:
    h = hashlib.sha256()
    with p.open("rb") as f:
        for chunk in iter(lambda: f.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


def model_file(kind: str, *, fetch=None) -> Path:
    """The local copy of one model, fetched from R2 the first time and checked against its pin."""
    name, sha, size = MODELS[kind]
    if not sha:
        raise RuntimeError(f"The {kind} model is not pinned yet (MODELS in rig_from_frame.py).")
    root = models_dir()
    local = root / name if os.environ.get("RIG_FROM_FRAME_MODELS") else root / sha[:12] / name
    if not (local.is_file() and local.stat().st_size == size):
        local.parent.mkdir(parents=True, exist_ok=True)
        key = f"{MODEL_PREFIX}/{sha[:12]}/{name}"
        if fetch is None:
            import storage

            if not storage.configured():
                raise RuntimeError(f"The {kind} model is not on this machine and R2 is not configured.")
            body = storage.get(key)
        else:
            body = fetch(key)
        if body is None:
            raise RuntimeError(f"The {kind} model is not on R2 ({key}).")
        tmp = local.with_suffix(".part")
        tmp.write_bytes(body)
        tmp.replace(local)
    got = sha256_file(local)
    if got != sha:
        local.unlink(missing_ok=True)
        raise RuntimeError(f"The {kind} model on disk is not the pinned one ({got[:12]} ≠ {sha[:12]}).")
    return local


_SESSIONS: dict[str, object] = {}
_SESSIONS_LOCK = threading.Lock()
# The sessions hold ~300 MB while loaded: dropped after this long with no cut, loaded again
# (~2.5 s) by the next one. A re-cut after a joint drag comes well inside it.
IDLE_RELEASE_S = 600
_IDLE: threading.Timer | None = None
# One cut at a time per process: each takes ~0.9 GB at its peak (the encoder at 1024²).
_RUN = threading.BoundedSemaphore(1)
RUN_WAIT_S = 90


def session(kind: str):
    """One onnxruntime session per model per process (a load reads ~175 MB; a cut takes seconds)."""
    with _SESSIONS_LOCK:
        if kind not in _SESSIONS:
            import onnxruntime as ort

            opts = ort.SessionOptions()
            # With its arena, onnxruntime peaks at ~1.8 GB and keeps ~1.7 GB after a cut; without,
            # ~0.9 GB and ~300 MB, at the same speed (measured on the cut of a 720² frame).
            opts.enable_cpu_mem_arena = False
            threads = int(os.environ.get("RIG_FROM_FRAME_THREADS") or 0)
            if threads > 0:
                opts.intra_op_num_threads = threads
            _SESSIONS[kind] = ort.InferenceSession(
                str(model_file(kind)), sess_options=opts, providers=["CPUExecutionProvider"])
        return _SESSIONS[kind]


def release_when_idle() -> None:
    """(Re)start the countdown that drops the sessions and the cached embedding."""
    global _IDLE

    def drop() -> None:
        with _SESSIONS_LOCK:
            _SESSIONS.clear()
            _EMBEDDING.clear()

    if _IDLE is not None:
        _IDLE.cancel()
    _IDLE = threading.Timer(IDLE_RELEASE_S, drop)
    _IDLE.daemon = True
    _IDLE.start()


_EMBEDDING: dict = {}


@dataclass
class Embedding:
    feat0: np.ndarray
    feat1: np.ndarray
    embed: np.ndarray
    size: tuple[int, int]


class Sam:
    """SAM 2.1 as `transformers`' Sam2Processor + Sam2Model call it, on onnxruntime: the picture
    resized to 1024² (Pillow bilinear, ImageNet-normalised), prompts scaled into it, one mask
    (`multimask_output=False`) whose 256² logits are resized back bilinearly."""

    def __init__(self, encoder, decoder):
        self.encoder, self.decoder = encoder, decoder

    def embed(self, rgb: np.ndarray) -> Embedding:
        """The picture's features; the last picture's are kept, so a re-cut of the same frame (a
        joint dragged) runs the prompts alone."""
        key = (id(self.encoder), rgb.shape, hashlib.sha1(rgb.tobytes()).hexdigest())
        if _EMBEDDING.get("key") == key:
            return _EMBEDDING["value"]
        h, w = rgb.shape[:2]
        x = np.asarray(Image.fromarray(rgb).resize((SAM_SIZE, SAM_SIZE), Image.BILINEAR), np.float32)
        x = ((x / 255.0 - MEAN) / STD).transpose(2, 0, 1)[None].astype(np.float32)
        f0, f1, emb = self.encoder.run(None, {"pixel_values": x})
        e = Embedding(f0, f1, emb, (h, w))
        _EMBEDDING.update(key=key, value=e)
        return e

    def logits(self, e: Embedding, pos, neg, box) -> np.ndarray:
        h, w = e.size
        k = np.array([SAM_SIZE / w, SAM_SIZE / h], np.float32)
        pts = np.array([[float(p[0]), float(p[1])] for p in [*pos, *neg]], np.float32) * k
        labels = np.array([1] * len(pos) + [0] * len(neg), np.int64)
        b = np.array(box, np.float32).reshape(2, 2) * k
        masks, _ = self.decoder.run(None, {
            "feat0": e.feat0, "feat1": e.feat1, "embed": e.embed,
            "points": pts[None, None], "labels": labels[None, None],
            "boxes": b.reshape(1, 1, 4),
        })
        return cv2.resize(masks[0, 0, 0].astype(np.float32), (w, h), interpolation=cv2.INTER_LINEAR)


def default_sam() -> Sam:
    return Sam(session("encoder"), session("decoder"))


def accessories(rgb: np.ndarray, seg) -> np.ndarray:
    """The segmenter's accessories confidence at the frame's size, as MediaPipe's ImageSegmenter
    makes it: the picture sampled onto 256² by an affine warp (no half-pixel shift, edges
    replicated), in [-1, 1]; the class logits soft-maxed, then resized up bilinearly."""
    h, w = rgb.shape[:2]
    m = np.array([[SEGMENTER_SIZE / w, 0, 0], [0, SEGMENTER_SIZE / h, 0]], np.float32)
    x = cv2.warpAffine(rgb.astype(np.float32), m, (SEGMENTER_SIZE, SEGMENTER_SIZE),
                       flags=cv2.INTER_LINEAR, borderMode=cv2.BORDER_REPLICATE) / 127.5 - 1
    (out,) = seg.run(None, {seg.get_inputs()[0].name: x[None].astype(np.float32)})
    z = out[0] - out[0].max(axis=-1, keepdims=True)
    p = np.exp(z) / np.exp(z).sum(axis=-1, keepdims=True)
    return cv2.resize(p[..., ACCESSORY].astype(np.float32), (w, h), interpolation=cv2.INTER_LINEAR)


# --- joints -----------------------------------------------------------------------------------


# How far outside the frame a tracked landmark may sit, in frame widths/heights: the tracker reports
# a joint past the edge a little, but one far past it would size every part's outline to it.
LANDMARK_REACH = (-1.0, 2.0)
# The pose landmarks the cut reads: face, arms, hands and hips (MediaPipe 0–24). The legs (25–32)
# are guessed far below a half-body picture on every frame, so they are neither read nor checked
# unless the template has legs (`legs`).
POSE_USED = 25
# A frame whose face the tracker lost (a hand over the chin, sunglasses) still gives every other
# part: its head is stood in (`stand_in_face`) from the pose's own head points (MediaPipe 0–10: the
# nose, eyes, ears and mouth corners), in eye-to-mouth lengths along the face from the eyes' middle,
# as the face mesh lies on a tracked frame: its forehead (mesh 10) FACE_TOP above, its chin (152)
# FACE_CHIN below, each jaw corner (172, 397) JAW_BELOW under its ear, its cheeks FACE_SIDE beyond
# the ears. Only the frame the head is cut from needs the face itself (`need_face`).
FACE_POINTS = 468
FACE_TOP = 0.8
FACE_CHIN = 1.75
JAW_BELOW = 0.9
FACE_SIDE = 0.25
# Eyes and mouth tracked closer than this share of the shoulders' width are the tracker's collapse:
# the head is stood in upright, its eye-to-mouth length FACE_UPRIGHT of the shoulders.
FACE_COLLAPSED = 0.05
FACE_UPRIGHT = 0.2


def _in_reach(*xy) -> bool:
    lo, hi = LANDMARK_REACH
    return all(isinstance(c, (int, float)) and math.isfinite(c) and lo <= c <= hi for c in xy)


def has_legs(names) -> bool:
    """Whether a template's slots (or a cut's parts) include a leg: the legs are read and cut then."""
    return any(n in LEGS for n in names)


def cut_parts(slots) -> list[str]:
    """The parts the cut makes for a template's slots: those of CUT_PARTS it names, the pelvis and the
    legs only when it has legs."""
    legs = has_legs(slots)
    return [p for p in CUT_PARTS if p in slots and (legs or p not in LEG_PARTS)]


def stand_in_face(P, sh_w: float) -> np.ndarray:
    """A face mesh's stand-in on a frame whose face is not tracked, from the pose's head points `P`
    (pixels): the points the cut reads by index where the pose puts them (the nose, the eyes'
    corners and lids, the jaw), the rest round the head's outline (forehead, cheeks, jaw corners,
    chin). `sh_w` is the shoulders' width."""
    p = {k: np.array(P[k][:2], float) for k in range(11)}
    eyes = (p[2] + p[5]) / 2
    d = (p[9] + p[10]) / 2 - eyes
    n = float(np.linalg.norm(d))
    L, u = (FACE_UPRIGHT * sh_w, np.array([0.0, 1.0])) if n < FACE_COLLAPSED * sh_w else (n, d / n)
    # Across the face, toward the performer's right ear (pose 8; the left is 7).
    a = np.array([-u[1], u[0]])

    def cheek(ear: int, toward: float):
        r = p[ear] - eyes
        c = float(r @ a)
        return eyes + (c + (np.sign(c) or toward) * FACE_SIDE * L) * a + float(r @ u) * u

    top, chin = eyes - FACE_TOP * L * u, eyes + FACE_CHIN * L * u
    jaw_r, jaw_l = p[8] + JAW_BELOW * L * u, p[7] + JAW_BELOW * L * u
    ring = np.array([top, cheek(8, 1.0), jaw_r, chin, jaw_l, cheek(7, -1.0), top])
    s = np.concatenate([[0.0], np.cumsum(np.linalg.norm(np.diff(ring, axis=0), axis=1))])
    t = np.linspace(0.0, s[-1], FACE_POINTS, endpoint=False)
    F = np.stack([np.interp(t, s, ring[:, 0]), np.interp(t, s, ring[:, 1])], axis=1)
    lid = 0.1 * L * u
    for i, q in {1: p[0], 168: eyes, 10: top, 152: chin, 172: jaw_r, 397: jaw_l,
                 33: p[6], 133: p[4], 159: p[5] - lid, 145: p[5] + lid,
                 263: p[3], 362: p[1], 386: p[2] - lid, 374: p[2] + lid}.items():
        F[i] = q
    return F


def need_face(j: dict, frame) -> None:
    """The head carries the face (its eyes, mouth and brows are placed on it): the frame it is cut
    from needs the face tracked, not stood in. Refused naming that frame (its clip index `frame`,
    None when not known) and how to pick another."""
    if not j["face_tracked"]:
        at = f"frame {frame}" if isinstance(frame, int) else "this frame"
        raise ValueError(f"The head is cut from {at}, where no face is tracked: click the head's "
                         "frame chip in the Parts list, then a frame where the face shows.")


def joints_of(frame: dict, w: int, h: int, legs: bool = False) -> dict:
    """The frame's joints in pixels, by template side, from one 🎥 Motion track frame; with `legs`,
    the knees, ankles, heels and toes too (checked in reach as the rest are). The face is the
    tracked mesh, or on a frame without one (or with one tracked far outside the picture) its
    stand-in (`face_tracked` False): such a frame gives every part but the head."""
    pose = (frame.get("pose") or {}).get("landmarks") or []
    if len(pose) != 33 or any(p is None for p in pose):
        raise ValueError("The frame has no body tracked: pick another frame.")
    pose = pose if legs else pose[:POSE_USED]
    if not all(_in_reach(p[0], p[1]) for p in pose):
        raise ValueError("The frame's body is tracked far outside the picture: pick another frame.")
    P = [(float(x) * w, float(y) * h, float(v)) for x, y, v in pose]
    j: dict = {"pose": P}
    for s, ids in (*POSE.items(), *(LEG_POSE.items() if legs else ())):
        for name, i in ids.items():
            j[f"{name}_{s}"] = np.array(P[i][:2])
    hands = {}
    for hand in frame.get("hands") or []:
        lm = hand["landmarks"]
        if len(lm) != 21 or not all(_in_reach(x, y) for x, y in lm):
            continue
        pts = np.array([(float(x) * w, float(y) * h) for x, y in lm])
        # Each hand goes to the side of the nearer pose wrist (as rigMotionHand does).
        side = min("lr", key=lambda s: np.linalg.norm(pts[0] - j[f"wrist_{s}"]))
        if side not in hands:
            hands[side] = {"pts": pts}
    j["hands"] = hands
    face = (frame.get("face") or {}).get("landmarks") or []
    j["face_tracked"] = (len(face) >= FACE_POINTS and all(p is not None for p in face)
                         and all(_in_reach(p[0], p[1]) for p in face))
    j["face"] = (np.array([(float(p[0]) * w, float(p[1]) * h) for p in face]) if j["face_tracked"]
                 else stand_in_face(P, float(np.linalg.norm(j["shoulder_l"] - j["shoulder_r"]))))
    return j


def expand(pts, pad: float, w: int, h: int):
    x0, y0 = pts.min(axis=0) - pad
    x1, y1 = pts.max(axis=0) + pad
    return [max(0.0, float(x0)), max(0.0, float(y0)), min(w - 1.0, float(x1)), min(h - 1.0, float(y1))]


def wrist(j: dict, s: str):
    return j["hands"][s]["pts"][0] if s in j["hands"] else j[f"wrist_{s}"]


def in_picture(a, b, w: int, h: int) -> float:
    """The share of segment a → b inside the picture."""
    pts = np.asarray(a, float) + (np.asarray(b, float) - a) * np.linspace(0, 1, 21)[:, None]
    return float(((pts[:, 0] >= 0) & (pts[:, 0] < w) & (pts[:, 1] >= 0) & (pts[:, 1] < h)).mean())


def _seg_dists(p: np.ndarray, a, b) -> np.ndarray:
    """Each point's (rows of `p`) distance from segment a → b."""
    a, b = np.asarray(a, float), np.asarray(b, float)
    ab = b - a
    t = np.clip(((p - a) @ ab) / max(1e-6, float(ab @ ab)), 0, 1)
    return np.linalg.norm(p - (a + t[:, None] * ab), axis=1)


def _seg_dist(p, a, b) -> float:
    ab = np.asarray(b, float) - a
    t = float(np.clip(((p - a) @ ab) / max(1e-6, float(ab @ ab)), 0, 1))
    return float(np.linalg.norm(p - (a + t * ab)))


def arm_pieces(j: dict, sh_w: float, sides: str = "lr") -> list[tuple]:
    """The arms and hands as capsules `(a, b, r)` (a hand a disc round its points): what may be drawn
    over a leg or the pelvis. Per side: its upper arm, its forearm, its hand when tracked."""
    out = []
    for s in sides:
        S, E, Wr = j[f"shoulder_{s}"], j[f"elbow_{s}"], wrist(j, s)
        out += [(S, E, 0.13 * sh_w), (E, Wr, 0.1 * sh_w)]
        if s in j["hands"]:
            pts = j["hands"][s]["pts"]
            c = pts.mean(axis=0)
            out.append((c, c, float(np.linalg.norm(pts - c, axis=1).max())))
    return out


def _clear(p, pieces) -> bool:
    return all(_seg_dist(p, a, b) > r for a, b, r in pieces)


def along_clear(a, b, pieces, n: int = 3) -> list:
    """Up to `n` points along a → b (ALONG, the middle first) outside every piece; the middle
    when none is."""
    a, b = np.asarray(a, float), np.asarray(b, float)
    pts = [a + (b - a) * t for t in ALONG]
    clear = [p for p in pts if _clear(p, pieces)][:n]
    return clear or [pts[0]]


def crossing(a, b, half: float, pieces) -> list:
    """A negative point on each piece drawn across segment a → b (within `half` of it, plus the
    piece's own half width): the piece's axis point nearest the segment, so SAM keeps it out."""
    a, b = np.asarray(a, float), np.asarray(b, float)
    seg = a + (b - a) * np.linspace(0, 1, 21)[:, None]
    out = []
    for pa, pb, r in pieces:
        ax = np.asarray(pa, float) + (np.asarray(pb, float) - pa) * np.linspace(0, 1, 21)[:, None]
        d = np.linalg.norm(ax[:, None, :] - seg[None, :, :], axis=2)
        k = np.unravel_index(int(np.argmin(d)), d.shape)
        if d[k] <= half + r:
            out.append(ax[k[0]])
    return out


def leg_capsules(j: dict, sh_w: float) -> dict:
    """Each thigh and shin as a capsule `(a, b, r)` round its bone."""
    return {f"{k}_{s}": (j[f"{a}_{s}"], j[f"{b}_{s}"], LEG_WIDTH[k] * sh_w)
            for s in "lr" for k, a, b in (("thigh", "hip", "knee"), ("shin", "knee", "ankle"))}


def leg_prompts(j: dict, shape, parts, sh_w: float, torso_c) -> dict:
    """The legs' and the pelvis's prompts: each segment's positive points along its bone, clear of
    an arm or a hand drawn over it, that arm's or hand's axis as a negative; a box round its joints
    padded by the leg's width. A segment mostly outside the picture is not prompted."""
    h, w = shape
    pieces = arm_pieces(j, sh_w)
    capsules = leg_capsules(j, sh_w)

    def others(seg):
        """What may be drawn over leg segment `seg`: the arms and hands, and the other leg segments
        (a knee's end over its shin's top, a crossed leg)."""
        return pieces + [c for n, c in capsules.items() if n != seg]

    out = {}
    for s in "lr":
        Hp, K, A = j[f"hip_{s}"], j[f"knee_{s}"], j[f"ankle_{s}"]
        T, He = j[f"toe_{s}"], j[f"heel_{s}"]
        th = along_clear(Hp, K, others(f"thigh_{s}"))
        sn = along_clear(K, A, others(f"shin_{s}"))
        foot_c = A + (T - A) * 0.55
        if f"thigh_{s}" in parts and in_picture(Hp, K, w, h) >= LEG_IN_PICTURE:
            out[f"thigh_{s}"] = (th, [sn[0], torso_c, *crossing(Hp, K, LEG_WIDTH["thigh"] * sh_w, pieces)],
                                 expand(np.array([Hp, K]), PAD["thigh"] * sh_w, w, h))
        if f"shin_{s}" in parts and in_picture(K, A, w, h) >= LEG_IN_PICTURE:
            out[f"shin_{s}"] = (sn, [th[0], foot_c, *crossing(K, A, LEG_WIDTH["shin"] * sh_w, pieces)],
                                expand(np.array([K, A]), PAD["shin"] * sh_w, w, h))
        if f"foot_{s}" in parts and in_picture(A, T, w, h) >= LEG_IN_PICTURE:
            out[f"foot_{s}"] = ([foot_c, A + (T - A) * 0.85, He], [K + (A - K) * 0.6],
                                expand(np.array([A, T, He]), PAD["foot"] * sh_w, w, h))
    if "pelvis" in parts:
        hip_mid = (j["hip_l"] + j["hip_r"]) / 2
        sh_mid = (j["shoulder_l"] + j["shoulder_r"]) / 2
        waist = sh_mid + (hip_mid - sh_mid) * WAIST
        thighs = [capsules[f"thigh_{s}"] for s in "lr"]
        pos = along_clear(waist + (hip_mid - waist) * 0.1, hip_mid, pieces + thighs)
        ends = [j["hip_l"] + (j["hip_r"] - j["hip_l"]) * t for t in (0.0, 1.0)]
        if in_picture(waist, hip_mid, w, h) >= LEG_IN_PICTURE:
            out["pelvis"] = (pos, [torso_c, *(j[f"hip_{s}"] + (j[f"knee_{s}"] - j[f"hip_{s}"]) * 0.6
                                               for s in "lr")],
                             expand(np.array([waist + (j["shoulder_l"] - sh_mid) * 0.6,
                                              waist + (j["shoulder_r"] - sh_mid) * 0.6, *ends]),
                                    0.15 * sh_w, w, h))
    return out


def prompts(j: dict, shape, parts) -> dict:
    """Per part: positive points, negative points and a box, from the joints alone."""
    h, w = shape
    sh_w = float(np.linalg.norm(j["shoulder_l"] - j["shoulder_r"]))
    F = j["face"]
    chin, top = F[152], F[10]
    head_top = top + (top - chin) * 0.35
    sh_mid = (j["shoulder_l"] + j["shoulder_r"]) / 2
    hip_mid = (j["hip_l"] + j["hip_r"]) / 2
    hip_mid[1] = min(hip_mid[1], h - 2)
    torso_c = sh_mid + (hip_mid - sh_mid) * 0.45
    hand_c = {s: hd["pts"][[0, 5, 9, 13, 17]].mean(axis=0) for s, hd in j["hands"].items()}
    legs = has_legs(parts)
    out = leg_prompts(j, shape, parts, sh_w, torso_c) if legs else {}
    pad = PAD["arm"] * sh_w

    capsules = leg_capsules(j, sh_w) if legs else {}

    def under(a, b, r):
        """The legs an arm segment lies over, each a negative at its own clear point (an elbow on a
        knee, a forearm across it): SAM keeps the arm off the trousers under it."""
        return [out[n][0][0] for n, (p, q, half) in capsules.items() if n in out
                and _seg_dist(out[n][0][0], a, b) > r and crossing(p, q, half, [(a, b, r)])]

    # An arm's points are kept off what is drawn over it, as a leg's are: its own forearm folded
    # across it (an elbow on a knee, the fist at the chin), a hand, the other arm.
    hands = [p for s in "lr" for p in arm_pieces(j, sh_w, s)[2:]]
    for s in "lr":
        S, E, Wr = j[f"shoulder_{s}"], j[f"elbow_{s}"], wrist(j, s)
        hc = hand_c.get(s, Wr)
        fore = (E, Wr, 0.1 * sh_w)
        other = arm_pieces(j, sh_w, "r" if s == "l" else "l")[:2]
        ua = along_clear(S, E, [fore, *hands, *other])
        la = along_clear(E, Wr, [*hands, *other])
        bare = [p for p in ua if _clear(p, [fore])][:1]
        out[f"upper_arm_{s}"] = (ua, [la[0], hc, torso_c, *under(S, E, 0.13 * sh_w)],
                                 expand(np.array([S, E]), pad, w, h))
        out[f"lower_arm_{s}"] = (la, [*bare, hc, torso_c, *under(E, Wr, 0.1 * sh_w)],
                                 expand(np.array([E, Wr]), pad, w, h))
        if s in j["hands"]:
            pts = j["hands"][s]["pts"]
            pos = [hc, pts[6], pts[10], pts[14], pts[3]]
            out[f"hand_{s}"] = (pos, [la[0], torso_c], expand(pts, 0.1 * sh_w, w, h))
    out["head"] = (
        [F[1], F[168], F[10], head_top, F[152] + (F[1] - F[152]) * 0.2],
        [sh_mid + (hip_mid - sh_mid) * 0.15, *hand_c.values()],
        expand(np.vstack([F, head_top[None]]), 0.15 * sh_w, w, h),
    )
    # With a pelvis cut the torso stops at the waist, the pelvis below it kept out.
    pelvis = [out["pelvis"][0][0]] if "pelvis" in out else []
    low = ([j[f"shoulder_{s}"] + (j[f"hip_{s}"] - j[f"shoulder_{s}"]) * WAIST for s in "lr"]
           if pelvis else [j["hip_l"], j["hip_r"]])
    out["torso"] = (
        [torso_c, sh_mid + (hip_mid - sh_mid) * (0.6 if pelvis else 0.75), sh_mid + (hip_mid - sh_mid) * 0.2],
        [F[1], *hand_c.values(), *(j[f"elbow_{s}"] for s in "lr"), *pelvis],
        expand(np.array([j["shoulder_l"], j["shoulder_r"], *low, nape(j)]), PAD["torso"] * sh_w, w, h),
    )
    return {k: v for k, v in out.items() if k in parts}


# --- the partition ------------------------------------------------------------------------------

# A pixel's cost for a part: how unsure SAM is that it is the part's (-log P of its logit), plus
# GEO_WEIGHT per reach (REACH, of the shoulders' width) it lies past the part's own shape from the
# joints (its bone, the face's hull), less FRONT_BONUS for the front-most part (graded down the draw
# order: an arm over the body keeps what both claim). Each pixel goes to the part it costs least.
# Black on black (a hoodie's sleeve on its body) SAM cannot tell apart: the joints decide there.
GEO_WEIGHT = 1.5
FRONT_BONUS = 0.3
REACH = {"upper_arm": 0.17, "lower_arm": 0.14, "hand": 0.04, "thigh": 0.24, "shin": 0.2,
         "foot": 0.12, "torso": 0.1, "pelvis": 0.15, "head": 0.06}
ROOT_REACH = 0.5
COST_CAP = 8.0
# SAM keeps inside the box it is prompted with, so its mask's edge within BOX_BAND (of the shoulders'
# width) of that box is the box's, not the picture's: unknown there, and outside it.
BOX_BAND = 0.04
# Where SAM is unsure (|logit| under JOINT_SURE, weighed by its square) the costs are filtered by the
# frame itself (He, Sun and Tang's guided filter over GUIDE_RADIUS of its longer side, GUIDE_EPS): a
# seam SAM draws on its 256² grid follows the picture's edges.
GUIDE_RADIUS = 0.012
GUIDE_EPS = 2e-3
# Two parts meeting at a joint are split by the joints where SAM's logits for them lie within
# JOINT_SURE: it cannot tell one sleeve or one trouser leg apart (real SAM is ±5–15 where sure).
JOINT_SURE = 4.0
# A piece of a part off its biggest joins the neighbour it touches most (a speck, a hole in another
# part), but one a part drawn in front of it cuts off (a forearm laid across a thigh) stays the part's
# when it is no speck (SPLIT_MIN_PX) and SPLIT_INSIDE of it lies within the part's reach: that is the
# limb going on behind, not a stray island.
SPLIT_INSIDE = 0.6
SPLIT_MIN_PX = 150
# After the props and the neck are cut out of the parts: what they leave of a part, or a prop's crumb,
# under SPECK of the character (SPECK_PX at least) joins its neighbour.
SPECK = 0.0004
SPECK_PX = 24


def nape(j: dict) -> np.ndarray:
    """Halfway up the neck: the torso reaches this far (the slope from the neck to a shoulder, a
    collar, a hood are the body's; the neck is cut off it after)."""
    jaw, base, _ = neck_axis(j)
    return base + (jaw - base) * 0.5


def reaches(j: dict, shape, parts) -> dict:
    """Per part, a function giving each pixel's distance from the part's shape from the joints
    alone, in the part's reaches (REACH; made one part at a time, as the partition needs them): a
    limb's bone (an upper arm or a thigh reaching ROOT_REACH as far past its
    shoulder or hip on the body's side: a collar, a hood, the slope to the neck, the crotch are the
    body's, a deltoid's cap the arm's), a hand's or a foot's points, the face's hull
    with the crown above it, the torso's and the pelvis's outline through the shoulders, the nape,
    the waist and the hips."""
    h, w = shape
    sh_w = float(np.linalg.norm(j["shoulder_l"] - j["shoulder_r"]))
    yy, xx = np.mgrid[0:h, 0:w].astype(np.float32) + np.float32(0.5)

    def bone(a, b, twin=None):
        """Distance from bone a → b; past its root `a` toward its `twin` joint (the other shoulder or
        hip) ROOT_REACH as far."""
        a, b = np.asarray(a, np.float32), np.asarray(b, np.float32)
        ab = b - a
        t = ((xx - a[0]) * ab[0] + (yy - a[1]) * ab[1]) / max(1e-6, float(ab @ ab))
        tc = np.clip(t, 0, 1)
        d = np.hypot(xx - (a[0] + tc * ab[0]), yy - (a[1] + tc * ab[1]))
        if twin is None:
            return d
        m = np.asarray(twin, np.float32) - a
        inward = (xx - a[0]) * m[0] + (yy - a[1]) * m[1] > 0
        return np.where((t < 0) & inward, d / ROOT_REACH, d)

    def hull(pts):
        m = np.zeros((h, w), np.uint8)
        cv2.fillPoly(m, [cv2.convexHull(np.asarray(pts, np.float32)).astype(np.int32)], 1)
        return cv2.distanceTransform(1 - m, cv2.DIST_L2, 5)

    F = j["face"]
    crown = F[10] + (F[10] - F[152]) * 0.35
    hip_mid = (j["hip_l"] + j["hip_r"]) / 2
    waist = {s: j[f"shoulder_{s}"] + (j[f"hip_{s}"] - j[f"shoulder_{s}"]) * WAIST for s in "lr"}
    low = waist if "pelvis" in parts else {s: j[f"hip_{s}"] for s in "lr"}
    shape_of = {
        "head": ("head", lambda: hull(np.vstack([F, crown[None]]))),
        "torso": ("torso", lambda: hull([j["shoulder_l"], j["shoulder_r"], low["r"], low["l"], nape(j)])),
        "pelvis": ("pelvis", lambda: hull([waist["l"], waist["r"], j["hip_r"], j["hip_l"], hip_mid])),
    }
    for s in "lr":
        o = "r" if s == "l" else "l"
        S, E = j[f"shoulder_{s}"], j[f"elbow_{s}"]
        shape_of[f"upper_arm_{s}"] = ("upper_arm", lambda S=S, E=E, o=o: bone(S, E, j[f"shoulder_{o}"]))
        shape_of[f"lower_arm_{s}"] = ("lower_arm", lambda E=E, s=s: bone(E, wrist(j, s)))
        if s in j["hands"]:
            shape_of[f"hand_{s}"] = ("hand", lambda s=s: hull(j["hands"][s]["pts"]))
        if "knee_l" in j:
            Hp, K, A = j[f"hip_{s}"], j[f"knee_{s}"], j[f"ankle_{s}"]
            shape_of[f"thigh_{s}"] = ("thigh", lambda Hp=Hp, K=K, o=o: bone(Hp, K, j[f"hip_{o}"]))
            shape_of[f"shin_{s}"] = ("shin", lambda K=K, A=A: bone(K, A))
            shape_of[f"foot_{s}"] = ("foot", lambda s=s, A=A: hull([A, j[f"heel_{s}"], j[f"toe_{s}"]]))
    return {n: (lambda make=make, r=max(1.0, REACH[kind] * sh_w): make() / r)
            for n, (kind, make) in shape_of.items() if n in parts}


def box_trust(box, shape, band: float) -> np.ndarray:
    """1 inside the prompt's box, falling to 0 over `band` px to its edges and 0 outside: there
    SAM's mask ends because the box does. An edge on the picture's own edge cuts nothing."""
    h, w = shape
    x0, y0, x1, y1 = (float(v) for v in box)
    xs = np.arange(w, dtype=np.float32) + 0.5
    ys = np.arange(h, dtype=np.float32) + 0.5
    dx = np.full(w, np.inf, np.float32)
    dy = np.full(h, np.inf, np.float32)
    if x0 > 0.5:
        dx = np.minimum(dx, xs - x0)
    if x1 < w - 1.5:
        dx = np.minimum(dx, x1 + 1 - xs)
    if y0 > 0.5:
        dy = np.minimum(dy, ys - y0)
    if y1 < h - 1.5:
        dy = np.minimum(dy, y1 + 1 - ys)
    return np.clip(np.minimum(dy[:, None], dx[None, :]) / band, 0, 1).astype(np.float32)


def guided(I: np.ndarray, p: np.ndarray, r: int, eps: float) -> np.ndarray:
    """`p` filtered by the guide `I` (He, Sun and Tang): locally a linear function of the guide, so
    a step in `p` lands on the guide's edge."""
    k = (2 * r + 1, 2 * r + 1)

    def box(x):
        return cv2.boxFilter(x, -1, k, borderType=cv2.BORDER_REFLECT)

    mI, mp = box(I), box(p)
    a = (box(I * p) - mI * mp) / (box(I * I) - mI * mI + eps)
    return box(a) * I + box(mp - a * mI)


def joint_cuts(label: np.ndarray, names: list[str], j: dict, trusted: dict) -> None:
    """Two parts that meet at a joint (upper arm and forearm at the elbow, forearm and hand at the
    wrist, thigh and shin at the knee, shin and foot at the ankle, torso and pelvis at the waist)
    split what of them shows by the nearer of their bones: across a straight limb at the joint, along
    a bent one's crease, and a bone folded back along the other (a squat's thigh drawn over its shin)
    keeps no more than its own length; past the bend, where both bones are as near, the line through
    the joint halving their angle decides. Only where SAM cannot tell them apart (their logits
    within JOINT_SURE, or neither claims the pixel): a pixel SAM gives one of them surely (a knee's
    end over its shin's top in a squat, a shoe under its trouser) stays as SAM says. In place."""
    pairs = []
    for s in "lr":
        S, E, Wr = j[f"shoulder_{s}"], j[f"elbow_{s}"], wrist(j, s)
        pairs.append((f"upper_arm_{s}", f"lower_arm_{s}", E, S, Wr))
        if s in j["hands"]:
            pairs.append((f"lower_arm_{s}", f"hand_{s}", Wr, E, j["hands"][s]["pts"][9]))
        if "knee_l" in j:
            K, A = j[f"knee_{s}"], j[f"ankle_{s}"]
            pairs.append((f"thigh_{s}", f"shin_{s}", K, j[f"hip_{s}"], A))
            pairs.append((f"shin_{s}", f"foot_{s}", A, K, j[f"toe_{s}"]))
    if "pelvis" in names:
        sh_mid = (j["shoulder_l"] + j["shoulder_r"]) / 2
        hip_mid = (j["hip_l"] + j["hip_r"]) / 2
        pairs.append(("torso", "pelvis", sh_mid + (hip_mid - sh_mid) * WAIST, sh_mid, hip_mid))
    for a, b, J, to_a, to_b in pairs:
        if a not in names or b not in names:
            continue
        da, db = np.asarray(to_a, float) - J, np.asarray(to_b, float) - J
        na, nb = float(np.linalg.norm(da)), float(np.linalg.norm(db))
        if na < 1e-6 or nb < 1e-6:
            continue
        n = da / na - db / nb
        if float(np.linalg.norm(n)) < 1e-3:
            continue
        ia, ib = names.index(a), names.index(b)
        ta, tb = trusted[a], trusted[b]
        ys, xs = np.nonzero(((label == ia) | (label == ib))
                            & ((np.abs(ta - tb) <= JOINT_SURE) | ((ta <= 0) & (tb <= 0))))
        p = np.stack([xs + 0.5, ys + 0.5], axis=1)
        near = _seg_dists(p, J, np.asarray(to_a, float)) - _seg_dists(p, J, np.asarray(to_b, float))
        side = (p - J) @ n > 0
        label[ys, xs] = np.where(near < -0.5, ia, np.where(near > 0.5, ib, np.where(side, ia, ib)))


def face_first(label: np.ndarray, names: list[str], j: dict, trusted: dict, vis: np.ndarray) -> int:
    """The face is the head's, never split: inside its hull a part drawn behind the head (the hood,
    the neck, the torso) gives its pixels to the head, and one drawn in front (a hand at the chin)
    keeps only those SAM says are its own. In place; returns the pixels given."""
    if "head" not in names:
        return 0
    h, w = label.shape
    sh_w = float(np.linalg.norm(j["shoulder_l"] - j["shoulder_r"]))
    core = np.zeros((h, w), np.uint8)
    cv2.fillPoly(core, [cv2.convexHull(j["face"].astype(np.float32)).astype(np.int32)], 1)
    # The mesh's hull is the face; a stand-in's (no face tracked) is a guess, kept well inside.
    e = 2 if j["face_tracked"] else max(2, int(0.04 * sh_w))
    core = cv2.erode(core, np.ones((2 * e + 1, 2 * e + 1), np.uint8)).astype(bool) & vis
    ih = names.index("head")
    take = core & (label > ih)
    for i in range(ih):
        on = core & (label == i)
        if on.any():
            take |= on & (trusted[names[i]] <= 0)
    label[take] = ih
    return int(take.sum())


def tidy(label: np.ndarray, names: list[str], within: dict) -> int:
    """Each part keeps its biggest piece, and a big one a part in front of it cuts off it within its
    reach (`within`); every other piece (a speck, a hole) joins the neighbour it touches most. In
    place; returns the pixels moved."""
    moved = 0
    for i, n in enumerate(names):
        k, comp, st, _ = cv2.connectedComponentsWithStats((label == i).astype(np.uint8), connectivity=8)
        if k <= 2:
            continue
        keep = 1 + int(np.argmax(st[1:, cv2.CC_STAT_AREA]))
        for c in range(1, k):
            if c == keep:
                continue
            x, y, bw, bh, area = (int(v) for v in st[c])
            y0, y1, x0, x1 = max(0, y - 1), y + bh + 1, max(0, x - 1), x + bw + 1
            piece = comp[y0:y1, x0:x1] == c
            ring = cv2.dilate(piece.astype(np.uint8), np.ones((3, 3), np.uint8)).astype(bool) & ~piece
            sub = label[y0:y1, x0:x1]
            nb = sub[ring]
            nb = nb[(nb >= 0) & (nb != i)]
            if not nb.size:
                continue
            if (area >= SPLIT_MIN_PX and bool((nb < i).any())
                    and float(within[n][y0:y1, x0:x1][piece].mean()) >= SPLIT_INSIDE):
                continue
            sub[piece] = np.bincount(nb).argmax()
            moved += area
    return moved


def partition(logits: dict, alpha: np.ndarray, order: list[str], j: dict, boxes: dict,
              picture: np.ndarray) -> tuple[dict, dict]:
    """Every visible pixel to exactly one part (`order` is front to back): the part it costs least,
    SAM's logits (trusted inside each prompt's box) weighed against the joints' shapes, the costs
    filtered by the picture so seams follow its edges; then the joints cut each limb, the face is
    the head's, and specks and holes join their neighbours."""
    vis = alpha > 127
    h, w = alpha.shape
    names = [n for n in order if n in logits]
    sh_w = float(np.linalg.norm(j["shoulder_l"] - j["shoulder_r"]))
    band = max(2.0, BOX_BAND * sh_w)
    reach_of = reaches(j, (h, w), names)
    guide = cv2.cvtColor(picture, cv2.COLOR_RGB2GRAY).astype(np.float32) / 255.0
    radius = max(2, int(round(GUIDE_RADIUS * max(h, w))))
    best = np.full((h, w), np.inf, np.float32)
    label = np.full((h, w), -1, np.int16)
    trusted, within = {}, {}
    claimed = np.zeros((h, w), bool)
    for n in names:
        trusted[n] = (logits[n] * box_trust(boxes[n], (h, w), band)).astype(np.float32)
        claimed |= trusted[n] > 0
    for i, n in enumerate(names):
        t = trusted[n]
        reach = reach_of[n]()
        within[n] = reach <= 1
        geo = GEO_WEIGHT * np.minimum(np.maximum(reach - 1, 0), COST_CAP)
        # A pixel no mask claims (an outline every mask left out) goes by the joints alone.
        cost = np.where(claimed, np.minimum(np.logaddexp(0, -t), COST_CAP) + geo
                        - FRONT_BONUS * (len(names) - 1 - i) / max(1, len(names) - 1),
                        geo).astype(np.float32)
        # The picture shapes a seam where SAM is unsure; where it is sure its mask stands (with the
        # part's drawn outline, which the picture's edges alone would give the darker neighbour).
        sure = np.minimum(np.abs(t) / JOINT_SURE, 1) ** 2
        cost = sure * cost + (1 - sure) * guided(guide, cost, radius, GUIDE_EPS)
        take = cost < best
        best[take] = cost[take]
        label[take] = i
    label[~vis] = -1
    joint_cuts(label, names, j, trusted)
    faced = face_first(label, names, j, trusted, vis)
    moved = tidy(label, names, within)
    stats = {"visible_px": int(vis.sum()), "unclaimed_px": int((vis & ~claimed).sum()),
             "face_px": faced, "reassigned_px": moved}
    return {n: label == i for i, n in enumerate(names)}, stats


def despeck(labels: np.ndarray, count: int, visible_px: int) -> int:
    """Every label's pieces but its biggest that are under SPECK of the character (SPECK_PX at least)
    join the neighbour they touch most: the slivers a prop or the neck leaves of a part (the skin
    between a chain's links), a prop's stray crumb. In place; returns the pixels moved."""
    small = max(SPECK_PX, int(SPECK * visible_px))
    moved = 0
    for i in range(count):
        k, comp, st, _ = cv2.connectedComponentsWithStats((labels == i).astype(np.uint8), connectivity=8)
        if k <= 2:
            continue
        keep = 1 + int(np.argmax(st[1:, cv2.CC_STAT_AREA]))
        for c in range(1, k):
            x, y, bw, bh, area = (int(v) for v in st[c])
            if c == keep or area >= small:
                continue
            y0, y1, x0, x1 = max(0, y - 1), y + bh + 1, max(0, x - 1), x + bw + 1
            piece = comp[y0:y1, x0:x1] == c
            ring = cv2.dilate(piece.astype(np.uint8), np.ones((3, 3), np.uint8)).astype(bool) & ~piece
            sub = labels[y0:y1, x0:x1]
            nb = sub[ring]
            nb = nb[(nb != BACKGROUND) & (nb != i)]
            if nb.size:
                sub[piece] = np.bincount(nb).argmax()
                moved += area
    return moved


def neck_axis(j: dict) -> tuple[np.ndarray, np.ndarray, float]:
    """The neck's axis, from the jaw's middle (its corners and the chin) down to the shoulders'
    middle, and its half width."""
    F = j["face"]
    top = (F[172] + F[397] + F[152]) / 3
    base = (j["shoulder_l"] + j["shoulder_r"]) / 2
    sh_w = float(np.linalg.norm(j["shoulder_l"] - j["shoulder_r"]))
    return top, base, max(NECK_WIDTH * float(np.linalg.norm(F[172] - F[397])), NECK_SHOULDERS * sh_w)


def split_neck(masks: dict, j: dict) -> np.ndarray:
    """The neck's visible pixels, taken from the head and the torso: below the jaw's lower edge (out
    of the face's hull, which the jaw closes), down to the shoulder line, within the neck's width of
    its axis. Its biggest piece only; none when smaller than MIN_NECK_PX."""
    shape = next(iter(masks.values())).shape
    F = j["face"]
    top, base, r = neck_axis(j)
    yy, xx = np.mgrid[0:shape[0], 0:shape[1]].astype(np.float32)
    ab = base - top
    L2 = max(1e-6, float(ab @ ab))
    t = ((xx - top[0]) * ab[0] + (yy - top[1]) * ab[1]) / L2
    d = np.abs((xx - top[0]) * ab[1] - (yy - top[1]) * ab[0]) / np.sqrt(L2)
    face = np.zeros(shape, np.uint8)
    cv2.fillPoly(face, [cv2.convexHull(F.astype(np.float32)).astype(np.int32)], 1)
    face = cv2.dilate(face, np.ones((3, 3), np.uint8)).astype(bool)
    near = (t >= -0.25) & (t <= 1.0) & (d <= r) & ~face
    m = near & (masks.get("head", False) | masks.get("torso", False))
    k, comp, st, _ = cv2.connectedComponentsWithStats(m.astype(np.uint8), connectivity=8)
    if k <= 1:
        return np.zeros(shape, bool)
    big = 1 + int(np.argmax(st[1:, cv2.CC_STAT_AREA]))
    out = comp == big
    return out if out.sum() >= MIN_NECK_PX else np.zeros(shape, bool)


# --- props ------------------------------------------------------------------------------------


def arm_tail(slots: list[str], s: str) -> str:
    """The last slot of side `s`'s arm (its last finger segment): a prop on it is drawn after it."""
    start = slots.index("hair_front") if "hair_front" in slots else 0
    side = [n for n in slots[start:] if n.endswith(f"_{s}")]
    return side[-1] if side else f"hand_{s}"


def classify(comp: np.ndarray, j: dict, slots: list[str]) -> dict | None:
    """What a found accessory is, from where it sits on the joints: its name, the bone it rides, the
    slot it is drawn before or after, the part it hides. None = not taken (the author places it)."""
    F = j["face"]
    sw = float(np.linalg.norm(j["shoulder_l"] - j["shoulder_r"]))
    ys, xs = np.nonzero(comp)
    c = np.array([xs.mean(), ys.mean()])

    def on(p, r=4):
        x, y = int(round(p[0])), int(round(p[1]))
        return comp[max(0, y - r): y + r + 1, max(0, x - r): x + r + 1].any()

    if any(on(F[i]) for i in (33, 133, 159, 145, 263, 362, 386, 374)):
        return {"name": "prop_glasses", "bone": "head", "before": "hair_front", "host": "head"}
    if ys.mean() < F[10][1] and comp.sum() > 2000:
        return None  # on top of the head: hair or a hat, which the author says
    for s in "lr":
        ear = np.array(j["pose"][7 if s == "r" else 8][:2])
        if np.linalg.norm(c - ear) < 0.2 * sw and comp.sum() < 1500:
            return {"name": f"prop_earring_{s}", "bone": "head", "before": "hair_front", "host": "head"}
    sm = (j["shoulder_l"] + j["shoulder_r"]) / 2
    chin = F[152]
    if chin[1] - 0.05 * sw < c[1] < sm[1] + 0.4 * sw and abs(c[0] - (chin[0] + sm[0]) / 2) < 0.5 * sw:
        return {"name": "prop_chain", "bone": "chest", "after": "neck", "host": "torso"}
    for s in "lr":
        if np.linalg.norm(c - wrist(j, s)) < 0.15 * sw:
            return {"name": f"prop_wrist_{s}", "bone": f"lower_arm_{s}", "after": arm_tail(slots, s),
                    "host": f"lower_arm_{s}"}
    for s, hd in j["hands"].items():
        if np.min(np.linalg.norm(hd["pts"] - c, axis=1)) < 0.06 * sw:
            return {"name": f"prop_ring_{s}", "bone": f"hand_{s}", "after": arm_tail(slots, s),
                    "host": f"hand_{s}"}
    return None


def eye_band(j: dict, shape) -> np.ndarray:
    """Where glasses can be: across the face from above its brows (from mesh 168 EYE_BAND_UP of the
    way to 10) down to its nose's tip (1), out past its widest point by EYE_BAND_SIDE. Grown by SAM
    from the lenses, or found blobby by the segmenter, glasses took the hair above them."""
    h, w = shape
    F = j["face"]
    up = F[168] - F[1]
    n = float(np.linalg.norm(up))
    if n < 1e-6:
        return np.ones((h, w), bool)
    u = up / n
    a = np.array([-u[1], u[0]])
    top = float((F[168] + (F[10] - F[168]) * EYE_BAND_UP - F[1]) @ u)
    side = np.abs((F - F[1]) @ a).max() * (1 + EYE_BAND_SIDE)
    yy, xx = np.mgrid[0:h, 0:w].astype(np.float32)
    t = (xx + 0.5 - F[1][0]) * u[0] + (yy + 0.5 - F[1][1]) * u[1]
    s = (xx + 0.5 - F[1][0]) * a[0] + (yy + 0.5 - F[1][1]) * a[1]
    return (t >= 0) & (t <= top) & (np.abs(s) <= side)


def find_props(acc: np.ndarray, alpha: np.ndarray, j: dict, slots: list[str], sam: Sam,
               emb: Embedding) -> tuple[dict, dict, list]:
    """Each accessory piece named and grown by SAM: a box round it (a chain's reaches down for its
    pendant) and points deep inside it; the prop is SAM's mask in the box plus the piece."""
    h, w = alpha.shape
    n, lab, st, _ = cv2.connectedComponentsWithStats(
        ((acc > ACCESSORY_THRESHOLD) & (alpha > 127)).astype(np.uint8), 8)
    props, meta, rejected = {}, {}, []
    for i in range(1, n):
        if st[i, cv2.CC_STAT_AREA] < MIN_PROP_PX:
            continue
        comp = lab == i
        kind = classify(comp, j, slots)
        x, y, bw, bh = (int(v) for v in st[i, :4])
        if kind is None:
            rejected.append({"box": [x, y, bw, bh], "px": int(comp.sum()),
                             "why": "on top of the head" if comp.nonzero()[0].mean() < j["face"][10][1]
                             else "not by a joint"})
            continue
        down = 0.8 * bh if kind["name"] == "prop_chain" else 0.15 * bh
        box = [max(0.0, x - 0.15 * bw), max(0.0, y - 0.15 * bh),
               min(w - 1.0, x + 1.15 * bw), min(h - 1.0, y + bh + down)]
        dist = cv2.distanceTransform(comp.astype(np.uint8), cv2.DIST_L2, 3)
        order = np.argsort(dist.ravel(), kind="stable")[::-1][:400]
        pts = [[float(k % w), float(k // w)] for k in order[:: max(1, len(order) // 5)]][:5]
        grown = sam.logits(emb, pts, [], box) > 0
        inbox = np.zeros_like(comp)
        inbox[int(box[1]): int(box[3]) + 1, int(box[0]): int(box[2]) + 1] = True
        m = ((grown & inbox) | comp) & (alpha > 127)
        if kind["name"] == "prop_glasses":
            m &= eye_band(j, (h, w))
        name = kind["name"]
        props[name] = props.get(name, np.zeros_like(m)) | m
        meta[name] = {**kind, "segmenter_px": int(comp.sum()) + meta.get(name, {}).get("segmenter_px", 0)}
    return props, meta, rejected


# --- the cut ----------------------------------------------------------------------------------


def front_to_back(slots: list[str], parts: list[str]) -> list[str]:
    return [s for s in reversed(slots) if s in parts]


def composite_grey(rgba: np.ndarray) -> np.ndarray:
    """The frame on grey, as the page tracks it and SAM sees it."""
    a = rgba[..., 3:4] / 255.0
    return (rgba[..., :3] * a + 128 * (1 - a)).astype(np.uint8)


def cut(rgba: np.ndarray, frame: dict, slots: list[str], *, sam: Sam, seg=None,
        picture: np.ndarray | None = None) -> dict:
    """The parts and props of one frame. Returns the label map, the names it indexes and the report.
    `picture` is what SAM and the segmenter see when it is not the frame on grey: a frame whose
    background was taken off is seen as drawn (the embedding the matte used)."""
    alpha = rgba[..., 3]
    if (alpha > 127).sum() < 500:
        raise ValueError("The frame is empty (no character on it).")
    h, w = alpha.shape
    rgb = composite_grey(rgba) if picture is None else picture
    parts = cut_parts(slots)
    missing = [p for p in REQUIRED_PARTS if p not in parts]
    if missing:
        raise ValueError("This template has no " + ", ".join(missing) + ": the cut makes Half body parts.")
    j = joints_of(frame, w, h, has_legs(slots))
    order = front_to_back(slots, parts)
    t: dict = {}
    t0 = time.perf_counter()
    emb = sam.embed(rgb)
    t["embed_s"] = time.perf_counter() - t0
    t0 = time.perf_counter()
    prm = prompts(j, (h, w), parts)
    logits = {n: sam.logits(emb, *prm[n]) for n in order if n in prm}
    t["prompts_s"] = time.perf_counter() - t0
    t0 = time.perf_counter()
    masks, stats = partition(logits, alpha, order, j, {n: prm[n][2] for n in logits}, rgb)
    t["partition_s"] = time.perf_counter() - t0
    props, meta, rejected = {}, {}, []
    if seg is not None:
        t0 = time.perf_counter()
        acc = accessories(rgb, seg)
        t["segmenter_s"] = time.perf_counter() - t0
        t0 = time.perf_counter()
        props, meta, rejected = find_props(acc, alpha, j, slots, sam, emb)
        t["props_s"] = time.perf_counter() - t0
    taken = np.zeros(alpha.shape, bool)
    taken_from = {}
    for name in props:
        props[name] &= ~taken
        taken |= props[name]
        taken_from[name] = {p: int((m & props[name]).sum()) for p, m in masks.items()
                            if (m & props[name]).any()}
    for part in masks:
        masks[part] &= ~taken
    if "neck" in parts:
        neck = split_neck(masks, j)
        if neck.any():
            for part in ("head", "torso"):
                if part in masks:
                    masks[part] &= ~neck
            masks["neck"] = neck
            masks = {n: masks[n] for n in order if n in masks}
    names = [*masks, *props]
    labels = np.full(alpha.shape, BACKGROUND, np.uint8)
    for i, n in enumerate(names):
        labels[masks[n] if n in masks else props[n]] = i
    specks = despeck(labels, len(names), int((alpha > 127).sum()))
    px = {n: int((labels == i).sum()) for i, n in enumerate(names)}
    report = {
        "parts": [{"name": n, "px": px[n]} for n in masks],
        "props": [{**meta[n], "px": px[n], "take": True, "motion": "rides",
                   "from": taken_from[n]} for n in props],
        "rejected": rejected,
        "not_cut": [p for p in parts if p not in masks],
        "stats": stats,
        "despecked_px": specks,
        "timings": {k: round(v, 2) for k, v in t.items()},
    }
    return {"labels": labels, "names": names, "report": report, "joints": j}


def overlay(rgb: np.ndarray, labels: np.ndarray, names: list[str], j: dict) -> Image.Image:
    base = (rgb.astype(np.float32) * 0.35).astype(np.uint8)
    out = base.copy()
    for i, n in enumerate(names):
        m = labels == i
        c = np.array(COLOURS.get(n, PROP_COLOUR), np.float32)
        out[m] = (0.45 * rgb[m] + 0.55 * c).astype(np.uint8)
        edge = m.astype(np.uint8) - cv2.erode(m.astype(np.uint8), np.ones((3, 3), np.uint8))
        out[edge.astype(bool)] = (255, 255, 255)
    im = Image.fromarray(out)
    d = ImageDraw.Draw(im)
    chains = [[j[f"shoulder_{s}"], j[f"elbow_{s}"], wrist(j, s)] for s in "lr"]
    if "knee_l" in j:
        chains += [[j[f"{n}_{s}"] for n in ("hip", "knee", "ankle", "toe")] for s in "lr"]
    for chain in chains:
        pts = [tuple(p) for p in chain]
        d.line(pts, fill=(255, 255, 0), width=2)
        for p in pts:
            d.ellipse([p[0] - 4, p[1] - 4, p[0] + 4, p[1] + 4], outline=(255, 255, 0), width=2)
    return im


# --- the job ----------------------------------------------------------------------------------


def frame_from_page(page: Image.Image, region: dict, canvas: tuple[int, int]) -> np.ndarray:
    """A clip frame at its untrimmed size and place on the clip's canvas, as `clipFrames` draws it
    (rigger-motion: a region packed turned 90° clockwise holds an h × w box)."""
    x, y, w, h = (int(region[k]) for k in ("x", "y", "w", "h"))
    if region.get("rotated"):
        img = page.crop((x, y, x + h, y + w)).transpose(Image.Transpose.ROTATE_90)
    else:
        img = page.crop((x, y, x + w, y + h))
    out = Image.new("RGBA", canvas, (0, 0, 0, 0))
    out.paste(img.convert("RGBA"), (int(region.get("offX") or 0), int(region.get("offY") or 0)))
    return np.array(out)


def png(arr_or_im) -> bytes:
    im = arr_or_im if isinstance(arr_or_im, Image.Image) else Image.fromarray(arr_or_im)
    buf = io.BytesIO()
    im.save(buf, "PNG", optimize=True)
    return buf.getvalue()


def validate(payload: dict, project_prefix: str) -> dict:
    job = str(payload.get("job") or "")
    if not JOB.match(job):
        raise ValueError("Bad job id.")
    frame = payload.get("frame")
    if not isinstance(frame, dict):
        raise ValueError("No frame was named.")
    page_key = str(frame.get("pageKey") or "")
    if not page_key.startswith(project_prefix + "/") or ".." in page_key:
        raise ValueError("The frame's sheet is not in this project.")
    region = frame.get("region")
    if not isinstance(region, dict) or not all(
            isinstance(region.get(k), (int, float)) and region[k] >= 0 for k in ("x", "y", "w", "h")):
        raise ValueError("The frame's region is not readable.")
    canvas = frame.get("canvas")
    if (not isinstance(canvas, list) or len(canvas) != 2
            or not all(isinstance(v, int) and 0 < v <= MAX_SIDE for v in canvas)):
        raise ValueError("The frame's size is not readable.")
    track = payload.get("track")
    if not isinstance(track, dict):
        raise ValueError("No joints were sent.")
    template = payload.get("template")
    if not isinstance(template, dict) or not isinstance(template.get("slots"), list):
        raise ValueError("No template was named.")
    background = payload.get("background") or "cpu"
    if background not in BACKGROUNDS:
        raise ValueError("Unknown background removal: " + str(background)[:40] + ".")
    raw = payload.get("matte")
    matte = M.settings_of(raw)
    if background == "gpu" and not (isinstance(raw, dict) and "remover" in raw):
        matte["remover"] = "gpu"
    clip = payload.get("clip")
    if clip is not None and not (isinstance(clip, dict) and isinstance(clip.get("id"), str)
                                 and 0 < len(clip["id"]) <= 200 and isinstance(clip.get("frame"), int)
                                 and not isinstance(clip.get("frame"), bool) and clip["frame"] >= 0):
        raise ValueError("The clip frame is not readable.")
    return {"job": job, "pageKey": page_key, "region": region, "canvas": (canvas[0], canvas[1]),
            "track": track, "slots": [str(s) for s in template["slots"]],
            "templateId": str(template.get("id") or ""),
            "clip": {"id": clip["id"], "frame": clip["frame"]} if clip else None,
            "background": "gpu" if matte["remover"] == "gpu" else "cpu", "matte": matte}


def run(payload: dict, *, project_prefix: str, get=None, put=None, sam: Sam | None = None,
        seg=None, user: str = "", run_on: str = "", gpu=None) -> dict:
    """`{job, frame: {pageKey, region, canvas}, track, template: {id, slots}, matte?}` → the cut,
    written to `<project>/rig-from-frame/<job>/`. ValueError for anything the author can fix. An
    opaque frame the author asked the GPU for goes to it before the cut takes its turn (the GPU's
    wait is not the cut's to hold): `gpu` (`rig_frame_matte.gpu_alpha`'s shape) on `user`'s ⚙ Run
    generation on."""
    v = validate(payload, project_prefix)
    get, put = _io(get, put)
    rgba = load_frame(v, get)
    gpu_alpha = gpu_note = None
    gpu_s = 0.0
    if v["background"] == "gpu" and M.opaque(rgba):
        joints_of(v["track"], rgba.shape[1], rgba.shape[0], has_legs(v["slots"]))
        t0 = time.perf_counter()
        gpu_alpha, gpu_note = (gpu or M.gpu_alpha)(rgba[..., :3], user=user, run_on=run_on)
        gpu_s = time.perf_counter() - t0
    if not _RUN.acquire(timeout=RUN_WAIT_S):
        raise ValueError("Another cut is running on the service; try again in a moment.")
    try:
        return _run(v, rgba, project_prefix, put, sam, seg, gpu_alpha, gpu_note, gpu_s)
    finally:
        _RUN.release()
        release_when_idle()


def _io(get, put):
    if get is None or put is None:
        import storage

        get = get or storage.get
        put = put or storage.put
    return get, put


def load_frame(v: dict, get) -> np.ndarray:
    body = get(v["pageKey"])
    if body is None:
        raise ValueError("The frame's sheet image is gone.")
    return frame_from_page(Image.open(io.BytesIO(body)), v["region"], v["canvas"])


def _run(v: dict, rgba: np.ndarray, project_prefix: str, put, sam: Sam | None, seg,
         gpu_alpha: np.ndarray | None, gpu_note: str | None, gpu_s: float = 0.0) -> dict:
    started = time.perf_counter()
    if sam is None:
        sam = default_sam()
        seg = session("segmenter")
    source = matte = None
    if M.opaque(rgba):
        t0 = time.perf_counter()
        source = rgba[..., :3]
        taken = M.remove(rgba, joints_of(v["track"], rgba.shape[1], rgba.shape[0]), sam=sam,
                         emb=sam.embed(source), gpu=gpu_alpha, gpu_note=gpu_note,
                         settings=v["matte"])
        rgba, matte = taken["rgba"], taken["report"]
        matte["s"] = round(time.perf_counter() - t0, 2)
        if v["background"] == "gpu":
            matte["gpu_s"] = round(gpu_s, 2)
    res = cut(rgba, v["track"], v["slots"], sam=sam, seg=seg, picture=source)
    root = f"{project_prefix}/rig-from-frame/{v['job']}"
    doc = {
        "version": 1,
        "job": v["job"],
        "template": v["templateId"],
        "size": [int(rgba.shape[1]), int(rgba.shape[0])],
        "source": {"pageKey": v["pageKey"], "region": v["region"], "canvas": list(v["canvas"])},
        **({"clip": v["clip"]} if v["clip"] else {}),
        **({"matte": matte} if matte else {}),
        "names": res["names"],
        "background": BACKGROUND,
        "neck": "neck" in res["names"],
        **res["report"],
    }
    rgb = composite_grey(rgba) if source is None else source
    put(f"{root}/frame.png", png(rgba), "image/png")
    if source is not None:
        put(f"{root}/source.png", png(source), "image/png")
    put(f"{root}/track.json", json.dumps(v["track"]).encode(), "application/json")
    put(f"{root}/labels.png", png(res["labels"]), "image/png")
    put(f"{root}/labels.cut.png", png(res["labels"]), "image/png")
    put(f"{root}/overlay.png", png(overlay(rgb, res["labels"], res["names"], res["joints"])), "image/png")
    doc["timings"]["total_s"] = round(time.perf_counter() - started + gpu_s, 2)
    put(f"{root}/cut.json", json.dumps(doc, indent=1).encode(), "application/json")
    return {**doc, "root": root}
