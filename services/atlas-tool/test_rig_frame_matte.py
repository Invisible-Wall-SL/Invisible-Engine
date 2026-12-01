"""Frame to rig: the background taken off a frame drawn on an opaque one (`rig_frame_matte.py`).

Run:  py test_rig_frame_matte.py   (from services/atlas-tool, PYTHONPATH=../_shared:.)

The fixtures are the F1 gate's drawn half-body character (`fixtures/rig_from_frame/`), doubled to
1024 px, its edge anti-aliased, with interior whites painted in (eye whites, teeth, a logo and a
chain's highlight on the shirt) and composited onto four backgrounds: flat white; near white with
noise and a gradient; a coloured one; near white again with the character's shirt white, running
off the bottom of the picture — outlined on its sides, and again with no edge at all; and a studio
backdrop darker to its corners. Its arm encloses a gap of background. SAM is stood in by the
character's outline, grown two pixels and blurred (its coarse edge), again grown a whole cell of its
logits (4 px), speckled on the white shirt as a real SAM's logits are on a flat white it sees no
edge on (in coarse blocks, and cell by cell), and unsure of the interior whites. Asserted per
fixture:

- the alpha matches the character's own (IoU ≥ IOU, alpha error under ALPHA_ERR);
- no background is kept: none of the background away from the edge (the key takes it by its colour,
  gradient and all), nor a rim round the outline, even with SAM's edge a cell out (flat white and
  coloured);
- no halo: an edge pixel's colour is the character's, not pulled toward the background's;
- the interior whites are kept, and the gap between the arm and the body is taken off.

Then: the GPU path (BiRefNet-general, licensed for commercial use, through a stand-in transport) is
taken when it answers and falls back to the CPU when it fails, times out, is busy, or the ComfyUI has
no node; a busy background is cut by SAM alone and a frame with nothing on it is refused, saying what
to do; the job cuts an opaque frame end to end (`source.png`, `matte`) and a frame on transparency as
before; the author's brush moves the outline (`brushed`, read by the parts step).

Each guard is proven live by a planted mutant: the step it guards is broken and the guard must fail.
"""
from __future__ import annotations

import io
import json
import sys
import time
from pathlib import Path

import cv2
import numpy as np
from PIL import Image

import model_provenance
import rig_frame_fill as FILL
import rig_frame_matte as M
import rig_frame_parts as P
import rig_from_frame as R

FAILED: list[str] = []
FIX = Path(__file__).resolve().parent / "fixtures" / "rig_from_frame"
SIZE = 1024
IOU = 0.985
ALPHA_ERR = 0.006
BG_KEPT = 0.002
RIM = 0.03
HALO = 0.08
WHITES = 0.99
GAP = 0.05
SECONDS = 5.0


def check(label: str, cond: bool, detail: str = "") -> None:
    print(f"{'ok  ' if cond else 'FAIL'} {label}{'' if cond else '  ' + str(detail)}")
    if not cond:
        FAILED.append(label)


# --- the fixtures ---------------------------------------------------------------------------------

src = np.array(Image.open(FIX / "frame.png").convert("RGBA").resize((SIZE, SIZE), Image.NEAREST))
track = json.loads((FIX / "track.json").read_text(encoding="utf8"))
slots = json.loads((FIX / "slots.json").read_text(encoding="utf8"))
names = json.loads((FIX / "reference.json").read_text(encoding="utf8"))["names"]
part_labels = np.array(Image.open(FIX / "labels.png").resize((SIZE, SIZE), Image.NEAREST))
H = W = SIZE
J = R.joints_of(track, W, H)
inside = src[..., 3] > 127
torso = part_labels == names.index("torso")
GT = np.clip(cv2.GaussianBlur(inside.astype(np.float32), (0, 0), 0.7), 0, 1)
GT[GT < 0.02] = 0
GT[GT > 0.98] = 1


def interior_whites() -> np.ndarray:
    m = np.zeros((H, W), np.uint8)
    F = J["face"]
    for a, b in ((33, 133), (362, 263)):
        c, r = (F[a] + F[b]) / 2, np.linalg.norm(F[a] - F[b]) * 0.28
        cv2.ellipse(m, (int(c[0]), int(c[1])), (max(2, int(r)), max(1, int(r * 0.6))), 0, 0, 360, 1, -1)
    c = (F[13] + F[14]) / 2
    cv2.ellipse(m, (int(c[0]), int(c[1])), (12, 4), 0, 0, 360, 1, -1)
    ys, xs = np.nonzero(cv2.erode(torso.astype(np.uint8), np.ones((31, 31), np.uint8)))
    cy, cx = int(np.median(ys)), int(np.median(xs))
    cv2.rectangle(m, (cx - 28, cy - 16), (cx + 28, cy + 16), 1, -1)
    cv2.ellipse(m, (cx - 40, cy - 80), (10, 6), 30, 0, 360, 1, -1)
    return (m > 0) & cv2.erode(inside.astype(np.uint8), np.ones((3, 3), np.uint8)).astype(bool)


WHITE = interior_whites()
_n, _comp, _st, _ = cv2.connectedComponentsWithStats((~inside).astype(np.uint8), connectivity=4)
_gaps = [i for i in range(1, _n) if 3000 < _st[i, cv2.CC_STAT_AREA] < 0.1 * H * W]
GAP_PX = cv2.erode((_comp == _gaps[0]).astype(np.uint8), np.ones((3, 3), np.uint8)).astype(bool) \
    if _gaps else np.zeros((H, W), bool)
_near = cv2.dilate((GT > 0).astype(np.uint8), np.ones((9, 9), np.uint8)) > 0
RIM_PX = (GT == 0) & _near
AWAY_PX = (GT == 0) & ~_near


LUM = src[..., :3].astype(np.float32).mean(-1)
# The shirt: the torso's fill, or the whole torso with its outline (a shirt with no edge).
SHIRT = {"outlined": torso & (LUM > 90), "edgeless": torso}


def character(shirt: str | None) -> np.ndarray:
    """The character's colour at every pixel, its edge's carried outward (what each anti-aliased
    edge pixel is a blend of). `shirt` makes the shirt white."""
    col = src[..., :3].astype(np.float32).copy()
    col[WHITE] = 255
    if shirt:
        m = SHIRT[shirt]
        col[m] = np.clip(236 + 16 * LUM[m, None] / 255.0, 0, 255)
    return M.nearest(inside, col)


def fixtures() -> list[tuple[str, np.ndarray, np.ndarray]]:
    rng = np.random.default_rng(20261201)
    yy, xx = np.mgrid[0:H, 0:W].astype(np.float32)
    r2 = ((xx - W / 2) ** 2 + (yy - H / 2) ** 2) / (W * W / 2)
    g = 250 - 18 * (xx + yy) / (W + H) - 22 * r2
    near_white = np.stack([g + 1.5, g, g - 2], -1) + rng.normal(0, 2.5, (H, W, 3))
    coloured = np.stack([40 + 20 * yy / H, 160 + 0 * xx, 95 + 15 * xx / W], -1)
    shirt_bg = np.full((H, W, 3), 249, np.float32) + rng.normal(0, 1.2, (H, W, 3))
    v = 248 - 80 * r2
    vignette = np.stack([v, v - 4, v - 10], -1) + rng.normal(0, 1.5, (H, W, 3))
    return [(name, bg, character(shirt)) for name, bg, shirt in (
        ("flat white", np.full((H, W, 3), 255, np.float32), None),
        ("near white, noise and a gradient", np.clip(near_white, 0, 255), None),
        ("coloured", coloured, None),
        ("a white shirt running off the picture", np.clip(shirt_bg, 0, 255), "outlined"),
        ("a white shirt with no edge against the background", np.clip(shirt_bg, 0, 255), "edgeless"),
        ("a studio backdrop, darker to its corners", np.clip(vignette, 0, 255), None))]


FIXTURES = fixtures()


def drawn(bg: np.ndarray, F: np.ndarray) -> np.ndarray:
    c = GT[..., None] * F + (1 - GT[..., None]) * bg
    return np.dstack([np.clip(np.rint(c), 0, 255).astype(np.uint8), np.full((H, W), 255, np.uint8)])


class OutlineSam:
    """SAM as its coarse mask comes: the outline grown `grow` pixels and blurred. `whole` answers the
    matte's prompt (a box round the whole picture); any other prompt is `other`'s."""

    def __init__(self, mask: np.ndarray, other=None, grow: int = 2):
        k = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (2 * grow + 1, 2 * grow + 1))
        grown = cv2.dilate(mask.astype(np.uint8), k).astype(np.float32)
        self.whole = (cv2.GaussianBlur(grown, (0, 0), 1.5) - 0.5) * 24
        self.other = other
        self.prompts = []

    def embed(self, rgb):
        return R.Embedding(None, None, None, rgb.shape[:2])

    def logits(self, e, pos, neg, box):
        h, w = self.whole.shape
        if list(box) == [0.0, 0.0, w - 1.0, h - 1.0]:
            self.prompts.append((pos, neg))
            return self.whole
        return self.other.logits(e, pos, neg, box)


SAM = OutlineSam(inside)


class SpeckledSam(OutlineSam):
    """A real SAM's logits on a flat white it cannot see an edge on: blocks of `block` px, `share` of
    them for the character, the rest against it."""

    def __init__(self, mask: np.ndarray, region: np.ndarray, block: int, share: float):
        super().__init__(mask)
        rng = np.random.default_rng(block)
        coarse = rng.random((H // block + 1, W // block + 1)) < share
        speck = np.kron(coarse, np.ones((block, block), bool))[:H, :W]
        self.whole = np.where(region, np.where(speck, 8.0, -8.0), self.whole).astype(np.float32)


# A real SAM's logits are 256² cells: at 1024 px its edge can sit a whole cell (4 px) out.
COARSE = OutlineSam(inside, grow=4)


# --- the CPU matte, per fixture -------------------------------------------------------------------


def keyed(bg: np.ndarray, F: np.ndarray) -> float:
    """The share of the background away from the character the key takes by its colour alone
    (before SAM's islands could tidy it)."""
    rgba = drawn(bg, F)
    lab = M.to_lab(rgba[..., :3])
    model = M.surface(lab, M.ring_mask(H, W))
    if model is None:
        return 0.0
    lo, hi = M.keys(model["sigma"])
    d = np.linalg.norm(lab - model["lab"], axis=-1)
    return float(M.background(d, SAM.whole, lo, hi)[AWAY_PX].mean())


def score(name: str, bg: np.ndarray, F: np.ndarray, sam=SAM) -> dict:
    t0 = time.perf_counter()
    res = M.remove(drawn(bg, F), J, sam=sam, emb=None)
    s = time.perf_counter() - t0
    a = res["rgba"][..., 3] / 255.0
    rgb = res["rgba"][..., :3].astype(np.float32)
    u = ((a > 0.5) | (GT > 0.5)).sum()
    band = (GT > 0.15) & (GT < 0.85) & (a > 0.05)
    bf = bg - F
    den = (bf * bf).sum(-1)
    edge = band & (den > 60 ** 2)
    pull = ((rgb - F) * bf).sum(-1) / np.maximum(den, 1)
    return {
        "by": res["report"]["by"], "s": s,
        "iou": float(((a > 0.5) & (GT > 0.5)).sum() / u),
        "alpha": float(np.abs(a - GT).mean()),
        "kept": float((a[AWAY_PX] > 0.5).mean()),
        "rim": float((a[RIM_PX] > 0.5).mean()),
        "halo": float(np.maximum(pull[edge], 0).mean()) if edge.any() else 1.0,
        "whites": float((a[WHITE] > 0.5).mean()),
        "gap": float(a[GAP_PX].mean()) if GAP_PX.any() else 1.0,
    }


class UnsureSam(OutlineSam):
    """A real SAM unsure of the interior whites (the teeth on a white-shirt frame): across each, its
    logits run from against to for, for over its last quarter."""

    def __init__(self, mask: np.ndarray, region: np.ndarray):
        super().__init__(mask)
        n, comp, st, _ = cv2.connectedComponentsWithStats(region.astype(np.uint8), connectivity=8)
        xx = np.broadcast_to(np.arange(W, dtype=np.float32), (H, W))
        for i in range(1, n):
            x0, w = st[i, cv2.CC_STAT_LEFT], max(1, st[i, cv2.CC_STAT_WIDTH] - 1)
            m = comp == i
            self.whole[m] = 12 * ((xx[m] - x0) / w - 0.75)


# The guards come in families, each its own run of the matte: the main one, the key alone, SAM
# speckled on the shirt, and SAM's edge a cell out.
FAMILIES = ("main", "key", "speckled", "cell")


def guards(only: str | None = None, families=FAMILIES) -> dict[str, bool]:
    """Each guard over the fixtures (or the one named): True when it holds."""
    out: dict[str, bool] = {}
    for name, bg, F in FIXTURES:
        if only is not None and name != only:
            continue
        out.update(family_guards(name, bg, F, families))
    return out


def family_guards(name: str, bg: np.ndarray, F: np.ndarray, families) -> dict[str, bool]:
    out: dict[str, bool] = {}
    shirt = "no edge" in name
    if "main" in families:
        sc = score(name, bg, F)
        out[f"{name}: the CPU took it off"] = sc["by"] == "cpu"
        out[f"{name}: the alpha is the character's (IoU {sc['iou']:.4f}, error {sc['alpha']:.4f})"] = \
            sc["iou"] >= IOU and sc["alpha"] <= (ALPHA_ERR * 2 if shirt else ALPHA_ERR)
        out[f"{name}: no background is kept ({sc['kept']:.4f})"] = sc["kept"] <= BG_KEPT
        out[f"{name}: no rim of background round the outline ({sc['rim']:.4f})"] = \
            sc["rim"] <= (RIM * 3 if shirt else RIM)
        out[f"{name}: no halo of the background's colour on the edge ({sc['halo']:.3f})"] = \
            sc["halo"] <= HALO
        out[f"{name}: the interior whites are kept ({sc['whites']:.3f})"] = sc["whites"] >= WHITES
        out[f"{name}: the gap between the arm and the body is taken off ({sc['gap']:.3f})"] = \
            sc["gap"] <= GAP
        out[f"{name}: in under {SECONDS:.0f} s ({sc['s']:.2f} s)"] = sc["s"] < SECONDS
    if "key" in families:
        k = keyed(bg, F)
        out[f"{name}: the key takes the background off by its colour ({k:.4f})"] = k >= 1 - BG_KEPT
    if "speckled" in families and "running off" in name:
        sc = score(name, bg, F, SpeckledSam(inside, SHIRT["outlined"], 16, 0.7))
        out[f"{name}, SAM speckled in coarse blocks on it: the alpha is the character's "
            f"(IoU {sc['iou']:.4f})"] = sc["iou"] >= IOU
    if "speckled" in families and shirt:
        sc = score(name, bg, F, SpeckledSam(inside, SHIRT["edgeless"], 4, 0.8))
        out[f"{name}, SAM speckled cell by cell on it: the alpha is the character's "
            f"(IoU {sc['iou']:.4f})"] = sc["iou"] >= IOU - 0.01
    if "speckled" in families and name == "flat white":
        sc = score(name, bg, F, UnsureSam(inside, WHITE))
        out[f"{name}, SAM unsure of the interior whites: they are kept ({sc['whites']:.3f})"] = \
            sc["whites"] >= WHITES
    if "cell" in families and name in ("flat white", "coloured"):
        sc = score(name, bg, F, COARSE)
        out[f"{name}, SAM's edge a cell out: no rim of background round the outline "
            f"({sc['rim']:.4f})"] = sc["rim"] <= RIM
        out[f"{name}, SAM's edge a cell out: no halo ({sc['halo']:.3f})"] = sc["halo"] <= HALO
    return out


check("the fixture's arm encloses a gap of background", bool(GAP_PX.sum() > 2000), int(GAP_PX.sum()))
check("the fixture has interior whites", bool(WHITE.sum() > 1500), int(WHITE.sum()))
check("the shirt runs off the bottom of the picture, outlined on its sides",
      bool(SHIRT["outlined"][-1].any()) and bool((torso & ~SHIRT["outlined"])[-1].any()))
for label, ok in guards().items():
    check(label, ok)
check("SAM is pointed at the body inside the picture, the background's corners as negatives",
      bool(SAM.prompts) and len(SAM.prompts[0][0]) >= 5
      and all(inside[int(y), int(x)] for x, y in SAM.prompts[0][0][:3])
      and len(SAM.prompts[0][1]) == 4, SAM.prompts[0] if SAM.prompts else None)


# --- the mutants: each guard proven live ----------------------------------------------------------


def mutant(label: str, attr: str, fake, fails: str) -> None:
    """`fails` names the fixture (before the colon) the broken step must fail on, and the guard."""
    only = fails.split(":")[0].split(", SAM")[0]
    assert any(n == only for n, _, _ in FIXTURES), fails
    real = getattr(M, attr)
    setattr(M, attr, fake)
    try:
        family = ("cell" if "a cell out" in fails else "speckled" if "speckled" in fails or "unsure" in fails
                  else "key" if "the key takes" in fails else "main")
        broken = [k for k, ok in guards(only, (family,)).items() if not ok]
    finally:
        setattr(M, attr, real)
    check(f"mutant: {label} fails '{fails}'", any(fails in k for k in broken), broken[:4])


mutant("no flood fill: all of the background's colour taken as one piece", "border_pieces",
       lambda like: (like.astype(np.int32), 2, 1), "flat white: the interior whites are kept")
mutant("no de-fringe (the edge keeps the background's colour)", "defringe",
       lambda rgb, a, bg_rgb, F: rgb.astype(np.uint8), "coloured: no halo")
mutant("SAM's claim on the border's background ignored", "sam_claim",
       lambda main, sam: np.zeros_like(main), "a white shirt with no edge against the background: the alpha")
mutant("SAM's claim not opened (its coarse edge kept)", "sam_claim",
       lambda main, sam: main & (sam > 0),
       "flat white, SAM's edge a cell out: no rim of background")
mutant("no other piece of the background's colour taken off", "pieces",
       lambda comp, n, main, like, sam: np.zeros(like.shape, bool),
       "flat white: the gap between the arm")
mutant("the other pieces decided pixel by pixel, not whole", "pieces",
       lambda comp, n, main, like, sam: like & (comp != main) & (sam <= 0),
       "a white shirt running off the picture, SAM speckled in coarse blocks on it: the alpha")
mutant("a piece taken off unless SAM claims half of it", "SAM_HOLE", 0.5,
       "flat white, SAM unsure of the interior whites: they are kept")
mutant("SAM's logits not smoothed", "smooth", lambda logits: logits,
       "a white shirt with no edge against the background, SAM speckled cell by cell on it: the alpha")
mutant("the edge's colour read off the pixel itself", "blend_source",
       lambda rgb, fg, bg_rgb, where, r, tol: rgb.astype(np.float32), "coloured: no halo")
_surface = M.surface
mutant("a flat background colour (no gradient)", "surface",
       lambda lab, ring: (lambda s: s and dict(s, lab=np.broadcast_to(
           np.median(s["lab"].reshape(-1, 3), axis=0), s["lab"].shape).astype(np.float32)))(
           _surface(lab, ring)), "a studio backdrop, darker to its corners: the key takes")


# --- the GPU path -----------------------------------------------------------------------------------

graph = M.gpu_graph("in.png", "iw-matte-x")
classes = {n["class_type"] for n in graph.values()}
links_ok = all(v[0] in graph for n in graph.values() for v in n["inputs"].values()
               if isinstance(v, list))
check("the GPU graph is BiRefNet behind ComfyUI core nodes, saved by the node both transports read",
      classes == {"LoadImage", M.GPU_NODE, "MaskToImage", "SaveImage"} and links_ok
      and graph["save"]["class_type"] == "SaveImage", sorted(classes))
models = model_provenance.models_in_workflow(graph)
lic = [(m["value"], (model_provenance.lookup(m["value"]) or {}).get("commercial")) for m in models]
check("every model it loads is licensed for commercial use (BiRefNet-general, MIT)",
      bool(lic) and all(c == "clear" for _, c in lic) and lic[0][0] == "BiRefNet-general", lic)

name, bg, F = FIXTURES[1]
frame = drawn(bg, F)


def mask_png(a: np.ndarray) -> bytes:
    buf = io.BytesIO()
    Image.fromarray(np.dstack([np.rint(a * 255).astype(np.uint8)] * 3)).save(buf, "PNG")
    return buf.getvalue()


class Transport:
    """A ComfyUI that takes the graph and answers `answer` after `polls` reads."""

    def __init__(self, answer=None, polls=1, kind="serverless", node=True, fail=None):
        self.answer, self.polls, self.kind, self.node, self.fail = answer, polls, kind, node, fail
        self.sent, self.cancelled, self.reads = [], [], 0

    def _get(self, path):
        return {M.GPU_NODE: {}} if self.node else {}

    def submit(self, g, images):
        if self.fail:
            raise RuntimeError(self.fail)
        self.sent.append((g, images))
        return {"jobId": "j1"}

    def poll(self, ref):
        self.reads += 1
        if self.reads < self.polls:
            return "running", None, None
        return "done", self.answer, None

    def cancel(self, ref):
        self.cancelled.append(ref)


M._sleep = lambda s: None
answer = mask_png(np.clip(cv2.GaussianBlur(GT, (0, 0), 0.4), 0, 1))
tr = Transport(answer, polls=3)
alpha, note = M.gpu_alpha(frame[..., :3], user="u1", run_on="pod", transport=tr)
sent_g, sent_i = tr.sent[0]
check("the GPU is sent the picture by the graph's own name and answers BiRefNet's alpha",
      alpha is not None and note is None and list(sent_i) == [sent_g["1"]["inputs"]["image"]]
      and alpha.shape == (H, W), note)
res = M.remove(frame, J, sam=SAM, emb=None, gpu=alpha, asked="gpu")
a = res["rgba"][..., 3] / 255.0
check("the GPU's alpha is the matte, de-fringed as the CPU's is",
      res["report"]["by"] == "gpu" and res["report"]["asked"] == "gpu"
      and float(((a > 0.5) & (GT > 0.5)).sum() / ((a > 0.5) | (GT > 0.5)).sum()) >= IOU,
      res["report"])
again = Transport(answer)
kept_alpha, _ = M.gpu_alpha(frame[..., :3], user="u1", run_on="pod", transport=again)
check("a re-cut of the same frame (a joint dragged) does not send it to the GPU again",
      not again.sent and kept_alpha is alpha)
M._GPU_ALPHA.clear()
res = M.remove(frame, J, sam=SAM, emb=None, gpu=np.zeros((H, W), np.float32), asked="gpu")
check("a GPU mask with nothing in it is the CPU's turn, and the cut says so",
      res["report"]["by"] == "cpu" and "GPU found no character" in res["report"].get("note", ""),
      res["report"])

_, why = M.gpu_alpha(frame[..., :3], user="", run_on="pod", transport=Transport(fail="no worker"))
check("a GPU that fails says why, for the CPU to take it", why is not None and "no worker" in why, why)
_, why = M.gpu_alpha(frame[..., :3], user="", run_on="local",
                     transport=Transport(answer, kind="http", node=False))
check("a ComfyUI without the BiRefNet node is named, before anything is sent",
      why is not None and M.GPU_NODE in why, why)
clock = [0.0]
M._now = lambda: clock[0]


def _slow_sleep(s: float) -> None:
    clock[0] += s


M._sleep = _slow_sleep
slow = Transport(answer, polls=10_000)
_, why = M.gpu_alpha(frame[..., :3], user="", run_on="pod", transport=slow, wait_s=40)
check("a GPU that does not answer in time is cancelled, and the CPU takes it",
      why is not None and "did not answer" in why and slow.cancelled, why)
M._now, M._sleep = time.monotonic, (lambda s: None)


class Broken(Transport):
    def poll(self, ref):
        raise RuntimeError("RunPod answered 502")


broken = Broken(answer)
_, why = M.gpu_alpha(frame[..., :3], user="", run_on="pod", transport=broken)
check("a GPU job whose status cannot be read is cancelled, not left running",
      why is not None and "502" in why and broken.cancelled == [{"jobId": "j1", "prefix": broken.cancelled[0]["prefix"]}]
      if broken.cancelled else False, why)
busy_wait, M.GPU_BUSY_WAIT_S = M.GPU_BUSY_WAIT_S, 0.05
FILL._GPU.acquire()
t0 = time.perf_counter()
try:
    _, why = M.gpu_alpha(frame[..., :3], user="", run_on="pod", transport=Transport(answer))
finally:
    FILL._GPU.release()
    M.GPU_BUSY_WAIT_S = busy_wait
check("a GPU an F3 redraw holds is waited for only GPU_BUSY_WAIT_S, not the whole wait; the CPU "
      "takes it", why is not None and "busy" in why and time.perf_counter() - t0 < 2, why)


# --- what SAM is pointed at, and a frame placed with a transparent pad --------------------------------

hidden = dict(J, pose=[tuple(p) for p in J["pose"]])
hidden["pose"][15] = (12.0, 12.0, 0.1)


def _near(pts, x, y):
    return any(abs(px - x) < 1 and abs(py - y) < 1 for px, py in pts)


def prompt_guards() -> dict[str, bool]:
    blind, _, _ = M.character_prompt(hidden, (H, W), [])
    return {"a joint the tracker does not see (guessed, maybe onto the background) is not pointed at":
            not _near(blind, 12, 12) and len(blind) >= 5}


for label, ok in prompt_guards().items():
    check(label, ok)
padded = drawn(*FIXTURES[0][1:])
padded[-20:] = 0
res = M.remove(padded, J, sam=SAM, emb=None)
a = res["rgba"][..., 3] / 255.0
body = np.ones((H, W), bool)
body[-20:] = False


def pad_guard(r) -> bool:
    pa = r["rgba"][..., 3]
    return bool(not pa[-20:].any())


check("a frame placed with a transparent pad: the pad stays transparent", pad_guard(res))
check("…and its background colour is read where the frame is drawn, the matte the character's",
      res["report"]["background"] == [255, 255, 255]
      and float(((a > 0.5) & (GT > 0.5) & body).sum() / (((a > 0.5) | (GT > 0.5)) & body).sum()) >= IOU,
      res["report"])
seen = M.PROMPT_SEEN
M.PROMPT_SEEN = -1.0
check("mutant: every joint pointed at, seen or not, fails 'a joint the tracker does not see'",
      not prompt_guards()["a joint the tracker does not see (guessed, maybe onto the background) is not "
                          "pointed at"])
M.PROMPT_SEEN = seen
_within = M.within
M.within = lambda a, own: a
try:
    check("mutant: the frame's own alpha ignored fails 'the pad stays transparent'",
          not pad_guard(M.remove(padded, J, sam=SAM, emb=None)))
finally:
    M.within = _within


# --- what the CPU cannot key --------------------------------------------------------------------------

rng = np.random.default_rng(5)
busy = rng.integers(0, 256, (H // 16, W // 16, 3)).astype(np.uint8)
busy = cv2.resize(busy, (W, H), interpolation=cv2.INTER_NEAREST).astype(np.float32)
res = M.remove(drawn(busy, FIXTURES[0][2]), J, sam=SAM, emb=None)
check("a busy background is cut by SAM's outline alone, and says so",
      res["report"]["by"] == "sam" and "not one colour" in res["report"].get("note", ""), res["report"])
blank = np.dstack([np.full((H, W, 3), 250, np.uint8), np.full((H, W), 255, np.uint8)])
try:
    M.remove(blank, J, sam=OutlineSam(np.zeros((H, W), bool)), emb=None)
    check("a frame with nothing on its background is refused, saying what to do", False)
except ValueError as e:
    check("a frame with nothing on its background is refused, saying what to do",
          "GPU" in str(e) and "Flipbook" in str(e), e)


# --- the job, end to end ------------------------------------------------------------------------------

S = 512
small = np.array(Image.open(FIX / "frame.png").convert("RGBA"))
stored = json.loads((FIX / "prompts.json").read_text(encoding="utf8"))
bits = np.array(Image.open(FIX / "reference.png")).astype(np.int64)


def _key(pos, neg, box) -> tuple:
    return tuple(round(float(v), 3) for v in [*np.ravel(pos), -1, *np.ravel(neg), -2, *box])


class PartSam:
    """The parts' prompts answered as the F1 gate's reference recorded them."""

    masks = {_key(p["pos"], p["neg"], p["box"]): (bits >> k) & 1 for k, p in enumerate(stored)}

    def logits(self, e, pos, neg, box):
        m = self.masks.get(_key(pos, neg, box))
        if m is None:
            m = np.zeros((S, S), np.int64)
        return np.where(m > 0, 1.0, -1.0).astype(np.float32)


def page_of(rgba: np.ndarray) -> bytes:
    buf = io.BytesIO()
    Image.fromarray(rgba).save(buf, "PNG")
    return buf.getvalue()


PREFIX = "c/p"
small_in = small[..., 3] > 127
small_gt = np.clip(cv2.GaussianBlur(small_in.astype(np.float32), (0, 0), 0.7), 0, 1)
small_col = M.nearest(small_in, small[..., :3])
on_white = np.dstack([np.clip(np.rint(small_gt[..., None] * small_col + (1 - small_gt[..., None]) * 252),
                              0, 255).astype(np.uint8), np.full((S, S), 255, np.uint8)])


def job(rgba: np.ndarray, background: str = "cpu", gpu=None) -> tuple[dict, dict]:
    store = {f"{PREFIX}/sheets/clip.png": page_of(rgba)}
    payload = {"job": "f2r-matte-test", "frame": {"pageKey": f"{PREFIX}/sheets/clip.png",
               "region": {"x": 0, "y": 0, "w": S, "h": S}, "canvas": [S, S]},
               "track": track, "template": {"id": "half-body", "slots": slots},
               "background": background}
    out = R.run(payload, project_prefix=PREFIX, get=store.get,
                put=lambda k, b, ct: store.__setitem__(k, b),
                sam=OutlineSam(small_in, PartSam()), gpu=gpu)
    return out, store


out, store = job(on_white)
root = out["root"]
matted = np.array(Image.open(io.BytesIO(store[f"{root}/frame.png"])).convert("RGBA"))
kept = matted[..., 3] > 127
check("an opaque frame is cut: its background taken off, no refusal",
      out["matte"]["by"] == "cpu" and float((kept & small_in).sum() / (kept | small_in).sum()) >= 0.98,
      out.get("matte"))
check("the frame as drawn is kept beside the cut (source.png), and the matte in cut.json",
      np.array_equal(np.array(Image.open(io.BytesIO(store[f"{root}/source.png"]))), on_white[..., :3])
      and json.loads(store[f"{root}/cut.json"])["matte"]["asked"] == "cpu")
labels = np.array(Image.open(io.BytesIO(store[f"{root}/labels.png"])))
check("the parts are cut from the matte: every part made, the background in none",
      not out["not_cut"] and not (labels[~kept] != R.BACKGROUND).any(), out["not_cut"])
check("a frame taken off where its colours were keeps them under alpha 0 (the brush gives them back)",
      np.array_equal(matted[~kept & (matted[..., 3] == 0)][..., :3],
                     on_white[~kept & (matted[..., 3] == 0)][..., :3]))
asked = []


def _gpu(rgb, *, user, run_on):
    asked.append((user, run_on))
    return None, "the GPU did not answer in 100 s"


out, _ = job(on_white, "gpu", _gpu)
check("the GPU asked for and silent: the CPU takes the frame, and the cut says why",
      asked and out["matte"]["by"] == "cpu" and out["matte"]["asked"] == "gpu"
      and "did not answer" in out["matte"]["note"] and "gpu_s" in out["matte"], out.get("matte"))
asked.clear()
no_face = dict(track, face=None)
store_bad = {f"{PREFIX}/sheets/clip.png": page_of(on_white)}
try:
    R.run({"job": "f2r-matte-test", "frame": {"pageKey": f"{PREFIX}/sheets/clip.png",
           "region": {"x": 0, "y": 0, "w": S, "h": S}, "canvas": [S, S]}, "track": no_face,
           "template": {"id": "half-body", "slots": slots}, "background": "gpu"},
          project_prefix=PREFIX, get=store_bad.get, put=lambda k, b, ct: None,
          sam=OutlineSam(small_in, PartSam()), gpu=_gpu)
    check("a frame whose joints are unreadable is refused before anything is sent to the GPU", False)
except ValueError as e:
    check("a frame whose joints are unreadable is refused before anything is sent to the GPU",
          not asked and "face" in str(e), e)
asked.clear()
out, store = job(small, "gpu", _gpu)
check("a frame on transparency is cut as before: no GPU, no matte, no source.png",
      not asked and "matte" not in out and f"{root}/source.png" not in store)
try:
    job(on_white, "magic")
    check("an unknown background removal is refused", False)
except ValueError as e:
    check("an unknown background removal is refused", "background" in str(e))


# --- the brush moves the outline ------------------------------------------------------------------------

out, store = job(on_white)
labels = np.array(Image.open(io.BytesIO(store[f"{root}/labels.png"])))
torso_i = out["names"].index("torso")
hand_i = out["names"].index("hand_l")
before = np.array(Image.open(io.BytesIO(store[f"{root}/frame.png"])).convert("RGBA"))
painted = labels.copy()
patch = np.zeros((S, S), bool)
patch[20:40, 20:40] = True
painted[patch] = torso_i
erased = painted == hand_i
painted[erased] = R.BACKGROUND
store[f"{root}/labels.png"] = page_of(painted)
cut_doc, rgba_read, _, _ = P._cut_files(root, store.get)
a = rgba_read[..., 3]
check("the parts step reads a matted cut with the brush's outline: painted on is the character's",
      bool((a[patch] == 255).all()))
check("…and painted off is not", bool((a[erased] == 0).all()))
lone = (before[..., 3] > 0) & (before[..., 3] <= 127) & ~(cv2.dilate(
    (painted != R.BACKGROUND).astype(np.uint8), np.ones((5, 5), np.uint8)) > 0)
check("…and a soft edge left with no part beside it goes with the background",
      bool(lone.any()) and not a[lone].any(), int(lone.sum()))
rest = ~patch & ~erased & ~lone
check("…and the rest of the frame's alpha is the matte's", bool(np.array_equal(a[rest], before[..., 3][rest])))
plain = dict(cut_doc)
plain.pop("matte")
store[f"{root}/cut.json"] = json.dumps(plain).encode()
_, rgba_plain, _, _ = P._cut_files(root, store.get)
check("a cut on transparency is read as it is (the brush never moves its outline)",
      np.array_equal(rgba_plain, before))
_brushed = M.brushed
M.brushed = lambda rgba, labels, background=255: rgba
store[f"{root}/cut.json"] = json.dumps(cut_doc).encode()
try:
    _, rgba_m, _, _ = P._cut_files(root, store.get)
finally:
    M.brushed = _brushed
check("mutant: the brush's outline ignored fails 'painted on is the character's'",
      not (rgba_m[..., 3][patch] == 255).all())

print()
if FAILED:
    print(f"{len(FAILED)} failed")
    sys.exit(1)
print("all passed")
