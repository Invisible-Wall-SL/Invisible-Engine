"""Frame to rig: the background taken off a frame drawn on an opaque one (docs/design/frame-to-rig.md §4.3b).

The cut needs the character on transparency, and a clip a video model made is often a character on
a plain background (near white, or any flat colour). Before it cuts, the job takes that background
off, on the CPU by default (`remove`), with what the cut already has:

1. **The background's colour**, read off the frame's border (where the frame is opaque: a clip
   frame placed with a transparent pad keeps the pad transparent): the commonest colour there, then a
   smooth surface (a quadratic in x and y per CIELAB channel) fitted to the border pixels near it,
   refitted without the ones that are not — so noise, a soft gradient or a vignette keys out, and
   the character where it runs off the picture (a half body's torso) is not taken for it.
2. **What is like it** (within the key of the surface, 4-connected): the largest piece that touches
   the border is the background; every other piece is decided whole by SAM 2.1 (step 3) — an interior
   white (a shirt, teeth, eye whites, a chain's highlights, a white shirt outlined where it runs off
   the picture) is kept, the gap between an arm and the body or a pocket of background the arm cuts
   off at the picture's edge is not. Whole, because SAM's logits on a flat white are noise about 0.
3. **SAM 2.1, prompted with the pose** (points on the body, a box round the picture, the
   background's corners as negatives), on the frame as drawn — the cut's own embedding, its logits
   smoothed over one of their cells. Where it claims part of the background's own piece (a white
   shirt with no edge against a white background) that part is the character's; the slivers its
   coarse edge claims along the outline are opened away.
4. **The edge**: a pixel within EDGE of the boundary is unmixed from the background — its alpha is
   how far it lies from the background's colour toward the nearest solid colour of the character —
   and its colour un-premultiplied, so no rim of the background's colour is left. Where the
   character's colour is the background's own (the white shirt at the border) the decision is the
   edge, feathered.

A busy background (no colour holds the border), or a key that leaves nothing or everything, is cut
by SAM's mask alone and said so; a frame where nothing is found is refused with what to do instead.

**The GPU path** (`gpu_alpha`, the author's 🧽 GPU choice) asks BiRefNet-general (MIT) through
ComfyUI-RMBG's BiRefNetRMBG node — the Flipbook video blueprint's cutout — on the project's ⚙ Run
generation on, by the transport the F3 redraw uses (`rig_frame_fill`: RunPod serverless, or the
author's own ComfyUI), one pass at a time with F3's. It is one short pass, so the cut waits for it,
at most GPU_WAIT_S in all (GPU_BUSY_WAIT_S of it for a GPU a redraw holds); any failure, a busy GPU,
no answer in time or a mask with nothing in it falls back to the CPU, and the report says why. The
last few frames' masks are kept, so a re-cut after a joint is dragged does not send the frame
again. Its alpha is de-fringed as the CPU's is.

The frame keeps its colours where its background was taken off (alpha 0), so the Rigger's brush can
give a pixel back to the character: `brushed` makes the alpha follow the label map the author kept.
"""
from __future__ import annotations

import base64
import hashlib
import io
import math
import threading
import time
import uuid
from collections import OrderedDict

import cv2
import numpy as np
from PIL import Image

# A frame this much opaque has its background painted in: it is taken off before the cut.
OPAQUE_SHARE = 0.98
# The border read for the background: this share of the short side, at least RING_MIN px.
RING = 0.01
RING_MIN = 3
# The commonest border colour: a CIELAB histogram's fullest bin (BIN ΔE wide), then the border
# pixels within SEED of it seed the surface's fit.
BIN = 4.0
SEED = 12.0
FIT_ROUNDS = 3
# A border pixel within max(INLIER_MIN, INLIER_SIGMAS × its noise) ΔE of the surface is background,
# never more than INLIER_MAX away.
INLIER_MIN, INLIER_SIGMAS, INLIER_MAX = 4.0, 3.0, 15.0
# The background holds the border when at least SOLID_SHARE of it is within the key, and its noise
# is under SOLID_SIGMA ΔE; else the frame is cut by SAM alone.
SOLID_SHARE = 0.45
SOLID_SIGMA = 8.0
# Within KEY_LO ΔE of the surface a pixel is surely background; beyond KEY_HI surely not.
KEY_LO_SIGMAS, KEY_LO_MIN, KEY_LO_MAX = 2.5, 5.0, 12.0
KEY_HI_K, KEY_HI_ADD = 2.0, 8.0
# A piece of the background's colour other than its own is the character's unless SAM claims less
# than this share of it. A gap is background SAM all but never claims (0-1% on the gate's frames
# with the real model); an interior white it may doubt (the teeth: 37% on a white-shirt frame).
SAM_HOLE = 0.25
# SAM's logits are 256² upsampled: its edge is good to about one cell, so a claim on the border's
# background thinner than that (a sliver along the outline) is opened away.
SAM_CELLS = 256
# The edge: pixels this close to the boundary (each side) are unmixed from the background.
EDGE = 2.0
# Unmixing needs the character's colour this far (RGB) from the background's; nearer, the edge is
# the decision, feathered FEATHER px.
MIN_CONTRAST = 40.0
FEATHER = 0.8
# A colour explains an edge pixel when the pixel lies within this (RGB) of the line from the
# background to it.
EXPLAIN = 8.0
# Alpha under FLOOR is background noise; over CEIL, the character.
FLOOR, CEIL = 0.06, 0.94
# Below this alpha a de-fringed edge takes the nearest solid colour (un-premultiplying would amplify
# noise).
UNMIX_FROM = 0.3
# A piece of the cut-out SAM claims less than this share of is not the character (a speck, a logo).
ISLAND_SAM = 0.2
# Nothing found: under MIN_FOUND of the picture, or over MAX_FOUND of it.
MIN_FOUND, MAX_FOUND = 0.02, 0.97
# The pose landmarks SAM is pointed at: the nose, shoulders, elbows, wrists and hips, each only when
# the tracker sees it (a hidden wrist is guessed, maybe onto the background). Not filtered by colour:
# a white shirt's shoulders are on the background's colour, and SAM needs them.
PROMPT_POSE = (0, 11, 12, 13, 14, 15, 16, 23, 24)
PROMPT_SEEN = 0.5

# The GPU path: BiRefNet-general (MIT, model_licences.json) through ComfyUI-RMBG.
GPU_NODE = "BiRefNetRMBG"
GPU_MODEL = "BiRefNet-general"
GPU_WAIT_S = 100.0
# The GPU is F3's too, held for a whole redraw job: a cut waits this long for it, then takes the CPU.
GPU_BUSY_WAIT_S = 10.0
# With less than this left of the wait, nothing is sent (a cold worker would be paid for nothing).
GPU_MIN_LEFT_S = 20.0
GPU_POLL_FIRST, GPU_POLL_MAX = 1.0, 5.0
# BiRefNet's mask does not depend on the joints: the last few frames' are kept, so a re-cut after a
# joint is dragged does not send the frame again.
GPU_KEEP = 4

NOT_FOUND = ("Couldn't find the character on this frame's background ({why}). Try 🧽 GPU (BiRefNet) "
             "beside ✂ Cut, or remove the clip's background in the Flipbook, then cut again.")

# Seams the gates replace.
_sleep = time.sleep
_now = time.monotonic
_GPU_ALPHA: OrderedDict = OrderedDict()
_GPU_ALPHA_LOCK = threading.Lock()


def opaque(rgba: np.ndarray) -> bool:
    return float((rgba[..., 3] > 127).mean()) > OPAQUE_SHARE


def to_lab(rgb: np.ndarray) -> np.ndarray:
    return cv2.cvtColor(rgb.astype(np.float32) / 255.0, cv2.COLOR_RGB2LAB)


def from_lab(lab: np.ndarray) -> np.ndarray:
    return np.clip(cv2.cvtColor(lab.astype(np.float32), cv2.COLOR_LAB2RGB) * 255.0, 0, 255)


def ring_mask(h: int, w: int) -> np.ndarray:
    k = max(RING_MIN, int(round(RING * min(h, w))))
    m = np.ones((h, w), bool)
    m[k:h - k, k:w - k] = False
    return m


def _terms(x: np.ndarray, y: np.ndarray) -> list[np.ndarray]:
    return [np.ones_like(x), x, y, x * x, x * y, y * y]


def surface(lab: np.ndarray, ring: np.ndarray) -> dict | None:
    """The background's colour at every pixel (CIELAB), its noise (ΔE) and the share of the border
    it holds; None when no colour holds the border."""
    h, w = lab.shape[:2]
    ys, xs = np.nonzero(ring)
    px = lab[ys, xs].astype(np.float64)
    q = np.floor((px + [0.0, 128.0, 128.0]) / BIN).astype(np.int64)
    key = (q[:, 0] * 80 + q[:, 1]) * 80 + q[:, 2]
    vals, counts = np.unique(key, return_counts=True)
    seed = px[key == vals[np.argmax(counts)]].mean(axis=0)
    inl = np.linalg.norm(px - seed, axis=1) < SEED
    nx, ny = (xs / max(1, w - 1)) * 2 - 1, (ys / max(1, h - 1)) * 2 - 1
    X = np.stack(_terms(nx, ny), axis=1)
    coef = sigma = None
    for _ in range(FIT_ROUNDS):
        if inl.sum() < 4 * X.shape[1]:
            return None
        coef = np.linalg.lstsq(X[inl], px[inl], rcond=None)[0]
        r = np.linalg.norm(px - X @ coef, axis=1)
        sigma = max(0.5, 1.4826 * float(np.median(r[inl])))
        inl = r < min(max(INLIER_MIN, INLIER_SIGMAS * sigma), INLIER_MAX)
    share = float(inl.mean())
    if share < SOLID_SHARE or sigma > SOLID_SIGMA:
        return None
    gx = (np.arange(w, dtype=np.float32) / max(1, w - 1) * 2 - 1)[None, :]
    gy = (np.arange(h, dtype=np.float32) / max(1, h - 1) * 2 - 1)[:, None]
    terms = _terms(gx + 0 * gy, gy + 0 * gx)
    bg = np.stack([sum(float(coef[t, c]) * terms[t] for t in range(len(terms))) for c in range(3)],
                  axis=-1).astype(np.float32)
    return {"lab": bg, "sigma": sigma, "share": share}


def keys(sigma: float) -> tuple[float, float]:
    lo = min(max(KEY_LO_SIGMAS * sigma, KEY_LO_MIN), KEY_LO_MAX)
    return lo, max(KEY_HI_K * lo, lo + KEY_HI_ADD)


# --- SAM, prompted with the pose ------------------------------------------------------------------


def character_prompt(j: dict, shape, corners_bg: list) -> tuple[list, list, list]:
    """Points on the body (the pose landmarks the tracker sees inside the picture, and the face's
    middle), the background's corners as negatives, and a box round the whole picture."""
    h, w = shape
    pos = [[float(x), float(y)] for x, y, v in (j["pose"][k] for k in PROMPT_POSE)
           if 0 <= x < w and 0 <= y < h and v >= PROMPT_SEEN]
    F = j["face"]
    mid = F.mean(axis=0)
    if 0 <= mid[0] < w and 0 <= mid[1] < h:
        pos.append([float(mid[0]), float(mid[1])])
    return pos, [[float(x), float(y)] for x, y in corners_bg], [0.0, 0.0, w - 1.0, h - 1.0]


def corners_of(d: np.ndarray, lo: float) -> list:
    h, w = d.shape
    k = max(RING_MIN, int(round(RING * min(h, w))))
    out = []
    for x, y in ((k, k), (w - 1 - k, k), (k, h - 1 - k), (w - 1 - k, h - 1 - k)):
        if d[y, x] < lo:
            out.append((x, y))
    return out


# --- the key ----------------------------------------------------------------------------------------


def border_pieces(like: np.ndarray) -> tuple[np.ndarray, int, int]:
    """The background-coloured pieces (4-connected), how many, and the background's own: the
    largest that touches the border (0 when none does)."""
    n, comp = cv2.connectedComponents(like.astype(np.uint8), connectivity=4)
    ids = np.unique(np.concatenate([comp[0], comp[-1], comp[:, 0], comp[:, -1]]))
    ids = ids[ids > 0]
    if not len(ids):
        return comp, n, 0
    sizes = np.bincount(comp.ravel(), minlength=n)
    return comp, n, int(ids[np.argmax(sizes[ids])])


def cell(shape) -> int:
    """SAM's logit cell in the frame's pixels."""
    return max(2, math.ceil(max(shape) / SAM_CELLS))


def smooth(logits: np.ndarray) -> np.ndarray:
    """SAM's logits smoothed over one of their cells: on a flat white it sees no edge on, they are
    noise about 0 at the cell's own scale."""
    return cv2.GaussianBlur(logits.astype(np.float32), (0, 0), cell(logits.shape))


def sam_claim(main: np.ndarray, sam: np.ndarray) -> np.ndarray:
    """What SAM claims of the background's own piece: a white shirt with no edge against it. A
    claim thinner than SAM's cell (a sliver along the outline) is opened away."""
    r = cell(main.shape)
    k = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (2 * r + 1, 2 * r + 1))
    return cv2.morphologyEx((main & (sam > 0)).astype(np.uint8), cv2.MORPH_OPEN, k) > 0


def pieces(comp: np.ndarray, n: int, main: int, like: np.ndarray, sam: np.ndarray) -> np.ndarray:
    """The background-coloured pieces other than the background's own that SAM says are not the
    character (claims less than SAM_HOLE of): the gap between an arm and the body, a pocket the arm
    cuts off at the picture's edge. The ones it claims are interior whites, kept."""
    other = like & (comp != main)
    if not other.any():
        return np.zeros(like.shape, bool)
    ids = comp[other]
    tot = np.bincount(ids, minlength=n)
    yes = np.bincount(ids, weights=(sam[other] > 0).astype(np.float64), minlength=n)
    off = (tot > 0) & (yes < SAM_HOLE * tot)
    off[0] = False
    return other & off[comp]


def background(d: np.ndarray, sam: np.ndarray, lo: float, hi: float) -> np.ndarray:
    """The pixels that are the background: its own piece but what SAM claims of it, and the other
    pieces of its colour SAM does not claim."""
    like = d < hi
    comp, n, main = border_pieces(like)
    own = (comp == main) & like if main else np.zeros(like.shape, bool)
    return (own & ~sam_claim(own, sam)) | pieces(comp, n, main, like, sam)


def nearest(solid: np.ndarray, rgb: np.ndarray) -> np.ndarray:
    """Each pixel's nearest `solid` pixel's colour."""
    if not solid.any():
        return rgb.astype(np.float32)
    _, lab = cv2.distanceTransformWithLabels((~solid).astype(np.uint8), cv2.DIST_L2, 5,
                                             labelType=cv2.DIST_LABEL_PIXEL)
    ys, xs = np.nonzero(solid)
    src = rgb[ys, xs].astype(np.float32)
    return src[np.clip(lab - 1, 0, len(src) - 1)]


def blend_source(rgb: np.ndarray, fg: np.ndarray, bg_rgb: np.ndarray, where: np.ndarray, r: int,
                 tol: float) -> np.ndarray:
    """For each pixel `where`, the colour of the character it is a blend of with the background:
    among the character's pixels within r px, those that explain it (it lies on the line from the
    background to them, within `tol`), the one furthest from the background — an anti-aliased
    outline's core, not its blend with the background nor the fill beside it. Elsewhere, and where
    no pixel of the character is near, a pixel keeps its own colour."""
    h, w = fg.shape
    out = rgb.astype(np.float32).copy()
    ys, xs = np.nonzero(where)
    if not len(ys):
        return out
    c = out[ys, xs]
    b = bg_rgb[ys, xs]
    cands = []
    for dy in range(-r, r + 1):
        for dx in range(-r, r + 1):
            yy, xx = ys + dy, xs + dx
            ok = (yy >= 0) & (yy < h) & (xx >= 0) & (xx < w)
            yy, xx = np.clip(yy, 0, h - 1), np.clip(xx, 0, w - 1)
            ok &= fg[yy, xx]
            f = out[yy, xx]
            fb = f - b
            den = np.maximum((fb * fb).sum(-1), 1e-6)
            t = np.clip(((c - b) * fb).sum(-1) / den, 0, 1)
            res = np.linalg.norm(c - (b + t[:, None] * fb), axis=-1)
            cands.append((np.where(ok, res, np.inf), np.where(ok, den, -1.0), f))
    least = np.min([cand[0] for cand in cands], axis=0)
    far = np.full(len(ys), -1.0)
    pick = c.copy()
    for res, den, f in cands:
        better = (res <= least + tol) & (den > far)
        far[better] = den[better]
        pick[better] = f[better]
    out[ys, xs] = pick
    return out


def edge_alpha(rgb: np.ndarray, fg: np.ndarray, d: np.ndarray, bg_rgb: np.ndarray, lo: float,
               hi: float) -> tuple[np.ndarray, np.ndarray]:
    """The matte's alpha: 1 in the character, 0 in the background, the boundary's EDGE-wide band
    unmixed from the background toward the colour it is a blend of (`blend_source`), or feathered where
    the two are alike. Answers the alpha and that colour."""
    inside = cv2.distanceTransform(fg.astype(np.uint8), cv2.DIST_L2, 3)
    outside = cv2.distanceTransform((~fg).astype(np.uint8), cv2.DIST_L2, 3)
    band = (fg & (inside <= EDGE)) | (~fg & (outside <= EDGE))
    F = blend_source(rgb, fg, bg_rgb, band, int(math.ceil(EDGE)) + 1, EXPLAIN)
    c = rgb.astype(np.float32)
    fb = F - bg_rgb
    den = (fb * fb).sum(-1)
    unmix = np.clip(((c - bg_rgb) * fb).sum(-1) / np.maximum(den, 1e-6), 0, 1)
    feather = cv2.GaussianBlur(fg.astype(np.float32), (0, 0), FEATHER)
    a = fg.astype(np.float32)
    contrast = np.sqrt(den) >= MIN_CONTRAST
    a[band & contrast] = unmix[band & contrast]
    a[band & ~contrast] = feather[band & ~contrast]
    a[~fg & (d < lo)] = 0
    a[a < FLOOR] = 0
    a[a > CEIL] = 1
    return a, F


def defringe(rgb: np.ndarray, a: np.ndarray, bg_rgb: np.ndarray | None, F: np.ndarray) -> np.ndarray:
    """The edge's colours without the background's: un-premultiplied from it, or the nearest solid
    colour of the character where the edge is faint (or the background is not one colour). A pixel
    taken off keeps its own colour, for the brush to give back."""
    out = rgb.astype(np.float32).copy()
    part = (a > 0) & (a < 1)
    if bg_rgb is not None:
        safe = np.maximum(a, 1e-3)[..., None]
        un = np.clip((out - (1 - a[..., None]) * bg_rgb) / safe, 0, 255)
        strong = part & (a >= UNMIX_FROM)
        out[strong] = un[strong]
        weak = part & (a < UNMIX_FROM)
    else:
        weak = part
    out[weak] = F[weak]
    return np.rint(out).astype(np.uint8)


def islands(a: np.ndarray, sam: np.ndarray) -> np.ndarray:
    """The cut-out without the pieces SAM does not claim (a speck of noise, a logo in a corner)."""
    m = (a > 0.5).astype(np.uint8)
    n, comp, st, _ = cv2.connectedComponentsWithStats(m, connectivity=8)
    if n <= 2:
        return a
    tot = st[:, cv2.CC_STAT_AREA].astype(np.float64)
    yes = np.bincount(comp.ravel(), weights=(sam > 0).ravel().astype(np.float64), minlength=n)
    big = 1 + int(np.argmax(tot[1:]))
    drop = (yes < ISLAND_SAM * tot)
    drop[0] = drop[big] = False
    if not drop.any():
        return a
    k = 2 * int(math.ceil(EDGE)) + 1
    gone = cv2.dilate(drop[comp].astype(np.uint8), np.ones((k, k), np.uint8)) > 0
    out = a.copy()
    out[(gone & (comp == 0)) | drop[comp]] = 0
    return out


# --- the matte --------------------------------------------------------------------------------------


def found(a: np.ndarray) -> bool:
    return MIN_FOUND <= float((a > 0.5).mean()) <= MAX_FOUND


def within(a: np.ndarray, own: np.ndarray) -> np.ndarray:
    """The matte inside the frame's own alpha: a pad a clip frame is placed in stays transparent."""
    return np.minimum(a, own.astype(np.float32) / 255.0)


def remove(rgba: np.ndarray, j: dict, *, sam, emb, gpu: np.ndarray | None = None,
           gpu_note: str | None = None, asked: str = "cpu") -> dict:
    """The frame with its background taken off: `{rgba, report}`. `gpu` is the GPU's alpha (0–1),
    when it answered; the CPU's key takes over when it found nothing. ValueError (NOT_FOUND) when
    nothing is found at all."""
    rgb = rgba[..., :3]
    own = rgba[..., 3]
    h, w = rgb.shape[:2]
    lab = to_lab(rgb)
    model = surface(lab, ring_mask(h, w) & (own > 127))
    d = lo = hi = bg_rgb = None
    corners: list = []
    if model is not None:
        d = np.linalg.norm(lab - model["lab"], axis=-1)
        lo, hi = keys(model["sigma"])
        bg_rgb = from_lab(model["lab"])
        corners = corners_of(d, lo)
    pos, neg, box = character_prompt(j, (h, w), corners)
    if not pos:
        raise ValueError(NOT_FOUND.format(why="no body tracked inside the picture"))
    sam_l = smooth(sam.logits(emb, pos, neg, box))
    by, note, a, F = "cpu", gpu_note, None, None
    if gpu is not None:
        g = np.clip(gpu.astype(np.float32), 0, 1)
        g[g < FLOOR] = 0
        g[g > CEIL] = 1
        g = within(islands(g, sam_l), own)
        if found(g):
            by, a, F = "gpu", g, nearest(g >= 1, rgb)
        else:
            note = "the GPU found no character: the CPU took it"
    if a is None and model is not None:
        k, kF = edge_alpha(rgb, ~background(d, sam_l, lo, hi), d, bg_rgb, lo, hi)
        k = within(islands(k, sam_l), own)
        if found(k):
            a, F = k, kF
        else:
            note = "the key left nothing or everything: SAM's outline was used"
    elif a is None:
        note = "the background is not one colour: SAM's outline was used"
    if a is None:
        by = "sam"
        a = cv2.GaussianBlur((sam_l > 0).astype(np.float32), (0, 0), FEATHER)
        a[a < FLOOR] = 0
        a[a > CEIL] = 1
        a = within(a, own)
        F = nearest(a >= 1, rgb)
    share = float((a > 0.5).mean())
    if share < MIN_FOUND:
        raise ValueError(NOT_FOUND.format(why="nothing of it stands out"))
    if share > MAX_FOUND:
        raise ValueError(NOT_FOUND.format(why="nothing of the picture is background"))
    out = defringe(rgb, a, bg_rgb, F)
    alpha = np.clip(np.rint(a * 255), 0, 255).astype(np.uint8)
    report = {
        "asked": asked, "by": by,
        "background": [int(v) for v in np.rint(np.median(bg_rgb.reshape(-1, 3), axis=0))]
        if bg_rgb is not None else None,
        "noise": round(model["sigma"], 2) if model else None,
        "border": round(model["share"], 3) if model else None,
        "px": int((alpha > 127).sum()),
    }
    if note:
        report["note"] = note
    return {"rgba": np.dstack([out, alpha]), "report": report}


def brushed(rgba: np.ndarray, labels: np.ndarray, none: int = 255) -> np.ndarray:
    """The frame's alpha after the author's brush on a matted cut: a pixel brushed onto a part is
    the character's (alpha 255, its own colour), one brushed to the background is not (0), and a
    soft edge left with no part beside it goes with the background it was the edge of."""
    out = rgba.copy()
    a = out[..., 3]
    part = labels != none
    a[part & (a <= 127)] = 255
    a[~part & (a > 127)] = 0
    near = cv2.dilate(part.astype(np.uint8), np.ones((5, 5), np.uint8)) > 0
    a[~part & ~near] = 0
    return out


# --- the GPU path -----------------------------------------------------------------------------------


def gpu_graph(image: str, prefix: str) -> dict:
    """BiRefNet's mask of the picture, saved as a grey picture (the save node is `save`, which both
    transports read)."""
    return {
        "1": {"class_type": "LoadImage", "inputs": {"image": image}},
        "2": {"class_type": GPU_NODE, "inputs": {
            "model": GPU_MODEL, "sensitivity": 1.0, "mask_blur": 0, "mask_offset": 0,
            "invert_output": False, "refine_foreground": False, "background": "Alpha",
            "background_color": "#222222", "image": ["1", 0]}},
        "3": {"class_type": "MaskToImage", "inputs": {"mask": ["2", 1]}},
        "save": {"class_type": "SaveImage", "inputs": {"filename_prefix": prefix, "images": ["3", 0]}},
    }


def _png(rgb: np.ndarray) -> bytes:
    buf = io.BytesIO()
    Image.fromarray(rgb).save(buf, "PNG")
    return buf.getvalue()


def gpu_alpha(rgb: np.ndarray, *, user: str, run_on: str, transport=None,
              wait_s: float = GPU_WAIT_S) -> tuple[np.ndarray | None, str | None]:
    """BiRefNet's alpha for the picture (0–1), on the project's ⚙ Run generation on; or None and why
    not, when the CPU takes it instead. The whole of it — reaching the target, waiting for the GPU
    (F3's, at most GPU_BUSY_WAIT_S), the pass — is held to `wait_s`."""
    import rig_frame_fill as F

    h, w = rgb.shape[:2]
    key = (rgb.shape, hashlib.sha1(np.ascontiguousarray(rgb).tobytes()).hexdigest())
    with _GPU_ALPHA_LOCK:
        if key in _GPU_ALPHA:
            _GPU_ALPHA.move_to_end(key)
            return _GPU_ALPHA[key], None
    started = _now()
    try:
        tr = transport or F.transport_for(F.target_of(run_on, user))
        if getattr(tr, "kind", "") == "http" and not tr._get(f"/object_info/{GPU_NODE}").get(GPU_NODE):
            return None, f"that ComfyUI has no {GPU_NODE} node (ComfyUI-RMBG)"
    except Exception as e:  # noqa: BLE001 — any failure is the CPU's turn
        return None, f"the GPU could not be reached ({_short(e)})"
    if not F._GPU.acquire(timeout=max(0.0, min(GPU_BUSY_WAIT_S, wait_s - (_now() - started)))):
        return None, "the GPU is busy (a redraw or another cut)"
    ref = None
    try:
        if wait_s - (_now() - started) < GPU_MIN_LEFT_S:
            return None, f"the GPU did not answer in {int(wait_s)} s"
        prefix = f"iw-matte-{uuid.uuid4().hex[:12]}"
        name = f"{prefix}.png"
        ref = tr.submit(gpu_graph(name, prefix), {name: _png(rgb)})
        ref["prefix"] = prefix
        gap = GPU_POLL_FIRST
        while True:
            state, out, _usage = tr.poll(ref)
            if state == "done":
                break
            if state == "failed":
                ref = None
                return None, f"the GPU removal failed ({_short(out)})"
            if _now() - started > wait_s:
                return None, f"the GPU did not answer in {int(wait_s)} s"
            _sleep(gap)
            gap = min(GPU_POLL_MAX, gap * 1.5)
        ref = None
        im = Image.open(io.BytesIO(out if isinstance(out, bytes) else base64.b64decode(out)))
        m = np.asarray(im.convert("L"), np.float32) / 255.0
        if m.shape != (h, w):
            m = cv2.resize(m, (w, h), interpolation=cv2.INTER_LINEAR)
        with _GPU_ALPHA_LOCK:
            _GPU_ALPHA[key] = m
            while len(_GPU_ALPHA) > GPU_KEEP:
                _GPU_ALPHA.popitem(last=False)
        return m, None
    except Exception as e:  # noqa: BLE001 — any failure is the CPU's turn
        return None, f"the GPU removal failed ({_short(e)})"
    finally:
        if ref is not None:
            try:
                tr.cancel(ref)
            except Exception as e:  # noqa: BLE001 — the CPU answers all the same
                print(f"[rig-matte] could not cancel {ref} ({e})", flush=True)
        F._GPU.release()


def _short(e) -> str:
    return str(e).splitlines()[0][:160] if str(e) else type(e).__name__
