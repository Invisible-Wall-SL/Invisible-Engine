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

Dark clothes (a black hoodie with deep shadows, thin folds and a rim light, its drawn outlines as dark)
on a dark ground a few ΔE off it, a dark grey one and a light one: the alpha is the character's, the
shadows, folds and outlines kept, the gap taken off; with the real SAM 2.1's answer on the dark ground
(recorded, `fixtures/rig_from_frame/sam_dark_ground.png`) the IoU is over what the matte made before
this gate, and two clicks take off what that SAM claims of the background. Each of the author's
settings moves the mask the way it says: a lower tolerance keeps the shadows a SAM sees as background,
a click on a lost shadow gives it back, a higher threshold keeps less of what SAM is unsure of, grow
and shrink move the outline by their px, a feather softens it, the refine puts SAM's outline on the
picture's. The settings are read (clamped, junk refused) and kept with the cut, and a cut again with
them is the same cut.

Then: the GPU path (BiRefNet-general, licensed for commercial use, through a stand-in transport) is
taken when it answers and falls back to the CPU when it fails, times out, is busy, or the ComfyUI has
no node; a busy background is cut by SAM alone and a frame with nothing on it is refused, saying what
to do; the job cuts an opaque frame end to end (`source.png`, `matte`), one with no face tracked
too, and a frame on transparency as before; the author's brush moves the outline (`brushed`, read
by the parts step).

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


# Dark clothes: the arms and the torso a black hoodie (10-32 grey, shaded), deep shadows on it (4-7)
# that run to its outline, thin folds (3), and a rim light down its right side: on a dark ground
# (34, a few ΔE off the hoodie), a dark grey one (62) and a light one (232).
def _field(sigma: float, seed: int) -> np.ndarray:
    f = cv2.GaussianBlur(np.random.default_rng(seed).random((H, W)).astype(np.float32), (0, 0), sigma)
    return (f - f.min()) / max(1e-6, float(f.max() - f.min()))


_clothes = np.zeros((H, W), bool)
for _part in ("torso", "upper_arm_l", "upper_arm_r", "lower_arm_l", "lower_arm_r"):
    _clothes |= part_labels == names.index(_part)
CLOTH = _clothes & inside & (LUM > 40)
_depth = cv2.distanceTransform(inside.astype(np.uint8), cv2.DIST_L2, 3)
_shade = _field(30, 1)
SHADOW = CLOTH & (_field(22, 2) < 0.38)
_xx = np.broadcast_to(np.arange(W, dtype=np.float32), (H, W))
RIM_LIT = _clothes & inside & (_depth <= 7) & (_xx > np.median(np.nonzero(inside)[1]) + 40)
_lines = np.zeros((H, W), np.uint8)
_rng = np.random.default_rng(3)
for _ in range(26):
    _x, _y = int(_rng.integers(0, W)), int(_rng.integers(0, H))
    _t, _len = _rng.uniform(0, np.pi), _rng.uniform(30, 90)
    cv2.line(_lines, (_x, _y), (int(_x + _len * np.cos(_t)), int(_y + _len * np.sin(_t))), 1, 2)
FOLDS = (_lines > 0) & CLOTH & (_depth > 3)
# The drawn outline and the lines inside it (fingers, the face), as dark as the hoodie's shadows.
OUTLINES = inside & (LUM < 40) & ~_clothes & (GT > 0.99)


def dark_character(rim: bool) -> np.ndarray:
    col = src[..., :3].astype(np.float32).copy()
    v = 10 + 22 * _shade[CLOTH]
    col[CLOTH] = np.stack([v, v, v * 1.05], -1)
    col[SHADOW] = np.stack([4 + 3 * _shade[SHADOW]] * 3, -1)
    col[FOLDS] = 3
    if rim:
        t = np.clip(1 - _depth[RIM_LIT] / 7.0, 0, 1)[:, None]
        col[RIM_LIT] = col[RIM_LIT] * (1 - t) + np.array([255, 140, 40], np.float32) * t
    return M.nearest(inside, col)


def dark_fixtures() -> list[tuple[str, np.ndarray, np.ndarray]]:
    rng = np.random.default_rng(20261202)
    dark = np.stack([np.full((H, W), 34.0), np.full((H, W), 34.0), np.full((H, W), 38.0)], -1)
    return [(name, np.clip(base + rng.normal(0, 1.5, (H, W, 3)), 0, 255), dark_character(rim))
            for name, base, rim in (
                ("dark clothes on a dark ground", dark, False),
                ("dark clothes, rim light, on a dark ground", dark, True),
                ("dark clothes, rim light, on a dark grey ground", np.full((H, W, 3), 62.0), True),
                ("dark clothes, rim light, on a light ground", np.full((H, W, 3), 232.0), True))]


DARK = dark_fixtures()


def drawn(bg: np.ndarray, F: np.ndarray) -> np.ndarray:
    c = GT[..., None] * F + (1 - GT[..., None]) * bg
    return np.dstack([np.clip(np.rint(c), 0, 255).astype(np.uint8), np.full((H, W), 255, np.uint8)])


class OutlineSam:
    """SAM as its coarse mask comes: the outline grown `grow` pixels and blurred. `whole` answers the
    matte's prompt (a box round the whole picture); any other prompt is `other`'s, or with none, a
    click's: `local` (the outline, unless given) inside the click's box."""

    def __init__(self, mask: np.ndarray, other=None, grow: int = 2):
        k = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (2 * grow + 1, 2 * grow + 1))
        grown = cv2.dilate(mask.astype(np.uint8), k).astype(np.float32)
        self.whole = (cv2.GaussianBlur(grown, (0, 0), 1.5) - 0.5) * 24
        self.local = self.whole
        self.other = other
        self.prompts = []

    def embed(self, rgb):
        return R.Embedding(None, None, None, rgb.shape[:2])

    def logits(self, e, pos, neg, box):
        h, w = self.whole.shape
        if list(box) == [0.0, 0.0, w - 1.0, h - 1.0]:
            self.prompts.append((pos, neg))
            return self.whole
        if self.other is not None:
            return self.other.logits(e, pos, neg, box)
        x0, y0, x1, y1 = (int(round(v)) for v in box)
        out = np.full((h, w), -20.0, np.float32)
        out[y0:y1 + 1, x0:x1 + 1] = self.local[y0:y1 + 1, x0:x1 + 1]
        return out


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
    lab = M.denoised(lab, model["sigma"])
    model = M.surface(lab, M.ring_mask(H, W)) or model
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
       lambda main, sam, d, lo: np.zeros_like(main), "a white shirt with no edge against the background: the alpha")
mutant("SAM's claim not opened (its coarse edge kept)", "sam_claim",
       lambda main, sam, d, lo: main & (sam > 0),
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


# --- dark clothes, and the author's settings ------------------------------------------------------


class RecordedSam(OutlineSam):
    """The real SAM 2.1's answer to the matte's prompt on a fixture, as recorded (`png`: its 256²
    logits, 16-bit, /512 − 64), resized back as `R.Sam.logits` does; a click's prompt is answered by
    the outline stand-in in its box."""

    def __init__(self, png: str):
        super().__init__(inside)
        raw = np.asarray(Image.open(FIX / png), np.float32) / 512.0 - 64.0
        self.whole = cv2.resize(raw, (W, H), interpolation=cv2.INTER_LINEAR)


class ShySam(OutlineSam):
    """A SAM against the hoodie's deep shadows and folds (it sees them as background), which a
    click's own prompt finds."""

    def __init__(self):
        super().__init__(inside)
        self.local = self.whole.copy()
        self.whole = np.where(SHADOW | FOLDS, -8.0, self.whole).astype(np.float32)


# The real SAM on the dark ground claims the gap and the strip between the left arm and the body.
REAL_DARK = RecordedSam("sam_dark_ground.png")
DARK_OF = {n: (bg, F) for n, bg, F in DARK}
REAL_NAME = "dark clothes, rim light, on a dark ground"
# Before this gate's matte (main at #2016) the real SAM's dark ground cut at IoU 0.876, its drawn
# outlines 48% kept: the bar is above that, and well above it with the author's two clicks.
REAL_BEFORE, REAL_IOU, REAL_CLICKED = 0.876, 0.905, 0.975
DARK_KEPT, OUTLINES_KEPT, EDGE_KEPT = 0.99, 0.98, 0.95
GAP_CLICK = [706.7, 594.5]
STRIP_CLICK = [290.0, 800.0]
_n, _comp, _st, _cen = cv2.connectedComponentsWithStats(
    cv2.erode(SHADOW.astype(np.uint8), np.ones((5, 5), np.uint8)))
_big = 1 + int(np.argmax(_st[1:, cv2.CC_STAT_AREA]))
BLOB = _comp == _big
BLOB_CLICK = [round(float(_cen[_big][0]), 1), round(float(_cen[_big][1]), 1)]
PERIMETER = int((inside & ~cv2.erode(inside.astype(np.uint8), np.ones((3, 3), np.uint8)).astype(bool)).sum())


def dark_score(name: str, sam=SAM, settings=None) -> dict:
    bg, F = DARK_OF[name]
    res = M.remove(drawn(bg, F), J, sam=sam, emb=None, settings=settings)
    a = res["rgba"][..., 3] / 255.0
    on = a > 0.5
    return {
        "report": res["report"],
        "iou": float((on & (GT > 0.5)).sum() / (on | (GT > 0.5)).sum()),
        "kept": float(on[AWAY_PX].mean()), "gap": float(a[GAP_PX].mean()),
        "shadow": float(on[SHADOW].mean()), "folds": float(on[FOLDS].mean()),
        "outlines": float(on[OUTLINES].mean()), "rim_lit": float(on[RIM_LIT].mean()),
        "blob": float(on[BLOB].mean()), "px": int(on.sum()), "bg_px": int((on & (GT <= 0.5)).sum()),
        "soft": int(((a > 0) & (a < 1)).sum()),
    }


DARK_FAMILIES = ("dark", "real", "tolerance", "click", "threshold", "grow", "feather", "refine")


def dark_guards(families=DARK_FAMILIES, only: str | None = None) -> dict[str, bool]:
    out: dict[str, bool] = {}
    if "dark" in families:
        for name in DARK_OF:
            if only is not None and name != only:
                continue
            sc = dark_score(name)
            out[f"{name}: the alpha is the character's (IoU {sc['iou']:.4f})"] = sc["iou"] >= IOU
            out[f"{name}: its deep shadows and thin folds are kept ({sc['shadow']:.3f}, "
                f"{sc['folds']:.3f})"] = min(sc["shadow"], sc["folds"]) >= DARK_KEPT
            out[f"{name}: the drawn outlines are kept ({sc['outlines']:.3f})"] = \
                sc["outlines"] >= OUTLINES_KEPT
            out[f"{name}: the edge of the hoodie at the outline is kept ({sc['rim_lit']:.3f})"] = \
                sc["rim_lit"] >= EDGE_KEPT
            out[f"{name}: no background is kept, the gap taken off ({sc['kept']:.4f}, "
                f"{sc['gap']:.3f})"] = sc["kept"] <= BG_KEPT and sc["gap"] <= GAP
    if "real" in families:
        sc = dark_score(REAL_NAME, REAL_DARK)
        out[f"{REAL_NAME}, the real SAM's answer: IoU over today's {REAL_BEFORE} ({sc['iou']:.4f})"] = \
            sc["iou"] >= REAL_IOU
        out[f"{REAL_NAME}, the real SAM's answer: the drawn outlines are kept "
            f"({sc['outlines']:.3f})"] = sc["outlines"] >= OUTLINES_KEPT
        sc = dark_score(REAL_NAME, REAL_DARK, {"remove": [GAP_CLICK, STRIP_CLICK]})
        px = [c["px"] for c in sc["report"].get("clicks", [])]
        out[f"{REAL_NAME}, the real SAM's answer, two clicks off the character: the gap and the "
            f"strip are taken off (IoU {sc['iou']:.4f}, gap {sc['gap']:.3f}, {px})"] = \
            sc["iou"] >= REAL_CLICKED and sc["gap"] <= GAP and len(px) == 2 and min(px) > 0
    if "tolerance" in families:
        name = "dark clothes on a dark ground"
        sh = {t: dark_score(name, ShySam(), {"tolerance": t})["shadow"] for t in (0.5, 1.0, 4.0)}
        out[f"{name}, SAM against the shadows: the key keeps them, more as the tolerance falls "
            f"({sh})"] = sh[1.0] >= DARK_KEPT and sh[0.5] >= sh[1.0] and sh[4.0] <= sh[1.0] - 0.3
    if "click" in families:
        name = "dark clothes on a dark ground"
        lost = dark_score(name, ShySam(), {"tolerance": 4.0})
        back = dark_score(name, ShySam(), {"tolerance": 4.0, "add": [BLOB_CLICK]})
        px = [c["px"] for c in back["report"].get("clicks", [])]
        out[f"{name}, a shadow lost: a click on it gives it back ({lost['blob']:.3f} to "
            f"{back['blob']:.3f}, {px})"] = lost["blob"] <= 0.5 and back["blob"] >= DARK_KEPT \
            and bool(px) and px[0] > 0
    if "threshold" in families:
        sc = {t: dark_score(REAL_NAME, REAL_DARK, {"threshold": t}) for t in (-1.0, 0.0, 1.3)}
        bg_px = {t: s["bg_px"] for t, s in sc.items()}
        out[f"{REAL_NAME}, the real SAM's answer: a higher threshold keeps less of what SAM is "
            f"unsure of ({bg_px})"] = bg_px[-1.0] >= bg_px[0.0] > bg_px[1.3] * 2 \
            and sc[1.3]["iou"] > sc[0.0]["iou"]
    if "grow" in families or "feather" in families:
        name = "dark clothes, rim light, on a light ground"
        plain = dark_score(name)
    if "grow" in families:
        px = {g: dark_score(name, settings={"grow": g})["px"] for g in (-3, 3)} | {0: plain["px"]}
        out[f"{name}: grow moves the outline out, shrink in, by about its px ({px}, outline "
            f"{PERIMETER} px)"] = px[3] - px[0] >= 2 * PERIMETER and px[0] - px[-3] >= 2 * PERIMETER
    if "feather" in families:
        soft = dark_score(name, settings={"feather": 3.0})
        out[f"{name}: a feather softens the edge, the outline where it was ({plain['soft']} to "
            f"{soft['soft']} soft px, IoU {soft['iou']:.4f})"] = \
            soft["soft"] >= 3 * plain["soft"] and soft["iou"] >= IOU
    if "refine" in families:
        name = "dark clothes, rim light, on a light ground"
        on = dark_score(name, COARSE, {"remover": "sam"})
        off = dark_score(name, COARSE, {"remover": "sam", "refine": False})
        out[f"{name}, SAM's outline alone, its edge a cell out: the refine puts it on the "
            f"picture's ({off['iou']:.4f} to {on['iou']:.4f})"] = \
            on["report"]["by"] == "sam" and on["iou"] >= off["iou"] + 0.005
    return out


check("the dark fixtures: the strip click is on the background, the shadow click on a shadow",
      GT[int(STRIP_CLICK[1]), int(STRIP_CLICK[0])] == 0 and GAP_PX[int(GAP_CLICK[1]), int(GAP_CLICK[0])]
      and BLOB[int(BLOB_CLICK[1]), int(BLOB_CLICK[0])])
for label, ok in dark_guards().items():
    check(label, ok)


def dark_mutant(label: str, attr: str, fake, family: str, fails: str, only: str | None = None) -> None:
    real = getattr(M, attr)
    setattr(M, attr, fake)
    try:
        broken = [k for k, ok in dark_guards((family,), only).items() if not ok]
    finally:
        setattr(M, attr, real)
    check(f"mutant: {label} fails '{fails}'", any(fails in k for k in broken), broken[:4])


_keys, _detail, _sam_claim, _edged = M.keys, M.detail, M.sam_claim, M.edged
dark_mutant("the key reads the frame as drawn (not denoised)", "denoised", lambda lab, sigma: lab,
            "dark", "the drawn outlines are kept", "dark clothes on a dark ground")
dark_mutant("the key's tolerance floored at 5 again", "KEY_LO_MIN", 5.0, "dark",
            "the drawn outlines are kept", "dark clothes on a dark ground")
dark_mutant("a thin claim opened away whatever its colour", "sam_claim",
            lambda main, sam, d, lo: _sam_claim(main, sam, np.zeros_like(d), np.inf), "real",
            "the real SAM's answer: the drawn outlines are kept")
dark_mutant("the other pieces decided whole at the key's wide tolerance", "background",
            lambda d, sam, lo, hi: (lambda like: (lambda comp, n, main: (
                ((comp == main) & like & ~M.sam_claim((comp == main) & like, sam, d, lo))
                | M.pieces(comp, n, main, like, sam)))(*M.border_pieces(like)))(d < hi),
            "dark", "the gap taken off", "dark clothes on a dark ground")
dark_mutant("the author's tolerance ignored", "keys", lambda sigma, tolerance=1.0: _keys(sigma),
            "tolerance", "more as the tolerance falls")
dark_mutant("the author's threshold ignored", "detail",
            lambda logits, guide, s, outline: _detail(logits, guide, {**s, "threshold": 0.0}, outline),
            "threshold", "a higher threshold keeps less")
dark_mutant("the author's grow ignored", "edged",
            lambda a, s: _edged(a, {**s, "grow": 0.0}), "grow", "grow moves the outline")
dark_mutant("the author's feather ignored", "edged",
            lambda a, s: _edged(a, {**s, "feather": 0.0}), "feather", "a feather softens the edge")
dark_mutant("a click on what was taken off ignored", "click_region",
            lambda fg, x, y, s, **kw: np.zeros(fg.shape, bool), "click", "a click on it gives it back")
dark_mutant("a click on what was kept ignored", "unclick_region",
            lambda fg, x, y, d, lo, hi: np.zeros(fg.shape, bool), "real", "the gap and the strip")
dark_mutant("the refine ignored", "refine", lambda logits, guide: logits, "refine",
            "the refine puts it on the picture's")


# --- the settings -----------------------------------------------------------------------------------

check("no settings are the defaults", M.settings_of(None) == M.settings_of({}) == {
    **M.DEFAULTS, "add": [], "remove": []}, M.settings_of(None))
check("each setting is clamped to its range",
      M.settings_of({"tolerance": 99, "threshold": -99, "grow": 40, "feather": -1})
      == {**M.DEFAULTS, "tolerance": 4.0, "threshold": -6.0, "grow": 12.0, "feather": 0.0})
for bad in ({"remover": "magic"}, {"tolerance": "x"}, {"refine": "yes"}, {"add": [[1]]},
            {"remove": [[1, -2]]}, {"add": [[1, 1]] * (M.MAX_CLICKS + 1)}, {"grow": True}, [1]):
    try:
        M.settings_of(bad)
        check(f"settings that are not readable are refused ({bad})"[:90], False)
    except ValueError:
        check(f"settings that are not readable are refused ({json.dumps(bad)[:40]})", True)
res = M.remove(drawn(*DARK_OF[REAL_NAME]), J, sam=SAM, emb=None,
               settings={"tolerance": 0.8, "add": [[1.0, 2.0]]})
check("the matte's report says the settings it ran and each click's effect",
      res["report"]["settings"]["tolerance"] == 0.8 and res["report"]["clicks"][0]["kind"] == "add"
      and "note" in res["report"]["clicks"][0] and len(res["report"]["key"]) == 2, res["report"])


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
res = M.remove(frame, J, sam=SAM, emb=None, gpu=alpha, settings={"remover": "gpu"})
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
res = M.remove(frame, J, sam=SAM, emb=None, gpu=np.zeros((H, W), np.float32),
               settings={"remover": "gpu"})
check("a GPU mask with nothing in it is the CPU's turn, and the cut says so",
      res["report"]["by"] == "cpu" and "GPU found no character" in res["report"].get("note", ""),
      res["report"])

asked_targets: list[dict] = []


def _record_target(target: dict):
    asked_targets.append(target)
    raise RuntimeError("recorded")


real_transport_for, FILL.transport_for = FILL.transport_for, _record_target
try:
    M._GPU_ALPHA.clear()
    M.gpu_alpha(frame[..., :3], user="u1", run_on="pod")
    M.gpu_alpha(frame[..., :3], user="u1", run_on="local")
finally:
    FILL.transport_for = real_transport_for
check("the GPU background follows the project's Run generation on: RunPod there is serverless, else "
      "the author's own ComfyUI (no transport injected, as the cut calls it)",
      [t.get("transport") for t in asked_targets] == ["serverless", "http"], asked_targets)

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
    check("a frame with nothing on its background is refused, saying what to do: the GPU remover "
          "in the cut screen's Background panel, or the Flipbook's background removal",
          "GPU" in str(e) and "🧽 Background" in str(e) and "Flipbook" in str(e), e)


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


def job(rgba: np.ndarray, background: str = "cpu", gpu=None, matte=None,
        tr: dict | None = None) -> tuple[dict, dict]:
    store = {f"{PREFIX}/sheets/clip.png": page_of(rgba)}
    payload = {"job": "f2r-matte-test", "frame": {"pageKey": f"{PREFIX}/sheets/clip.png",
               "region": {"x": 0, "y": 0, "w": S, "h": S}, "canvas": [S, S]},
               "track": tr or track, "template": {"id": "half-body", "slots": slots},
               "background": background, **({"matte": matte} if matte is not None else {})}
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


def faceless_job() -> tuple[bool, object]:
    """An opaque frame cut with no face tracked: whether its background came off as with its face,
    every part cut, and what its matte says (or why it was refused)."""
    try:
        o, st = job(on_white, tr=dict(track, face=None))
    except ValueError as e:
        return False, e
    got = np.array(Image.open(io.BytesIO(st[f"{o['root']}/frame.png"])).convert("RGBA"))
    k = got[..., 3] > 127
    return (o["matte"]["by"] == "cpu" and float((k & small_in).sum() / (k | small_in).sum()) >= 0.98
            and not o["not_cut"]), o.get("matte")


check("an opaque frame with no face tracked (a hand over the chin, sunglasses) has its background "
      "taken off and is cut all the same", *faceless_job())
_joints = R.joints_of


def _face_required(frame, w, h, legs=False):
    jj = _joints(frame, w, h, legs)
    if not jj["face_tracked"]:
        raise ValueError("The frame has no face tracked: pick another frame.")
    return jj


R.joints_of = _face_required
try:
    _caught = not faceless_job()[0]
finally:
    R.joints_of = _joints
check("mutant: the face required to take a frame's background off fails it", _caught)
check("the frame as drawn is kept beside the cut (source.png), and the matte in cut.json",
      np.array_equal(np.array(Image.open(io.BytesIO(store[f"{root}/source.png"]))), on_white[..., :3])
      and json.loads(store[f"{root}/cut.json"])["matte"]["asked"] == "key")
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
check("…asked the old way (background: gpu), the GPU is the settings' remover",
      out["matte"]["settings"]["remover"] == "gpu", out["matte"].get("settings"))
asked.clear()
sent = {"remover": "key", "tolerance": 0.7, "threshold": 0.5, "refine": False, "grow": 1,
        "feather": 1.5, "add": [[256.0, 300.0]], "remove": [[5.0, 5.0]]}
out, store = job(on_white, matte=sent)
kept_cut = json.loads(store[f"{root}/cut.json"])
first = store[f"{root}/frame.png"]
out_again, store_again = job(on_white, matte=kept_cut["matte"]["settings"])
check("the author's settings are kept with the cut, as read (cut.json's matte.settings)",
      kept_cut["matte"]["settings"] == M.settings_of(sent), kept_cut["matte"].get("settings"))
check("…and a cut again with the settings it kept (Edit cut, Update rig) is the same cut",
      store_again[f"{root}/frame.png"] == first
      and out_again["matte"]["settings"] == kept_cut["matte"]["settings"])
out_plain, store_plain = job(on_white)
check("…and they take effect: the cut with them is not the cut without",
      store_plain[f"{root}/frame.png"] != first
      and out_plain["matte"]["settings"] == M.settings_of(None))
asked.clear()
out, _ = job(on_white, "gpu", _gpu, matte={"remover": "sam"})
check("settings that name their remover win over the old background",
      not asked and out["matte"]["by"] == "sam" and out["matte"]["asked"] == "sam", out.get("matte"))
try:
    job(on_white, matte={"tolerance": "loose"})
    check("a cut whose settings are not readable is refused", False)
except ValueError as e:
    check("a cut whose settings are not readable is refused", "tolerance" in str(e), e)
no_body = dict(track, pose=None)
store_bad = {f"{PREFIX}/sheets/clip.png": page_of(on_white)}
try:
    R.run({"job": "f2r-matte-test", "frame": {"pageKey": f"{PREFIX}/sheets/clip.png",
           "region": {"x": 0, "y": 0, "w": S, "h": S}, "canvas": [S, S]}, "track": no_body,
           "template": {"id": "half-body", "slots": slots}, "background": "gpu"},
          project_prefix=PREFIX, get=store_bad.get, put=lambda k, b, ct: None,
          sam=OutlineSam(small_in, PartSam()), gpu=_gpu)
    check("a frame whose joints are unreadable is refused before anything is sent to the GPU", False)
except ValueError as e:
    check("a frame whose joints are unreadable is refused before anything is sent to the GPU",
          not asked and "body" in str(e), e)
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
