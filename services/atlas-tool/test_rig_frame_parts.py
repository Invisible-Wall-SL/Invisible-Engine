"""Frame to rig's parts and sheet (`rig_frame_parts.py`, phase F2b) on the cut fixture.

Run:  py test_rig_frame_parts.py   (from services/atlas-tool, PYTHONPATH=../_shared:.)

The fixture (`fixtures/rig_from_frame/`) is the F1 gate's drawn half-body character; `parts/` holds
its cut with props (F1's job, SAM answering the recorded masks), the request the launcher makes for
that cut (`parts/request.json`, written by `tools/rigger-spike/frame-rig.mjs --write` from the shipped
fit) and the sheet this job makes from it (`parts/sheet.png` + `sheet.json`), which the rigger spike
poses through engine-rig for the F2 gate. Asserted here:

- the committed cut is F1's cut of the fixture now (else remake: `--write-cut`, then the spike's
  `--write`, then `--write`), and the committed sheet is this job's from the committed request;
- every pixel of the character, its soft edge too, is in exactly one part's image;
- a part's hidden pixels under a part drawn in front are made (occluded), the ones over a part drawn
  behind that it is joined to keep the frame's own (overlap: a joint's round end); over a part drawn
  behind that it is not joined to, the torso goes on, made (the squatting fixture's knee inside its
  outline: the owner's crouch), and any other part ends (a neck over a hand at the chin); a part a
  template brings of its own joins every part; the pelvis goes on through the waist and the hips under
  what is drawn in front of it only (the squatting fixture's right forearm, hand and thigh), never
  over a part drawn behind it; a prop's host is whole under it within its own outline,
  never where the prop reaches past it (glasses past the cheek, an earring off the ear, a bracelet's
  edge past the forearm);
- but this frame's pixels of a part taken from another frame, and what the author's touch-ups took
  off a part, are never its own: they are made (the squatting fixture's foot in front of its shin, a
  hand's cuff painted onto the forearm), the cut's own map read from `labels.cut.png`, or back off
  `overlay.png` for a cut made before it was written;
- the occluded pixels are painted from the part's own colours on the CPU and marked `cpu`;
- a part made whole keeps its silhouette (a drawn limb, tapering and bulging, hidden across its
  middle): its outline goes on as the drawn one does, nothing is made outside it, its drawn edge
  is carried along the made outline, and its own pixels come back untouched;
- each canvas is turned to its bone's rest (an arm hangs straight down from its centre) and, drawn
  back through its matrix in the draw order, redraws the frame (alpha IoU ≥ 0.99); its `seen` (for
  a GPU redraw that removes what covers it) drawn back is the frame there too, the arm over the torso;
- a torso in a hood is never made behind what the head wears (its sunglasses), only the head is, nor
  over the chin a hand hides (the head counts whole), though it still is behind the hand below it;
- a head with a hand on its jaw is made under it only within the face (its jaw), never as the hull's
  wedge past it below the cheeks, never over a part drawn behind it (the hood) nor over what a
  touch-up painted off it; its redraw is told what covers it, the most first, a part covering none
  not named; it is one piece with what shows of it (never under a fingertip past a gap), and a speck
  of it the cut left in the hood is the hood's;
- a part's rim — made pixels the warp blurs out of its own soft outline, nothing covering them — is
  soft and never covered, and a part that hides nothing makes nothing else (nothing for 🎨);
- a prop left ✗ is drawn into its host; a limb out of the picture is reported cut off;
- a part the template draws no image for (`merge`: no hands) is drawn into the part it names, every
  pixel of it, and so are the props it hosts; a merge into nothing placed is refused;
- a part taken from another frame (per-part frames) is made from that frame's kept cut, placed there
  by its own matrix, and reported with the frame it came from;
- a frame with no face tracked (a hand over the chin, sunglasses) gives every part but the head,
  the cut's own or another frame's; the head is refused from it, naming its frame;
- a taken glasses prop takes its frame (its host's pixels just round it, sized by the glasses), which
  the head then makes, and no other prop does; the head is reported with the face features its
  hidden pixels cover a point of (a hand over a mouth's corner names the mouth), none without a face;
- the sheet is written as a project sheet, untrimmed and named by part, stamped as this cut's: the
  same cut may make it again, another sheet of that name is never overwritten; `parts.json` keeps
  the report; a bad request is refused, a GPU fill in place of the CPU's too (the GPU redraw is
  `rig_frame_fill.py`'s, taken per part: `test_rig_frame_fill.py`);
- the sheet's page is the smallest any packing order gives: the owner's NellyRigtest frame 80 (2026×2114
  placed largest-area first) on one 2048 page, a larger rig on up to 4096 a side, and past that an
  error naming the largest parts and what sizes them;
- a mutant planted per guard turns it red.
"""
from __future__ import annotations

import copy
import io
import json
import sys
import tempfile
from pathlib import Path

import cv2
import numpy as np
from PIL import Image

import rig_frame_parts as P
import rig_from_frame as R

FAILED: list[str] = []
FIX = Path(__file__).resolve().parent / "fixtures" / "rig_from_frame"
PARTS = FIX / "parts"
WRITE_CUT = "--write-cut" in sys.argv
WRITE = "--write" in sys.argv
QUIET = [False]


def check(label: str, cond: bool, detail: object = "") -> bool:
    if not QUIET[0]:
        print(f"{'ok  ' if cond else 'FAIL'} {label}{'' if cond else f'  {detail}'}")
        if not cond:
            FAILED.append(label)
    return bool(cond)


rgba = np.array(Image.open(FIX / "frame.png").convert("RGBA"))
H, W = rgba.shape[:2]
alpha = rgba[..., 3]
track = json.loads((FIX / "track.json").read_text(encoding="utf8"))

# --- the cut: F1's job on the fixture, SAM answering the recorded masks --------------------------


def fixture_cut() -> tuple[dict, np.ndarray]:
    slots = json.loads((FIX / "slots.json").read_text(encoding="utf8"))
    stored = json.loads((FIX / "prompts.json").read_text(encoding="utf8"))
    bits = np.array(Image.open(FIX / "reference.png")).astype(np.int64)
    drawn = np.array(Image.open(FIX / "accessories.png")) > 0

    def key(pos, neg, box) -> tuple:
        return tuple(round(float(v), 3) for v in [*np.ravel(pos), -1, *np.ravel(neg), -2, *box])

    masks = {key(p["pos"], p["neg"], p["box"]): (bits >> k) & 1 for k, p in enumerate(stored)}
    sure = float(json.loads((FIX / "reference.json").read_text(encoding="utf8"))["mask_logit"])

    class StubSam:
        def embed(self, rgb):
            return R.Embedding(None, None, None, rgb.shape[:2])

        def logits(self, e, pos, neg, box):
            m = masks.get(key(pos, neg, box))
            if m is None:
                m = np.zeros((H, W), np.int64)
                x0, y0, x1, y1 = (int(v) for v in box)
                m[y0:y1 + 1, x0:x1 + 1] = drawn[y0:y1 + 1, x0:x1 + 1]
            return np.where(m > 0, sure, -sure).astype(np.float32)

    real = R.accessories
    R.accessories = lambda rgb, seg: drawn.astype(np.float32)
    try:
        res = R.cut(rgba, track, slots, sam=StubSam(), seg=object())
    finally:
        R.accessories = real
    report = {k: v for k, v in res["report"].items() if k != "timings"}
    doc = {"version": 1, "job": "f2r-fixture-0001", "template": "half-body", "size": [W, H],
           "names": res["names"], "background": R.BACKGROUND, "neck": "neck" in res["names"], **report}
    return doc, res["labels"]


cut, labels = fixture_cut()
if WRITE_CUT:
    PARTS.mkdir(exist_ok=True)
    (PARTS / "cut.json").write_text(json.dumps(cut, indent=1) + "\n", encoding="utf8")
    Image.fromarray(labels).save(PARTS / "labels.png")
    print("wrote parts/cut.json and parts/labels.png; now: node tools/rigger-spike/frame-rig.mjs --write")
    sys.exit(0)

check("the committed cut is F1's cut of the fixture",
      json.loads((PARTS / "cut.json").read_text(encoding="utf8")) == cut
      and np.array_equal(np.array(Image.open(PARTS / "labels.png")), labels),
      "remake: --write-cut, node tools/rigger-spike/frame-rig.mjs --write, --write")
request = json.loads((PARTS / "request.json").read_text(encoding="utf8"))
v = P.validate(request)
rank = {n: i for i, n in enumerate(v["order"])}


def make() -> dict:
    return P.make_parts(rgba, labels, cut, track, v)


def frame_pose(images: dict) -> np.ndarray:
    """Each image drawn back into the frame as the rig poses it, in the draw order (premultiplied):
    a canvas pixel's centre is its attachment's local point, the matrix takes it to the rig's world
    (rig units, y up) and the scale and origin to the frame's pixels."""
    out = np.zeros((H, W, 4), np.float32)
    k, (ox, oy) = v["scale"], v["origin"]
    for n in v["order"]:
        if n not in images:
            continue
        im = images[n].astype(np.float32) / 255.0
        a, b, c, d, tx, ty = v["matrices"][n]
        h_, w_ = im.shape[:2]
        corners = []
        for i, jj in ((0, 0), (1, 0), (0, 1)):
            lu, lv = i * w_ - w_ / 2, h_ / 2 - jj * h_
            wx, wy = a * lu + b * lv + tx, c * lu + d * lv + ty
            corners.append([wx / k + ox - 0.5, -wy / k + oy - 0.5])
        A = cv2.getAffineTransform(np.float32([[-0.5, -0.5], [w_ - 0.5, -0.5], [-0.5, h_ - 0.5]]),
                                   np.float32(corners))
        pre = np.dstack([im[..., :3] * im[..., 3:4], im[..., 3:4]])
        got = cv2.warpAffine(pre, A.astype(np.float32), (W, H), flags=cv2.INTER_LINEAR,
                             borderMode=cv2.BORDER_CONSTANT, borderValue=(0, 0, 0, 0))
        a = got[..., 3:4]
        out = got + out * (1 - a)
    return out


def hull(m: np.ndarray) -> np.ndarray:
    """A mask's convex hull, filled."""
    out = np.zeros(m.shape, np.uint8)
    cv2.fillPoly(out, [cv2.convexHull(np.argwhere(m)[:, ::-1].astype(np.int32))], 1)
    return out.astype(bool) | m


# --- guards: each returns whether it holds ---------------------------------------------------------


def g_partition() -> bool:
    # The fixture is drawn with a hard outline: give it a soft one, two pixels of alpha 40 and 90.
    soft = alpha.copy()
    k = np.ones((3, 3), np.uint8)
    one = cv2.dilate((alpha > 0).astype(np.uint8), k).astype(bool) & (alpha == 0)
    two = cv2.dilate((alpha > 0).astype(np.uint8), k, iterations=2).astype(bool) & (alpha == 0) & ~one
    soft[one], soft[two] = 90, 40
    edged = P.with_edges(labels, soft)
    return check("every pixel of the character, its soft edge too, is in exactly one part",
                 bool(((edged != R.BACKGROUND) == (soft > 0)).all())
                 and bool((edged[alpha > 127] == labels[alpha > 127]).all()) and two.any(),
                 f"{int(((edged != R.BACKGROUND) != (soft > 0)).sum())} px off")


def g_hidden() -> bool:
    j = R.joints_of(track, W, H)
    masks, hosts = P.part_masks(labels, cut)
    lay = P.layers(masks, hosts, v["order"], j, alpha)
    ok_front = True
    for n, layer in lay.items():
        front = np.zeros((H, W), bool)
        for o in lay:
            if rank[o] > rank[n]:
                front |= lay[o]["vis"]
        ok_front &= bool((layer["occluded"] <= front).all()) and not (layer["overlap"] & front).any()
        ok_front &= bool((layer["whole"] <= (alpha > 127)).all())
    rep = make()["report"]
    inside = alpha > 127
    vis = {n: m & inside for n, m in masks.items()}
    worn = all(bool(((lay[p]["vis"] & hull(P.shape_of(h, vis, j, inside, alpha, hosts)["whole"]))
                     <= lay[h]["whole"]).all()) for p, h in hosts.items())
    return (check("what a part hides under a part in front is made, over a part behind it keeps the "
                  "frame's own", ok_front)
            & check("the forearm under its hand is made, the hand's wrist end over the forearm and an "
                    "arm's shoulder end over the torso keep the frame's own",
                    rep["lower_arm_l"]["occluded_px"] > 0 and rep["hand_l"]["overlap_px"] > 0
                    and rep["upper_arm_l"]["overlap_px"] > 0,
                    str((rep["lower_arm_l"], rep["hand_l"], rep["upper_arm_l"])))
            & check("the torso behind the arm folded over it is made",
                    rep["torso"]["occluded_px"] > 2000, str(rep["torso"]))
            & check("a prop's host is whole under it, within its own outline", worn
                    and rep["head"]["under_props_px"] > 0,
                    str(rep["head"])))


def g_fill() -> bool:
    made = make()
    rep, images = made["report"], made["images"]
    marked = all((r["filled"] == "cpu") == (r["occluded_px"] > 0) for r in rep.values())
    # The torso's made pixels, read back in the frame: painted from the torso, not left black.
    j = R.joints_of(track, W, H)
    masks, hosts = P.part_masks(labels, cut)
    lay = P.layers(masks, hosts, v["order"], j, alpha)
    torso = frame_pose({"torso": images["torso"]})
    occ = lay["torso"]["occluded"] & (torso[..., 3] > 0.99)
    ring = cv2.dilate(occ.astype(np.uint8), np.ones((25, 25), np.uint8)).astype(bool) & lay["torso"]["vis"]
    made_c = (torso[..., :3][occ] / torso[..., 3:4][occ]) * 255
    own_c = rgba[..., :3][ring].astype(np.float32)
    near = float(np.linalg.norm(np.median(made_c, 0) - np.median(own_c, 0)))
    return (check("what a part hides is filled on the CPU, and marked so", marked,
                  str({n: (r["filled"], r["occluded_px"]) for n, r in rep.items()}))
            & check("the made pixels are painted from the part's own colours around them (Telea)",
                    occ.sum() > 1000 and near < 25, f"{int(occ.sum())} px, {near:.1f} off"))


OUTLINE_C, SKIN_C, SHINE_C = (40, 20, 10), (200, 120, 80), (235, 175, 135)


def silhouette_scene():
    """A drawn limb hanging from (100, 30) to (100, 200): its left edge bulging (a muscle), its
    right edge tapering, a dark 2-px outline and a highlight down it; a part in front hides its
    middle (y 90–140). Returns the frame, the true limb, the masks and the joints."""
    h, w = 240, 200
    yy, xx = np.mgrid[0:h, 0:w]
    t = np.clip((yy + 0.5 - 30) / 170, 0, 1)
    left = 100 - (14 + 12 * np.sin(np.pi * t))
    right = 100 + (20 - 10 * t)
    limb = (xx + 0.5 >= left) & (xx + 0.5 <= right) & (yy >= 30) & (yy < 200)
    rgba = np.zeros((h, w, 4), np.uint8)
    rgba[limb] = (*SKIN_C, 255)
    edge = limb & ((xx + 0.5 - left < 2.5) | (right - xx - 0.5 < 2.5))
    rgba[edge] = (*OUTLINE_C, 255)
    shine = limb & ~edge & (np.abs(xx + 0.5 - (left + (right - left) * 0.6)) < 2)
    rgba[shine] = (*SHINE_C, 255)
    front = np.zeros((h, w), bool)
    front[90:140, 50:160] = True
    rgba[front] = (90, 90, 200, 255)
    masks = {"upper_arm_l": limb & ~front, "hand_l": front}
    j = {"shoulder_l": np.array([100.0, 30.0]), "elbow_l": np.array([100.0, 200.0]), "hands": {}}
    return rgba, limb, masks, j


def g_silhouette() -> bool:
    rgba_s, limb, masks, j = silhouette_scene()
    alpha_s = rgba_s[..., 3]
    lay = P.layers(masks, {}, ["upper_arm_l", "hand_l"], j, alpha_s)["upper_arm_l"]
    hid = np.zeros(limb.shape, bool)
    hid[90:140] = True
    want, got = limb & hid, lay["whole"] & hid
    iou = float((want & got).sum() / max(1, (want | got).sum()))
    ring = cv2.dilate(limb.astype(np.uint8), np.ones((5, 5), np.uint8)).astype(bool)
    outside = int((lay["whole"] & ~ring).sum())
    lay["edge"] = np.zeros(limb.shape, bool)
    # Placed 1:1 on the frame (rig units = pixels, a whole-pixel shift), so a canvas pixel is a frame one.
    img, size, _known, _seen, _rim = P.part_canvas(rgba_s, lay, [1.0, 0.0, 0.0, 1.0, 100.0, -120.0], 1.0, [0.0, 0.0], "cpu")
    canvas = np.zeros_like(rgba_s)
    x0, y0 = 100 - size[0] // 2, 120 - size[1] // 2
    canvas[y0:y0 + size[1], x0:x0 + size[0]] = img
    own = lay["vis"] & (alpha_s > 127)
    untouched = bool((canvas[own][:, :3] == rgba_s[own][:, :3]).all())
    # The made outline's own edge band (as deep as the drawn outline), on both sides.
    depth = cv2.distanceTransform(lay["whole"].astype(np.uint8), cv2.DIST_L2, 3)
    rim = lay["occluded"] & hid & (depth >= 1) & (depth <= 2) & (canvas[..., 3] == 255)
    off = float(np.abs(canvas[rim][:, :3].astype(np.float32) - OUTLINE_C).mean()) if rim.any() else 999.0
    print(f"     a limb hidden across its middle: outline IoU {iou:.3f}, {outside} px made outside it, "
          f"its edge carried {off:.1f}/255 off the drawn one")
    return (check("a hidden limb's outline goes on as the drawn one does (IoU ≥ 0.9 where hidden)",
                  iou >= 0.9, f"{iou:.3f}")
            & check("nothing is made outside the part's outline", outside == 0, f"{outside} px")
            & check("its drawn edge is carried along the made outline", rim.sum() > 20 and off < 40,
                    f"{int(rim.sum())} px, {off:.1f} off")
            & check("its own pixels come back untouched", untouched))


def g_rest() -> bool:
    images = make()["images"]
    hang = True
    detail = []
    for n in ("upper_arm_l", "lower_arm_l", "upper_arm_r", "lower_arm_r"):
        a = images[n][..., 3].astype(np.float32)
        ys, xs = np.nonzero(a > 127)
        cx, cy = xs.mean() + 0.5, ys.mean() + 0.5
        h_, w_ = a.shape
        hang &= abs(cx - w_ / 2) < 4 and cy > h_ / 2 + 10
        detail.append(f"{n} ({cx - w_ / 2:.1f}, {cy - h_ / 2:.1f})")
    return check("each limb's canvas is turned to its bone's rest: it hangs straight down from its "
                 "centre", hang, ", ".join(detail))


def g_redraw() -> bool:
    got = frame_pose(make()["images"])
    fa, ga = alpha > 127, got[..., 3] > 0.5
    iou = float((fa & ga).sum() / (fa | ga).sum())
    both = fa & ga
    err = float(np.abs(got[..., :3][both] / got[..., 3:4][both] * 255 - rgba[..., :3][both]).mean())
    print(f"     the canvases drawn back in the frame's pose: alpha IoU {iou:.4f}, colour off {err:.2f}")
    return (check("the canvases drawn back through their matrices redraw the frame (IoU ≥ 0.99)",
                  iou >= 0.99, f"{iou:.4f}")
            & check("in its colours (≤ 6/255 on average)", err <= 6, f"{err:.2f}"))


def g_seen() -> bool:
    # The torso's GPU redraw is shown the arm folded over it and told to remove it (rig_frame_fill's
    # `removes`): shown a hole the arm's shape, it drew the arm back (the owner's frame 10).
    made = make()
    j = R.joints_of(track, W, H, R.has_legs(cut["names"]))
    masks, hosts = P.part_masks(labels, cut)
    P.glasses_frame(masks, hosts)
    occ = P.layers(masks, hosts, v["order"], j, alpha)["torso"]["occluded"]
    seen, filled = frame_pose({"torso": made["seen"]["torso"]}), frame_pose({"torso": made["images"]["torso"]})
    inner = cv2.erode(occ.astype(np.uint8), np.ones((5, 5), np.uint8)).astype(bool) & (seen[..., 3] > 0.99)

    def off(posed):
        return float(np.abs(posed[..., :3][inner] / posed[..., 3:4][inner] * 255 - rgba[..., :3][inner]).mean())

    rest = all(np.array_equal(made["seen"][n][..., 3], made["images"][n][..., 3])
               and np.array_equal(made["seen"][n][made["known"][n]], made["images"][n][made["known"][n]])
               for n in made["images"])
    return check("each part's `seen` is its image with its made pixels as the frame shows them: the "
                 "torso's, drawn back in the frame's pose, is the arm folded over it, not the CPU fill",
                 inner.sum() > 1000 and off(seen) <= 6 and off(filled) > 20 and rest,
                 (int(inner.sum()), round(off(seen), 2), round(off(filled), 2), rest))


def g_untaken() -> bool:
    off = copy.deepcopy(cut)
    chain = next(p for p in off["props"] if p["name"] == "prop_chain")
    chain["take"] = False
    vv = dict(v, matrices={k: m for k, m in v["matrices"].items() if k != "prop_chain"},
              order=[n for n in v["order"] if n != "prop_chain"])
    rep = P.make_parts(rgba, labels, off, track, vv)["report"]
    base = make()["report"]
    return check("a prop left ✗ is drawn into its host",
                 "prop_chain" not in rep and rep["torso"]["visible_px"]
                 == base["torso"]["visible_px"] + base["prop_chain"]["visible_px"],
                 f"{rep.get('torso', {}).get('visible_px')} vs {base['torso']['visible_px']}"
                 f" + {base['prop_chain']['visible_px']}")


def g_merged() -> bool:
    # No hands (rig-modules §5): each hand drawn into its forearm, no image placed for it.
    merge = {"hand_l": "lower_arm_l", "hand_r": "lower_arm_r"}
    vv = dict(v, merge=merge,
              matrices={k: m for k, m in v["matrices"].items() if k not in merge},
              order=[n for n in v["order"] if n not in merge])
    made = P.make_parts(rgba, labels, cut, track, vv)
    rep = made["report"]

    def seen(n: str) -> int:
        return int(((labels == cut["names"].index(n)) & (alpha > 127)).sum())

    sums = all(rep[t]["visible_px"] == seen(t) + seen(p) for p, t in merge.items())
    try:
        P.validate({**request, "merge": {"hand_l": "tail"}})
        refused = False
    except ValueError as e:
        refused = "hand_l" in str(e)
    return (check("no hands: each hand's pixels drawn into its forearm, no image of its own",
                  sums and not set(merge) & set(made["images"])
                  and all(rep[t].get("drawn_in") == [p] for p, t in merge.items()),
                  str({t: (rep[t]["visible_px"], seen(t), seen(p)) for p, t in merge.items()}))
            & check("no hands: a merge into a part placed for no image is refused", refused))


def g_cut_off() -> bool:
    j = R.joints_of(track, W, H)
    out = dict(j, **{"elbow_r": np.array([W + 120.0, j["elbow_r"][1]])},
               hands={**j["hands"], "r": {"pts": j["hands"]["r"]["pts"] + [W + 60.0 - j["hands"]["r"]["pts"][0][0], 0]}})
    rep = make()["report"]
    return check("a limb out of the picture is reported cut off, none in it is",
                 all(r["cut_off"] == 0 for r in rep.values())
                 and P.cut_off("lower_arm_r", out, W, H) >= P.CROPPED,
                 str({n: r["cut_off"] for n, r in rep.items()}))


class Store:
    """R2 as a dict, conditional like the real one."""

    def __init__(self, objects: dict):
        self.objects = objects
        self.Conflict = type("Conflict", (Exception,), {})

    def put(self, k, b, ct=None, if_match=None, if_none_match=None):
        if if_none_match == "*" and k in self.objects:
            raise self.Conflict(k)
        if if_match and self.objects.get(k, (None,))[0] is None:
            raise self.Conflict(k)
        self.objects[k] = b

    def get_with_etag(self, k):
        return (self.objects[k], "e") if k in self.objects else None


PREFIX = "acme/game1"
ROOT = f"{PREFIX}/rig-from-frame/{cut['job']}"


def job_files(c: dict | None = None, tr: dict | None = None) -> dict:
    def png(a) -> bytes:
        buf = io.BytesIO()
        Image.fromarray(a).save(buf, "PNG")
        return buf.getvalue()

    return {f"{ROOT}/cut.json": json.dumps(c or cut).encode(), f"{ROOT}/frame.png": png(rgba),
            f"{ROOT}/labels.png": png(labels),
            f"{ROOT}/track.json": json.dumps(tr or track).encode()}


def run_real(objects: dict, payload: dict) -> dict:
    """The job with the real sheet writer, R2 and the staging disk stood in."""
    import video_to_clip

    store = Store(objects)
    real = (video_to_clip.storage.put, video_to_clip.storage.get_with_etag,
            video_to_clip.storage.Conflict, video_to_clip.project_paths.resolve)
    tmp = Path(tempfile.mkdtemp(prefix="iw-f2b-"))
    video_to_clip.storage.put, video_to_clip.storage.get_with_etag = store.put, store.get_with_etag
    video_to_clip.storage.Conflict = store.Conflict
    video_to_clip.project_paths.resolve = lambda: {
        "r2_project_prefix": PREFIX, "staging_root": tmp, "manifest_dir": tmp / "manifests"}
    try:
        return P.run(payload, project_prefix=PREFIX, get=objects.get,
                     put=lambda k, b, ct=None: objects.__setitem__(k, b))
    finally:
        (video_to_clip.storage.put, video_to_clip.storage.get_with_etag,
         video_to_clip.storage.Conflict, video_to_clip.project_paths.resolve) = real


def g_sheet() -> bool:
    objects = job_files()
    doc = run_real(objects, request)
    man_key = f"{PREFIX}/manifests/atlas_manifest_Fixture_parts.json"
    man = json.loads(objects[man_key])
    regions = {r["name"]: r for r in man["regions"]}
    placed = set(v["matrices"])
    named = set(regions) == placed and doc["manifestKey"] == man_key
    untrimmed = all(r["offX"] == 0 and r["offY"] == 0 and r["origW"] == r["w"] and r["origH"] == r["h"]
                    and not r["rotated"] for r in regions.values())
    stamped = man.get("rig_from_frame", {}).get("job") == cut["job"] and "frame to rig" in man["_comment"]
    kept = json.loads(objects[f"{ROOT}/parts.json"])["parts"].keys() == doc["parts"].keys()
    again = run_real(objects, request)["manifestKey"] == man_key

    def refused(payload: dict) -> bool:
        try:
            run_real(objects, payload)
            return False
        except ValueError as e:
            return "already exists" in str(e)

    # Another cut's sheet of that name: kept unless 🔄 Update rig asks (`replace`) on the version it
    # saw (`replace_etag`; the fake store's is "e"); an artist's, never.
    stamped_other = json.loads(objects[man_key])
    stamped_other["rig_from_frame"] = {**stamped_other["rig_from_frame"], "job": "f2r-another-cut"}
    objects[man_key] = json.dumps(stamped_other).encode()
    other_kept = (refused(request) and refused({**request, "replace": True})
                  and refused({**request, "replace": True, "replace_etag": '"stale"'}))
    replaced = run_real(objects, {**request, "replace": True, "replace_etag": '"e"'})["manifestKey"] == man_key
    objects[man_key] = json.dumps({"_comment": "an artist's own sheet", "regions": []}).encode()
    foreign = refused(request) and refused({**request, "replace": True, "replace_etag": '"e"'})
    if WRITE:
        page = objects[man["atlas"]["source_image_path"]]
        (PARTS / "sheet.png").write_bytes(page)
        (PARTS / "sheet.json").write_text(json.dumps(
            {"width": man["atlas"]["width"], "height": man["atlas"]["height"],
             "regions": man["regions"], "parts": doc["parts"]}, indent=1) + "\n", encoding="utf8")
        print("     wrote parts/sheet.png and parts/sheet.json")
    same = True
    if not WRITE:
        want = json.loads((PARTS / "sheet.json").read_text(encoding="utf8"))
        a = np.array(Image.open(io.BytesIO(objects[man["atlas"]["source_image_path"]])).convert("RGBA")).astype(np.int16)
        b = np.array(Image.open(PARTS / "sheet.png").convert("RGBA")).astype(np.int16)
        same = (want["regions"] == man["regions"] and a.shape == b.shape
                and float(np.abs(a - b).mean()) < 0.5 and int(np.abs(a - b).max()) <= 64)
    return (check("the sheet is a project sheet named by part, the props among them", named,
                  f"{sorted(regions)} vs {sorted(placed)}")
            & check("untrimmed: each image keeps its centre on its bone", untrimmed)
            & check("stamped as this cut's, and the report kept as parts.json", stamped and kept)
            & check("the same cut makes it again; another sheet of that name is never overwritten",
                    again and foreign)
            & check("another cut's sheet is written over only when asked (🔄 Update rig's replace), "
                    "and only the version the launcher saw", other_kept and replaced)
            & check("the committed sheet is this job's from the committed request", same,
                    "remake: py test_rig_frame_parts.py --write"))


def g_refused() -> bool:
    def refused(p: dict, needle: str = "") -> bool:
        try:
            P.validate(p)
        except ValueError as e:
            return needle.lower() in str(e).lower()
        return False

    m0 = request["parts"][0]
    bad_m = dict(m0, matrix=[float("nan"), *m0["matrix"][1:]])
    flat = dict(m0, matrix=[1, 2, 2, 4, 0, 0])
    unknown = dict(v, matrices={**v["matrices"], "tail": v["matrices"]["torso"]},
                   order=[*v["order"], "tail"])
    missing = dict(v, matrices={k: m for k, m in v["matrices"].items() if k != "torso"})
    try:
        P.make_parts(rgba, labels, cut, track, unknown)
        no_part = False
    except ValueError as e:
        no_part = "no tail" in str(e)
    try:
        P.make_parts(rgba, labels, cut, track, missing)
        unplaced = False
    except ValueError as e:
        unplaced = "torso" in str(e)
    return check("a bad request is refused, saying why: the job, the sheet name, a part's place, "
                 "the order, a part the cut has not or one left unplaced, a GPU fill in place of the "
                 "CPU's, a GPU redraw that is no redraw or taken for a part not placed",
                 refused({**request, "job": "../x"}, "job") and refused({**request, "sheet": "a/b"}, "sheet")
                 and refused({**request, "scale": 0}, "scale")
                 and refused({**request, "parts": [bad_m, *request["parts"][1:]]}, "place")
                 and refused({**request, "parts": [flat, *request["parts"][1:]]}, "no area")
                 and refused({**request, "order": request["order"][1:]}, "order")
                 and refused({**request, "fill": "gpu"}, "cpu")
                 and refused({**request, "gpu": {"torso": "../x"}}, "gpu")
                 and refused({**request, "gpu": {"tail": "fill-abcdef12"}}, "not placed")
                 and no_part and unplaced)


OTHER = "f2r-fixture-0002"
SHIFT = (6, -4)


def other_cut_files(face: bool = True) -> dict:
    """Another frame's kept cut: the fixture drawn SHIFT px over, its colours inverted (so a part
    made from it is told from one made from the fixture), its joints moved with it; without `face`,
    its face not tracked (a hand over the chin, sunglasses)."""
    dx, dy = SHIFT
    moved = np.roll(np.roll(rgba, dy, 0), dx, 1).copy()
    moved[..., :3] = 255 - moved[..., :3]
    lab = np.roll(np.roll(labels, dy, 0), dx, 1)

    def shift(pts):
        return [[p[0] + dx / W, p[1] + dy / H, *p[2:]] if p else p for p in pts]

    tr = copy.deepcopy(track)
    tr["pose"]["landmarks"] = shift(tr["pose"]["landmarks"])
    tr["face"] = {**tr["face"], "landmarks": shift(tr["face"]["landmarks"])} if face else None
    for hd in tr["hands"]:
        hd["landmarks"] = shift(hd["landmarks"])
    other = dict(copy.deepcopy(cut), job=OTHER, clip={"id": "fixture", "frame": 7})

    def png(a) -> bytes:
        buf = io.BytesIO()
        Image.fromarray(a).save(buf, "PNG")
        return buf.getvalue()

    root = f"{PREFIX}/rig-from-frame/{OTHER}"
    return {f"{root}/cut.json": json.dumps(other).encode(), f"{root}/frame.png": png(moved),
            f"{root}/labels.png": png(lab), f"{root}/track.json": json.dumps(tr).encode()}


def from_other(names: list[str]) -> list[dict]:
    """The request's parts with `names` taken from the other frame: each placed there by its matrix
    moved with the frame."""
    k = v["scale"]
    out = []
    for p in request["parts"]:
        if p["name"] in names:
            m = list(p["matrix"])
            m[4] += k * SHIFT[0]
            m[5] -= k * SHIFT[1]
            p = dict(p, matrix=m, source={"job": OTHER, "scale": k, "origin": v["origin"]})
        out.append(p)
    return out


def g_sources() -> bool:
    parts = from_other(["upper_arm_l"])
    vv = P.validate({**request, "parts": parts})
    objects = {**job_files(), **other_cut_files()}
    theirs = P.from_other_cut(OTHER, ["upper_arm_l"], vv, PREFIX, objects.get)
    mine = make()
    a, b = theirs["images"]["upper_arm_l"], mine["images"]["upper_arm_l"]
    own = (a[..., 3] == 255) & (b[..., 3] == 255) & theirs["known"]["upper_arm_l"] & mine["known"][
        "upper_arm_l"]
    inverted = a.shape == b.shape and own.sum() > 1000 and float(
        np.abs(a[..., :3][own].astype(np.int16) - (255 - b[..., :3][own].astype(np.int16))).mean()) < 3
    # The same outline; its round end over that frame's torso is made there (`not_own`: that torso
    # is not in the rig), anti-aliased as a made edge is: the alpha differs only within 2 px of it.
    made_there = cv2.dilate((~theirs["known"]["upper_arm_l"] & mine["known"]["upper_arm_l"]).astype(
        np.uint8), np.ones((5, 5), np.uint8)).astype(bool)
    same_shape = a.shape == b.shape and bool(((a[..., 3] > 0) == (b[..., 3] > 0)).all()) and bool((
        (np.abs(a[..., 3].astype(np.int16) - b[..., 3]) > 2) <= made_there).all())
    rt, rm = theirs["report"]["upper_arm_l"], mine["report"]["upper_arm_l"]
    end_made = rm["overlap_px"] > 0 and rt["overlap_px"] == 0 and (
        rt["occluded_px"] == rm["occluded_px"] + rm["overlap_px"])
    doc = run_real(objects, {**request, "parts": parts})
    told = doc["parts"]["upper_arm_l"].get("from") == {"job": OTHER, "frame": 7} and all(
        "from" not in r for n, r in doc["parts"].items() if n != "upper_arm_l")
    try:
        P.validate({**request, "parts": [dict(parts[0], source={"job": request["job"], "scale": 1,
                                                                 "origin": [0, 0]}), *parts[1:]]})
        own_job = False
    except ValueError:
        own_job = True
    return (check("a part taken from another frame is made from that frame's kept cut, placed there",
                  inverted and same_shape)
            & check("… its round end over that frame's other parts (not in the rig) made, not kept",
                    end_made, (rt, rm))
            & check("… reported with the frame it came from, the other parts from the cut's own",
                    told, str({n: r.get("from") for n, r in doc["parts"].items()}))
            & check("a part is taken from another cut, not the cut's own", own_job))


def g_faceless() -> bool:
    # Frames whose face the tracker lost (a hand over the chin, sunglasses): the other frame's, and
    # the cut's own (frame 0) with the head taken from a frame that has its face, the neck with it
    # (the plan's; the neck's axis ends at the jaw).
    head = ["head", "neck"]
    vv = P.validate({**request, "parts": from_other(["upper_arm_l", "head"])})
    lost = {**job_files(), **other_cut_files(face=False)}
    limb = P.from_other_cut(OTHER, ["upper_arm_l"], vv, PREFIX, lost.get)["images"]["upper_arm_l"]
    seen = P.from_other_cut(OTHER, ["upper_arm_l"], vv, PREFIX,
                            {**job_files(), **other_cut_files()}.get)["images"]["upper_arm_l"]
    main = dict(cut, clip={"id": "fixture", "frame": 0})
    no_face = dict(track, face=None)
    rest = P.make_parts(rgba, labels, main, no_face, v, elsewhere=frozenset(head))["images"]
    mine = make()["images"]
    doc = run_real({**job_files(main, no_face), **other_cut_files()},
                   {**request, "parts": from_other(head)})

    def said(f) -> str:
        try:
            f()
        except ValueError as e:
            return str(e)
        return ""

    theirs = said(lambda: P.from_other_cut(OTHER, ["head"], vv, PREFIX, lost.get))
    own = said(lambda: P.make_parts(rgba, labels, main, no_face, v))
    return (check("a frame with no face tracked gives a limb, as it would with its face",
                  np.array_equal(limb, seen))
            & check("…and the cut's own frame without its face every part but the head, the head "
                    "and the neck taken from a frame with its face (the job end to end)",
                    set(rest) == set(mine) - set(head)
                    and all(np.array_equal(rest[n], mine[n]) for n in rest)
                    and doc["parts"]["head"].get("from") == {"job": OTHER, "frame": 7},
                    f"{sorted(set(mine) ^ set(rest))}, differ: "
                    f"{[n for n in rest if not np.array_equal(rest[n], mine.get(n))]}, "
                    f"head from {doc['parts']['head'].get('from')}")
            & check("the head is never made from a frame with no face: refused naming the head, "
                    "its frame and how to pick another",
                    "head is cut from frame 7" in theirs and "frame chip" in theirs
                    and "head is cut from frame 0" in own, f"{theirs} | {own}"))


def g_glasses() -> bool:
    # The owner's NellyRigtest frame 10: the rims round each lens were left in the head, and the GPU
    # redraw drew them back as glasses frames.
    masks, hosts = P.part_masks(labels, cut)
    before = {n: m.copy() for n, m in masks.items()}
    P.glasses_frame(masks, hosts)
    lens = before["prop_glasses"]
    ys, xs = np.nonzero(lens)
    ring = P.FRAME_RING * (max(np.ptp(xs), np.ptp(ys)) + 1)
    near = cv2.distanceTransform((~lens).astype(np.uint8), cv2.DIST_L2, 5) <= ring
    took = masks["prop_glasses"] & ~lens
    j = R.joints_of(track, W, H, R.has_legs(cut["names"]))
    occluded = P.layers(masks, hosts, v["order"], j, alpha)["head"]["occluded"]
    still = [n for n in masks
             if n not in ("prop_glasses", "head") and not np.array_equal(masks[n], before[n])]
    return (check("a taken glasses prop takes its host's pixels within FRAME_RING of its width of it (its "
                  "rims and temples), which the head no longer has",
                  took.any() and np.array_equal(took, before["head"] & near)
                  and not (masks["head"] & took).any(), (int(took.sum()), round(ring, 2)))
            & check("…so they are made in the head (hidden under the glasses: the redraw paints them)",
                    not (took & ~occluded).any())
            & check("…and no other prop or part changes (the chain, the wrist, the earring)",
                    not still, still))


def with_lens(**lens) -> dict:
    """The job with these props' `lens` set in the cut."""
    c = copy.deepcopy(cut)
    for p in c["props"]:
        if p["name"] in lens:
            p["lens"] = lens[p["name"]]
    return P.make_parts(rgba, labels, c, track, v)


def g_lens() -> bool:
    # The owner's NellyRigtest frame 80 (2026-12-11): the glasses, cut from the frame, kept the eyes
    # seen through their tinted lenses, drawn over the head redrawn with its eyes open: two pairs.
    auto, off = make(), with_lens(prop_glasses="off")
    a = auto["images"]["prop_glasses"].astype(np.int32)
    o = off["images"]["prop_glasses"].astype(np.int32)
    rep = auto["report"]["prop_glasses"].get("lens") or {}
    changed = np.abs(a - o).max(axis=-1) > 0
    masks, hosts = P.part_masks(labels, cut)
    found = P.to_canvas(labels.shape, v["matrices"]["prop_glasses"], v["scale"], v["origin"],
                        (a.shape[1], a.shape[0]))(masks["prop_glasses"].astype(np.float32)) > 0.5
    ys, xs = np.nonzero(changed)

    def wobble(img) -> float:
        """How far the lens's pixels lie off a plane per channel: what it shows besides its tint."""
        X = np.c_[xs, ys, np.ones(len(xs))]
        rgb = img[ys, xs, :3].astype(np.float64)
        return float(np.abs(rgb - X @ np.linalg.lstsq(X, rgb, rcond=None)[0]).mean())

    P.glasses_frame(masks, hosts)
    skin = P.lens_skin(rgba, masks["prop_glasses"], masks["head"])
    op = rep.get("opacity", 0.0)
    tint = np.array(rep.get("tint", [0, 0, 0]), np.float64)
    need = max(1 - tint[c] / skin[c] for c in range(3)) if skin is not None else -1.0
    over = op * a[ys, xs, :3].mean(axis=0) + (1 - op) * skin if skin is not None and len(ys) else tint + 99
    half = with_lens(prop_glasses=0.5)["images"]["prop_glasses"]
    watch = with_lens(prop_wrist_r=0.6)
    wrep = watch["report"]["prop_wrist_r"].get("lens") or {}
    others = [n for n in auto["images"] if n != "prop_glasses"
              and not np.array_equal(auto["images"][n], off["images"][n])]
    return (check("glasses are seen through: their lens rebuilt, nothing outside what the cut found of "
                  "them changed (the rims, the bridge, the temples: the frame as drawn)",
                  bool(rep) and changed.any() and not (changed & ~found).any(),
                  (rep, int(changed.sum()), int((changed & ~found).sum())))
            & check("…the lens shows its tint alone (a plane per channel), the eyes behind it gone",
                    changed.any() and wobble(a) <= 1.0 and wobble(o) > 4.0,
                    (round(wobble(a), 2) if changed.any() else None,
                     round(wobble(o), 2) if changed.any() else None))
            & check("…at the least opacity that keeps the frame's tint over the skin round them, so the "
                    "eyes drawn behind show through",
                    skin is not None and abs(op - min(max(need, P.LENS_OPACITY[0]), P.LENS_OPACITY[1]))
                    <= 0.01 and np.abs(over - tint).max() <= 2.5
                    and (np.abs(a[ys, xs, 3] - np.rint(op * o[ys, xs, 3])) <= 1).all(),
                    (op, round(need, 3), np.round(over, 1).tolist(), tint.tolist()))
            & check("an opacity the author sets is the lens's (½)",
                    changed.any() and (np.abs(half[ys, xs, 3].astype(np.int32)
                                              - np.rint(0.5 * o[ys, xs, 3])) <= 1).all())
            & check("any prop may be seen through (the watch at 0.6), one with no lens set is not",
                    wrep.get("opacity") == 0.6 and not wrep.get("auto")
                    and "lens" not in auto["report"]["prop_wrist_r"]
                    and "lens" not in off["report"]["prop_glasses"], wrep)
            & check("…and no other part or prop changes", not others, others))


def in_hood() -> tuple[dict, dict, dict, np.ndarray]:
    """The fixture's own figure in a hood: a band round its head and glasses drawn as the torso."""
    j = R.joints_of(track, W, H, R.has_legs(cut["names"]))
    masks, hosts = P.part_masks(labels, cut)
    P.glasses_frame(masks, hosts)
    face = masks["head"] | masks["prop_glasses"]
    ring = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (61, 61))
    hood = cv2.dilate(face.astype(np.uint8), ring).astype(bool) & ~face & (masks["torso"] | (alpha < 128))
    hooded = alpha.copy()
    hooded[hood] = 255
    return j, {n: (m | hood if n == "torso" else m & ~hood) for n, m in masks.items()}, hosts, hooded


def g_hood() -> bool:
    # The owner's NellyRigtest frame 10: a hood round the face put its sunglasses in the torso's hull,
    # made there as a glasses-shaped patch every fill (CPU, Patch, GPU) painted back as sunglasses.
    j, masks, hosts, hooded = in_hood()
    lay = P.layers(masks, hosts, v["order"], j, hooded)
    vis = {n: m & (hooded > 127) for n, m in masks.items()}
    reach = P.shape_of("torso", vis, j, hooded > 127, hooded)["whole"]
    worn = lay["prop_glasses"]["vis"] | lay["prop_earring_l"]["vis"]
    bracelet = lay["prop_wrist_r"]["vis"] & reach
    return (check("a torso in a hood is never made behind what the head wears: behind a prop is its host",
                  bool((reach & worn).any()) and not (lay["torso"]["whole"] & worn).any(),
                  (int((reach & worn).sum()), int((lay["torso"]["whole"] & worn).sum())))
            & check("…the head is (whole under its glasses), and the torso still is behind a bracelet on "
                    "the arm folded over it",
                    bool((lay["prop_glasses"]["vis"] <= lay["head"]["whole"]).all()) and bool(bracelet.any())
                    and bool((bracelet <= lay["torso"]["occluded"]).all()),
                    (int(bracelet.sum()), int((bracelet & ~lay["torso"]["occluded"]).sum()))))


def g_chin() -> bool:
    # The same frame: a hand at the chin, in the hood's opening, had the torso made over the chin it
    # hides, which the GPU redraw read as the white it is shown round the part and painted white.
    # The hooded figure with a fist on its chin.
    j, masks, hosts, hooded = in_hood()
    chin = j["face"][P.FACE_FEATURES["chin"][0]]
    fist = np.zeros(hooded.shape, np.uint8)
    cv2.circle(fist, (int(round(chin[0])), int(round(chin[1]))), 24, 1, -1)
    fist = fist.astype(bool)
    hooded[fist] = 255
    masks = {n: (m | fist if n == "hand_r" else m & ~fist) for n, m in masks.items()}
    lay = P.layers(masks, hosts, v["order"], j, hooded)
    inside = hooded > 127
    vis = {n: m & inside for n, m in masks.items()}
    no_head = dict(vis, head=np.zeros(inside.shape, bool))
    reach = P.shape_of("torso", no_head, j, inside, hooded, hosts)["whole"]
    torso, head = lay["torso"], lay["head"]
    chin_hidden = head["occluded"] & fist
    made_there = torso["whole"] & ~torso["vis"] & head["whole"]
    gone = {n: m for n, m in vis.items() if n != "head"}
    return (check("a torso in a hood is never made over the chin a hand hides: the head counts whole",
                  bool((reach & chin_hidden).any()) and not made_there.any(),
                  (int((reach & chin_hidden).sum()), int(made_there.sum())))
            & check("…the head is made under the hand, and the torso still is behind it below the chin",
                    bool(chin_hidden.any()) and bool((torso["occluded"] & fist & ~head["whole"]).any()),
                    (int(chin_hidden.sum()), int((torso["occluded"] & fist & ~head["whole"]).sum())))
            & check("…and a head that shows nowhere leaves no hole in the torso where its face would be",
                    np.array_equal(reach, P.shape_of("torso", gone, j, inside, hooded, hosts)["whole"])))


def g_jaw() -> bool:
    # The owner's NellyRigtest head (2026-12-03): a hand on the cheek beside the mouth had the head made
    # as the hull of what shows of it, straight from the cheek past the knuckles to the chin — a wedge
    # of hand and hoodie made as the head where the kept cut has the jaw — and the hood's black between
    # the cheek and the hood kept as the head's own. The hooded figure with a fist on its jaw.
    j, masks, hosts, hooded = in_hood()
    chin = j["face"][152]
    fist = np.zeros(hooded.shape, np.uint8)
    cv2.circle(fist, (int(round(chin[0] + 44)), int(round(chin[1] - 22))), 26, 1, -1)
    fist = fist.astype(bool)
    hooded[fist] = 255
    masks = {n: (m | fist if n == "hand_r" else m & ~fist) for n, m in masks.items()}
    inside = hooded > 127
    vis = {n: m & inside for n, m in masks.items()}
    lay = P.layers(masks, hosts, v["order"], j, hooded)
    head = lay["head"]
    not_head = P.below_cheeks(j["face"], hooded.shape)
    hull = np.zeros(hooded.shape, np.uint8)
    pts = np.vstack([np.argwhere(vis["head"])[:, ::-1], j["face"]]).astype(np.float32)
    cv2.fillPoly(hull, [cv2.convexHull(pts).astype(np.int32)], 1)
    wedge = hull.astype(bool) & inside & fist & not_head
    behind = np.zeros(hooded.shape, bool)
    for n, m in vis.items():
        if rank[n] < rank["head"]:
            behind |= m
    covers = P.covered_by(head["occluded"], {o: lay[o]["vis"] for o in lay if o != "head"})
    # A touch-up: the face's edge next to the hood painted onto the torso (the owner's own, the same
    # day). The hull still reaches it; the head must not take it back, as its own or as made.
    hood_side = cv2.dilate(vis["torso"].astype(np.uint8), np.ones((9, 9), np.uint8)).astype(bool)
    strip = masks["head"] & hood_side & inside
    touched = {n: (m | strip if n == "torso" else m & ~strip) for n, m in masks.items()}
    original = {n: m for n, m in masks.items() if n not in hosts}
    off = P.not_own({n: m for n, m in touched.items() if n not in hosts}, original)
    head_t = P.layers(touched, hosts, v["order"], j, hooded, off)["head"]
    t_vis = {n: m & inside for n, m in touched.items()}
    reached = P.shape_of("head", t_vis, j, inside, hooded, hosts)["whole"] & strip
    return (check("a head is made under a hand on its jaw only within the face (its jaw), never as the "
                  "hull's wedge past it below the cheeks",
                  bool(wedge.any()) and not (head["whole"] & wedge).any()
                  and bool((head["occluded"] & fist).any()),
                  (int(wedge.sum()), int((head["whole"] & wedge).sum()), int((head["occluded"] & fist).sum())))
            & check("…and never over a part drawn behind it: where the hood shows, the head is not",
                    not head["overlap"].any() and not (head["whole"] & behind).any(),
                    (int(head["overlap"].sum()), int((head["whole"] & behind).sum())))
            & check("…nor over a strip a touch-up painted off the face onto the hood, though its hull "
                    "reaches it (made or kept)", bool(reached.any()) and not (head_t["whole"] & strip).any(),
                    (int(reached.sum()), int((head_t["whole"] & strip).sum())))
            & check("…its redraw is told what covers it, the most first, a part covering none not named",
                    covers[:1] == ["prop_glasses"] and "hand_r" in covers and "torso" not in covers
                    and all(int((head["occluded"] & lay[o]["vis"]).sum()) >= P.MIN_COVER_PX for o in covers),
                    covers))


def g_face_hidden() -> bool:
    j = R.joints_of(track, W, H, R.has_legs(cut["names"]))
    masks, hosts = P.part_masks(labels, cut)
    P.glasses_frame(masks, hosts)
    occluded = P.layers(masks, hosts, v["order"], j, alpha)["head"]["occluded"]
    want = []
    for name, idx in P.FACE_FEATURES.items():
        pts = [(int(round(x)), int(round(y))) for x, y in j["face"][list(idx)]]
        if any(0 <= x < W and 0 <= y < H and occluded[y, x] for x, y in pts):
            want.append(name)
    corner = np.zeros((H, W), bool)
    x, y = np.rint(j["face"][291]).astype(int)
    corner[y, x] = True
    got = make()["hides"]
    return (check("the head is reported with the face features its occluded pixels cover a point of "
                  "(the face mesh's), every other part with none", want and got == {"head": want},
                  (got, want))
            & check("…a point, not a share: a hand over a mouth's corner names the mouth",
                    P.face_hidden(corner, j) == ["mouth"], P.face_hidden(corner, j))
            & check("…and none from a frame with no face tracked",
                    P.face_hidden(occluded, dict(j, face_tracked=False)) == []))


SQUAT = FIX.parent / "rig_from_frame_squat"
SQ_NAMES = json.loads((SQUAT / "drawn.json").read_text(encoding="utf8"))["names"]
SQ_LABELS = np.array(Image.open(SQUAT / "drawn.png"))
SQ_ALPHA = np.array(Image.open(SQUAT / "frame.png").convert("RGBA"))[..., 3]
SQ_TRACK = json.loads((SQUAT / "track.json").read_text(encoding="utf8"))
SQ_CUT = {"names": SQ_NAMES, "props": []}
# Full body's draw order, back to front, as far as it matters here: each leg's thigh, shin, then foot.
SQ_ORDER = ["thigh_l", "shin_l", "foot_l", "pelvis", "torso", "upper_arm_l", "lower_arm_l", "hand_l",
            "thigh_r", "shin_r", "foot_r", "neck", "head", "upper_arm_r", "lower_arm_r", "hand_r"]


def g_not_own() -> bool:
    """The squatting fixture's right foot, drawn in front of its shin (the owner's NellyRigtest frame
    80, 2026-12-03: a trouser hem painted off the shoe was still on it)."""
    j = R.joints_of(SQ_TRACK, SQ_LABELS.shape[1], SQ_LABELS.shape[0], True)

    def foot(lab, original=None, elsewhere=()):
        masks, hosts = P.part_masks(lab, SQ_CUT)
        off = P.not_own(masks, None if original is None else P.cut_masks(original, SQ_CUT, {}),
                        frozenset(elsewhere))
        return masks, P.layers(masks, hosts, SQ_ORDER, j, SQ_ALPHA, off)["foot_r"]

    masks, plain = foot(SQ_LABELS)
    shin = masks["shin_r"]
    _, lent = foot(SQ_LABELS, elsewhere={"shin_r", "thigh_r"})
    near = cv2.dilate(shin.astype(np.uint8), np.ones((17, 17), np.uint8)).astype(bool)
    hem = masks["foot_r"] & near
    painted = SQ_LABELS.copy()
    painted[hem] = SQ_NAMES.index("shin_r")
    _, kept = foot(painted)
    _, fixed = foot(painted, original=SQ_LABELS)
    _, same = foot(SQ_LABELS, original=SQ_LABELS)
    reach = hem & kept["whole"]
    return (check("a foot drawn in front of its shin keeps the frame's own pixels of the shin it "
                  "reaches over (the overlap)", int((plain["overlap"] & shin).sum()) > 100,
                  int((plain["overlap"] & shin).sum()))
            & check("… but not of a shin taken from another frame, which the rig does not draw "
                    "there: those are made",
                    not (lent["overlap"] & shin).any()
                    and bool(((plain["overlap"] & shin) <= lent["occluded"]).all()))
            & check("a hem the author painted off the foot onto the shin behind it is made on the "
                    "foot, never kept as the foot's own",
                    int(reach.sum()) > 100 and int((kept["overlap"] & hem).sum()) == int(reach.sum())
                    and not (fixed["overlap"] & hem).any() and bool((reach <= fixed["occluded"]).all()),
                    (int(reach.sum()), int((fixed["overlap"] & hem).sum())))
            & check("with no touch-up, the cut's own map changes nothing",
                    np.array_equal(same["overlap"], plain["overlap"])
                    and np.array_equal(same["occluded"], plain["occluded"])))


def g_joins() -> bool:
    """The squatting fixture, its left knee drawn up inside the torso's outline: the owner's
    NellyRigtest torso (frame 80, a crouch, 2026-12-07) kept the knee in front of its belly as its own,
    the leg drawn behind it in the template's order."""
    j = R.joints_of(SQ_TRACK, SQ_LABELS.shape[1], SQ_LABELS.shape[0], True)
    masks, hosts = P.part_masks(SQ_LABELS, SQ_CUT)
    lay = P.layers(masks, hosts, SQ_ORDER, j, SQ_ALPHA)
    rank = {n: i for i, n in enumerate(SQ_ORDER)}
    torso = lay["torso"]
    knee = torso["whole"] & masks["thigh_l"]
    leaks = {}
    for n in SQ_ORDER:
        if n == "torso":
            continue
        for o in SQ_ORDER:
            if rank[o] < rank[n] and not P.joins(n, o, masks):
                k = int((lay[n]["whole"] & masks[o]).sum())
                if k:
                    leaks[f"{n} over {o}"] = k
    kept = {f"{n} over {o}": int((lay[n]["overlap"] & masks[o]).sum())
            for n, o in (("shin_l", "thigh_l"), ("foot_r", "shin_r"), ("hand_l", "lower_arm_l"))}
    no_pelvis = {n: m for n, m in masks.items() if n != "pelvis"}
    return (check("a torso keeps none of a leg drawn behind it inside its outline: it goes on there, made "
                  "(the knee removed), its outline the same",
                  int(knee.sum()) > 500 and not (torso["overlap"] & masks["thigh_l"]).any()
                  and bool((knee <= torso["occluded"]).all()),
                  (int(knee.sum()), int((torso["overlap"] & masks["thigh_l"]).sum())))
            & check("…but keeps the frame's own pixels of the pelvis it is joined to, at the waist",
                    bool((torso["overlap"] & masks["pelvis"]).any()))
            & check("any other part ends where a part drawn behind it that it is not joined to begins "
                    "(the neck over a hand at the chin)", not leaks, leaks)
            & check("a joint's round end keeps the frame's own pixels of the part it bends over "
                    "(the overlap)", all(k > 40 for k in kept.values()), kept)
            & check("the joints: a thigh hangs from the pelvis, or from the torso where no pelvis is cut; "
                    "a hand joins its forearm only; a template's own part joins every part",
                    P.joins("thigh_l", "pelvis", masks) and not P.joins("thigh_l", "torso", masks)
                    and P.joins("thigh_l", "torso", no_pelvis) and P.joins("hand_r", "lower_arm_r", masks)
                    and not P.joins("hand_r", "upper_arm_r", masks)
                    and not P.joins("hand_r", "lower_arm_l", masks) and P.joins("tail", "torso", masks)))


def g_pelvis() -> bool:
    """The squatting fixture's pelvis, the right forearm, hand and thigh drawn in front of it. Made as
    it showed, a pelvis hid nothing: the owner's NellyRigtest frame 80 (2026-12-11) made 0 px of it
    with the left forearm across it, so 🎨 had nothing of it to redraw and a lean opened the waist."""
    j = R.joints_of(SQ_TRACK, SQ_LABELS.shape[1], SQ_LABELS.shape[0], True)
    masks, hosts = P.part_masks(SQ_LABELS, SQ_CUT)
    lay = P.layers(masks, hosts, SQ_ORDER, j, SQ_ALPHA)
    pel = lay["pelvis"]
    rank = {n: i for i, n in enumerate(SQ_ORDER)}
    front = np.zeros_like(pel["vis"])
    behind = np.zeros_like(pel["vis"])
    for n, m in masks.items():
        if n != "pelvis":
            if rank[n] > rank["pelvis"]:
                front |= m
            else:
                behind |= m
    hidden = pel["whole"] & ~pel["vis"]
    waist = [j[f"shoulder_{s}"] + (j[f"hip_{s}"] - j[f"shoulder_{s}"]) * R.WAIST for s in "lr"]
    pts = np.vstack([np.argwhere(pel["vis"])[:, ::-1], *waist, j["hip_l"], j["hip_r"]]).astype(np.float32)
    hull = np.zeros(pel["vis"].shape, np.uint8)
    cv2.fillPoly(hull, [cv2.convexHull(pts).astype(np.int32)], 1)
    pieces = cv2.connectedComponents(pel["whole"].astype(np.uint8), connectivity=8)[0] - 1
    return (check("the pelvis goes on under what is drawn in front of it (the right forearm, hand and "
                  "thigh), made: 🎨 has it to redraw",
                  int(pel["occluded"].sum()) > 1000 and np.array_equal(hidden, pel["occluded"])
                  and bool((hidden <= front).all()), int(pel["occluded"].sum()))
            & check("…never over a part drawn behind it (the left leg): nothing of it kept as its own",
                    not pel["overlap"].any() and not (pel["whole"] & behind).any(),
                    (int(pel["overlap"].sum()), int((pel["whole"] & behind).sum())))
            & check("…within its hull through the waist and the hips, one piece with what shows of it",
                    bool((hidden <= hull.astype(bool)).all()) and pieces == 1, pieces))


def _png_bytes(a: np.ndarray) -> bytes:
    buf = io.BytesIO()
    Image.fromarray(a).save(buf, "PNG")
    return buf.getvalue()


def g_touched() -> bool:
    """Through the job (`build`): the author paints the left hand's cuff onto the forearm behind it;
    the cut's own map comes from `labels.cut.png`, or off `overlay.png` for a cut made before it."""
    fore = labels == cut["names"].index("lower_arm_l")
    near = cv2.dilate(fore.astype(np.uint8), np.ones((13, 13), np.uint8)).astype(bool)
    cuff = (labels == cut["names"].index("hand_l")) & near
    painted = labels.copy()
    painted[cuff] = cut["names"].index("lower_arm_l")
    base = {**job_files(), f"{ROOT}/labels.png": _png_bytes(painted)}
    over = R.overlay(R.composite_grey(rgba), labels, cut["names"], R.joints_of(track, W, H))

    def hand(objects):
        made, _ = P.build(v, project_prefix=PREFIX, get=objects.get)
        return made["report"]["hand_l"]

    unread = hand(base)
    read = hand({**base, f"{ROOT}/labels.cut.png": _png_bytes(labels)})
    off_overlay = hand({**base, f"{ROOT}/overlay.png": _png_bytes(np.array(over))})
    gained = read["occluded_px"] - unread["occluded_px"]
    return (check("a cuff painted off the hand onto the forearm behind it is made on the hand through "
                  "the job (`labels.cut.png`): what was its own overlap",
                  int(cuff.sum()) > 50 and gained > 20
                  and unread["overlap_px"] - read["overlap_px"] == gained,
                  (int(cuff.sum()), unread, read))
            & check("… and on a cut from before `labels.cut.png`, its map read back off the overlay",
                    abs(off_overlay["occluded_px"] - read["occluded_px"]) <= max(3, gained // 20),
                    (off_overlay["occluded_px"], read["occluded_px"])))


def g_overhang() -> bool:
    # The owner's NellyRigtest head (frame 80, 2026-12-04): its sunglasses stick out past the turned
    # face, the lens past the cheek and the arm past the hair, and the head was made whole under all of
    # them, where its GPU redraw painted the white it is shown on. The fixture's earring hangs off its
    # ear and its bracelet's edge sticks out past the forearm the same way; its glasses are given an arm
    # reaching past the face here.
    j = R.joints_of(track, W, H, R.has_legs(cut["names"]))
    masks, hosts = P.part_masks(labels, cut)
    P.glasses_frame(masks, hosts)
    inside = alpha > 127
    ys, xs = np.nonzero(masks["prop_glasses"])
    row = int(np.median(ys))
    face_edge = int(np.nonzero(alpha[row] > 127)[0].max())
    arm = np.zeros(alpha.shape, bool)
    arm[row - 2:row + 2, int(xs.max()) - 6:face_edge + 36] = True
    drawn = alpha.copy()
    drawn[arm] = 255
    masks = {n: (m | arm if n == "prop_glasses" else m & ~arm) for n, m in masks.items()}
    inside = drawn > 127
    lay = P.layers(masks, hosts, v["order"], j, drawn)
    vis = {n: m & inside for n, m in masks.items()}

    def past(prop: str, host: str) -> np.ndarray:
        return lay[prop]["vis"] & ~hull(P.shape_of(host, vis, j, inside, drawn, hosts)["whole"])

    out = {p: past(p, h) for p, h in (("prop_glasses", "head"), ("prop_earring_l", "head"),
                                       ("prop_wrist_r", "lower_arm_r"))}
    sizes = {p: (int(m.sum()), int((m & lay[hosts[p]]["whole"]).sum())) for p, m in out.items()}
    on_face = lay["prop_glasses"]["vis"] & ~out["prop_glasses"]
    return (check("a prop's host is never made where the prop reaches past it: glasses past the cheek, "
                  "an earring off the ear, a bracelet's edge past the forearm",
                  all(n > 0 and inside_host == 0 for n, inside_host in sizes.values()), sizes)
            & check("…and is still whole under the rest of them",
                    bool(on_face.any()) and bool((on_face <= lay["head"]["whole"]).all())
                    and bool((lay["head"]["occluded"] & on_face).any())))


def g_specks() -> bool:
    # The same head: a hull reaches what is drawn in front of the part past a gap, and four bits of hand
    # and lens, 6–22 px, were made as the head off its edge — specks its redraw painted. Here: a
    # fingertip in a hole the hood shows through, inside the head's outline.
    j = R.joints_of(track, W, H, R.has_legs(cut["names"]))
    masks, hosts = P.part_masks(labels, cut)
    P.glasses_frame(masks, hosts)
    head = masks["head"] & (alpha > 127)
    depth = cv2.distanceTransform(head.astype(np.uint8), cv2.DIST_L2, 5)
    cy, cx = (int(c) for c in np.argwhere((depth >= 12) & (depth <= 13))[0])
    disc = np.zeros(alpha.shape, np.uint8)
    cv2.circle(disc, (cx, cy), 9, 1, -1)
    tip = np.zeros(alpha.shape, np.uint8)
    cv2.circle(tip, (cx, cy), 3, 1, -1)
    disc, tip = disc.astype(bool), tip.astype(bool)
    masks = {n: (m | (disc & ~tip) if n == "torso" else m | tip if n == "hand_r" else m & ~disc)
             for n, m in masks.items()}
    lay = P.layers(masks, hosts, v["order"], j, alpha)["head"]
    # And the cut's own specks of the head in the hood (nine of 1–6 px on frame 80): a 3×2 one in
    # the torso, away from the head.
    torso = (labels == cut["names"].index("torso")) & (alpha > 127)
    sy, sx = (int(c) for c in np.argwhere(cv2.distanceTransform(torso.astype(np.uint8), cv2.DIST_L2, 5) >= 8)[0])
    specked = labels.copy()
    specked[sy:sy + 2, sx:sx + 3] = cut["names"].index("head")
    rep, rep_s = make()["report"], P.make_parts(rgba, specked, cut, track, v)["report"]
    moved = (rep_s["head"]["visible_px"], rep_s["torso"]["visible_px"] - rep["torso"]["visible_px"])
    return (check("a head is made whole as one piece with what shows of it: never under a fingertip "
                  "drawn in front of it past a gap", bool(tip.any()) and not (lay["whole"] & tip).any()
                  and bool(lay["occluded"].any()), (int(tip.sum()), int((lay["whole"] & tip).sum())))
            & check("…and a speck of it the cut left in the hood is the hood's", moved == (
                rep["head"]["visible_px"], 0), moved))


def g_pack() -> bool:
    # The owner's NellyRigtest frame 80 (2026-12-04): its 18 canvases, read off their redraws, cover
    # half a 2048 page, and placed largest-area first took 2026×2114: "The parts do not fit one
    # 2048-px page".
    sizes = {"thigh_l": (252, 590), "shin_l": (280, 730), "foot_l": (342, 232), "thigh_r": (174, 612),
             "shin_r": (232, 810), "foot_r": (442, 274), "pelvis": (216, 216), "torso": (560, 556),
             "neck": (174, 266), "head": (214, 412), "upper_arm_l": (180, 608), "lower_arm_l": (598, 618),
             "hand_l": (234, 214), "upper_arm_r": (200, 600), "lower_arm_r": (160, 528), "hand_r": (218, 208),
             "prop_glasses": (168, 52), "prop_wrist_l": (46, 30)}

    def images(scale: float) -> dict:
        return {n: np.zeros((int(h * scale), int(w * scale), 4), np.uint8) for n, (w, h) in sizes.items()}

    def placed(p: dict, imgs: dict) -> bool:
        rs = {r["name"]: r for r in p["regions"]}
        boxes = [(r["x"], r["y"], r["x"] + r["w"], r["y"] + r["h"]) for r in rs.values()]
        apart = all(a[2] <= b[0] or b[2] <= a[0] or a[3] <= b[1] or b[3] <= a[1]
                    for i, a in enumerate(boxes) for b in boxes[i + 1:])
        return (set(rs) == set(imgs) and apart and all(b[2] <= p["width"] and b[3] <= p["height"] for b in boxes)
                and all((rs[n]["w"], rs[n]["h"]) == (im.shape[1], im.shape[0]) for n, im in imgs.items()))

    owner = P.pack_sheet(images(1.0))
    bigger = P.pack_sheet(images(1.6))
    try:
        P.pack_sheet(images(3.2), 1.6)
        said = ""
    except ValueError as e:
        said = str(e)
    return (check("the owner's frame 80 packs on one 2048 page, every part apart and whole",
                  max(owner["width"], owner["height"]) <= P.PAGE_MAX and placed(owner, images(1.0)),
                  (owner["width"], owner["height"]))
            & check("…a rig drawn larger grows its page up to 4096 a side, the most a phone draws",
                    P.PAGE_MAX < max(bigger["width"], bigger["height"]) <= P.PAGE_LIMIT
                    and placed(bigger, images(1.6)), (bigger["width"], bigger["height"]))
            & check("…and past that the error names the largest parts and what sizes them",
                    "torso" in said and "lower_arm_l" in said and "shoulder" in said, said))


def g_rim() -> bool:
    # A canvas pixel the warp blurs out of a part's own soft outline (its own share under half) is not
    # hidden, though not the frame's own either. Taken as made, 🎨 redrew every part's outline against
    # the white it is shown on (495 px round the owner's NellyRigtest head), and every part that hides
    # nothing was redrawn too: the fixture's hand_l, 716 px of nothing but its outline.
    made = make()
    rep = made["report"]
    ok, sizes = True, {}
    for n, img in made["images"].items():
        a, rim = img[..., 3], made["rim"][n]
        mp = (a > 0) & ~made["known"][n]
        covered = (made["seen"][n][..., :3] != img[..., :3]).any(axis=2)
        ok &= bool((rim <= mp).all()) and bool((a[rim] <= 127).all()) and not (rim & covered).any()
        sizes[n] = (int(rim.sum()), int((mp & ~rim).sum()))
    hide_none = [n for n in made["images"] if rep[n]["occluded_px"] == 0]
    hide_some = [n for n in made["images"] if rep[n]["occluded_px"] > 0]
    return (check("a part's rim is soft made pixels nothing covers", ok and sizes["head"][0] > 0,
                  sizes)
            & check("…so a part that hides nothing makes nothing to redraw, and one that hides something "
                    "keeps what it hides",
                    "hand_l" in hide_none and all(sizes[n][1] == 0 for n in hide_none)
                    and all(sizes[n][1] > 0 for n in hide_some), {n: sizes[n] for n in hide_none}))


GUARDS = {"partition": g_partition, "hidden": g_hidden, "fill": g_fill, "rest": g_rest,
          "silhouette": g_silhouette, "redraw": g_redraw, "seen": g_seen, "untaken": g_untaken, "merged": g_merged, "cut_off": g_cut_off, "sheet": g_sheet,
          "refused": g_refused, "sources": g_sources, "faceless": g_faceless, "glasses": g_glasses,
          "lens": g_lens,
          "hood": g_hood, "chin": g_chin, "jaw": g_jaw, "face_hidden": g_face_hidden,
          "not_own": g_not_own, "joins": g_joins, "pelvis": g_pelvis, "touched": g_touched, "overhang": g_overhang,
          "specks": g_specks, "rim": g_rim, "pack": g_pack}
for g in GUARDS.values():
    g()

if WRITE:
    print("\n(--write: the sheet was remade; run again without it to check)")
    sys.exit(1 if FAILED else 0)

# --- mutants: each must turn its guard red -------------------------------------------------------


def patched(obj, name, value):
    real = getattr(obj, name)
    setattr(obj, name, value)
    return lambda: setattr(obj, name, real)


def patches(*undo):
    return lambda: [u() for u in reversed(undo)]


real_joins = P.joins
real_hull_whole = P._hull_whole


def joins_no_hips(a, b, parts):
    """`joins` as if a pelvis were always cut: a torso never takes the hips."""
    return real_joins(a, b, set(parts) | {"pelvis"})


def joins_known_only(a, b, parts):
    """`joins` as if a template's own part joined none."""
    return a in P.JOINTS and b in P.JOINTS and real_joins(a, b, parts)


real_layers, real_part_masks, real_canvas_map = P.layers, P.part_masks, P.canvas_map
real_part_canvas = P.part_canvas
real_outline = P.outline_mask


def every_hidden_made(masks, hosts, order, j, a, off=None):
    out = real_layers(masks, hosts, order, j, a, off)
    for layer in out.values():
        layer["occluded"] = layer["occluded"] | layer["overlap"]
        layer["overlap"] = np.zeros_like(layer["overlap"])
    return out


def untaken_dropped(lab, c):
    masks, hosts = real_part_masks(lab, c)
    for p in c.get("props") or []:
        if not p.get("take", True):
            masks[p["host"]] = lab == c["names"].index(p["host"])
    return masks, hosts


def hands_dropped(lab, c):
    masks, hosts = real_part_masks(lab, c)
    return {n: np.zeros_like(m) if n.startswith("hand_") else m for n, m in masks.items()}, hosts


def unturned(m, k, origin, size):
    s = float(np.hypot(m[0], m[2]))
    return real_canvas_map([s, 0.0, 0.0, s, m[4], m[5]], k, origin, size)


def unmarked_fill(*a, **kw):
    made = real_make_parts(*a, **kw)
    for r in made["report"].values():
        if "filled" in r:
            r["filled"] = None
    return made


real_see_through = P.see_through


def eyes_kept(img, lens, *a):
    out, rep = real_see_through(img, lens, *a)
    redone = np.abs(out.astype(np.int32) - img).max(axis=-1) > 0
    out[redone, :3] = img[redone, :3]
    return out, rep


real_make_parts = P.make_parts
real_not_own = P.not_own
real_cut_files = P._cut_files
real_validate = P.validate
MUTANTS = [
    ("partition", "the soft edge left out", lambda: patched(P, "with_edges", lambda lab, a: lab)),
    ("hidden", "every hidden pixel made, the overlap too", lambda: patched(P, "layers", every_hidden_made)),
    ("fill", "the hidden pixels left unfilled", lambda: patched(P, "FILL", {"cpu": lambda rgb, known, *a: rgb})),
    ("fill", "the fill not marked", lambda: patched(P, "make_parts", unmarked_fill)),
    ("silhouette", "a limb made whole as a capsule", lambda: patched(P, "MIN_PROFILE_PX", 10 ** 9)),
    ("silhouette", "the outline let out past the drawn edge",
     lambda: patched(P, "outline_mask", lambda shape, pr, ends: cv2.dilate(
         real_outline(shape, pr, ends).astype(np.uint8), np.ones((9, 9), np.uint8)).astype(bool))),
    ("silhouette", "the drawn edge not carried", lambda: patched(P, "RIM", -1)),
    ("rest", "a canvas not turned to its bone", lambda: patched(P, "canvas_map", unturned)),
    ("redraw", "the frame read two pixels off",
     lambda: patched(P, "canvas_map", lambda m, k, o, s: real_canvas_map(m, k, [o[0] + 2, o[1]], s))),
    ("seen", "a part's `seen` its CPU fill",
     lambda: patched(P, "part_canvas", lambda *a: (lambda r: (*r[:3], r[0], r[4]))(real_part_canvas(*a)))),
    ("untaken", "a prop left ✗ dropped from its host", lambda: patched(P, "part_masks", untaken_dropped)),
    ("overhang", "the host made under all of its props (main)",
     lambda: patched(P, "hull_of", lambda m: np.ones(m.shape, bool))),
    ("specks", "the head made under what is in front of it however detached (main)",
     lambda: patched(P, "joined", lambda vv, extra: vv | extra)),
    ("pack", "the parts placed largest-area first only (main)",
     lambda: patched(P, "PACK_ORDERS", {"area": P.PACK_ORDERS["area"]})),
    ("pack", "never a page past 2048 (main)", lambda: patched(P, "PAGE_LIMIT", P.PAGE_MAX)),
    ("pack", "the error names no part", lambda: patched(P, "NAMED_PARTS", 0)),
    ("specks", "the cut's specks of the head kept as the head's (main)",
     lambda: patched(P, "despeckled", lambda lab, c: lab)),
    ("rim", "no rim: the soft outline redrawn as made (main)",
     lambda: patched(P, "part_canvas", lambda *a: (lambda r: (*r[:4], np.zeros_like(r[4])))(
         real_part_canvas(*a)))),
    ("rim", "every made pixel taken as rim",
     lambda: patched(P, "part_canvas", lambda *a: (lambda r: (*r[:4], (r[0][..., 3] > 0) & ~r[2]))(
         real_part_canvas(*a)))),
    ("cut_off", "nothing ever cut off", lambda: patched(P, "cut_off", lambda *a: 0.0)),
    ("merged", "a hand's pixels dropped, not drawn into its forearm",
     lambda: patched(P, "part_masks", hands_dropped)),
    ("sheet", "another sheet of the name overwritten", lambda: _no_veto()),
    ("sheet", "🔄 Update rig's replace ignored",
     lambda: patched(P, "validate", lambda p: {**real_validate(p), "replace": False})),
    ("sheet", "a sheet written since replaced all the same",
     lambda: patched(P, "validate", lambda p: {**real_validate(p), "replace_etag": '"e"'})),
    ("refused", "the GPU fill taken", lambda: patched(P, "FILLS", ("cpu", "gpu"))),
    ("sources", "a part taken from another frame read off the cut's own",
     lambda: patched(P, "_cut_files", lambda root, get: real_cut_files(
         f"{PREFIX}/rig-from-frame/{cut['job']}", get))),
    ("sources", "a part taken from another frame made by the cut's own too",
     lambda: patched(P, "make_parts", lambda *a, elsewhere=frozenset(), **kw: real_make_parts(*a, **kw))),
    ("not_own", "another frame's part kept as the frame's own by a part in front of it",
     lambda: patched(P, "not_own", lambda masks, original, elsewhere=frozenset(): real_not_own(
         masks, original))),
    ("not_own", "what a touch-up took off a part kept as its own",
     lambda: patched(P, "not_own", lambda masks, original, elsewhere=frozenset(): real_not_own(
         masks, None, elsewhere))),
    ("not_own", "the pixels no part may keep ignored",
     lambda: patched(P, "layers", lambda m, h, o, j, a, off=None: real_layers(m, h, o, j, a))),
    ("touched", "the cut's own map read as the touched one",
     lambda: patched(P, "original_labels", lambda root, get, c, lab, a: lab)),
    ("touched", "labels.cut.png not read", lambda: patched(P, "_label_map", lambda blob: None)),
    ("touched", "a cut from before labels.cut.png: its overlay not read back",
     lambda: patched(P, "from_overlay", lambda *a: None)),
    ("faceless", "every frame made to have its face tracked",
     lambda: patched(R, "joints_of", face_required)),
    ("faceless", "the head made from a frame with no face",
     lambda: patched(R, "need_face", lambda j, f: None)),
    ("glasses", "the glasses' rims left in the head (main's cut)",
     lambda: patched(P, "glasses_frame", lambda masks, hosts: None)),
    ("glasses", "every prop given a frame, the chain too",
     lambda: patched(P, "glasses_frame", every_prop_framed)),
    ("glasses", "the frame taken from whatever lies round the glasses, not only their host",
     lambda: patched(P, "glasses_frame", frame_from_anything)),
    ("lens", "glasses drawn as cut (the owner's: the frame's eyes in the lenses over the redrawn ones)",
     lambda: patched(P, "lens_of", lambda prop: None)),
    ("lens", "the lens reaching over the frame round it (the rims and the bridge tinted)",
     lambda: patched(P, "see_through", lambda img, lens, *a: real_see_through(
         img, cv2.dilate(lens.astype(np.uint8), np.ones((9, 9), np.uint8)).astype(bool), *a))),
    ("lens", "the lens's own pixels kept at its opacity (the eyes still seen in it)",
     lambda: patched(P, "see_through", eyes_kept)),
    ("lens", "the found opacity at its floor (the lens washed out, lighter than the frame drew it)",
     lambda: patched(P, "LENS_OPACITY", (P.LENS_OPACITY[0], P.LENS_OPACITY[0]))),
    ("hood", "the torso made behind what the head wears (main's hull)",
     lambda: patched(P, "shape_of", lambda part, vis, j, inside, a, hosts=None: real_shape_of(
         part, vis, j, inside, a))),
    ("hood", "the torso kept off what every prop covers, a bracelet on the arm over it too",
     lambda: patched(P, "shape_of", lambda part, vis, j, inside, a, hosts=None: real_shape_of(
         part, vis, j, inside, a, {p: "head" for p in hosts or {}}))),
    ("chin", "the torso made over the chin a hand hides (#2046's hull: the head as it shows)",
     lambda: patched(P, "_hull_whole", head_as_it_shows)),
    ("chin", "the torso never made under a hand", lambda: patched(P, "_hull_whole", torso_off_hands)),
    ("chin", "a head that shows nowhere still keeps the torso off its face",
     lambda: patched(P, "_hull_whole", face_hole_always)),
    ("face_hidden", "a feature named only once a quarter of its points is hidden",
     lambda: patched(P, "face_hidden", hidden_by_share)),
    ("face_hidden", "the head reported with nothing hidden",
     lambda: patched(P, "face_hidden", lambda occluded, j: [])),
    ("jaw", "the head made as the hull of what shows of it past its jaw (main's hull)",
     lambda: patched(P, "below_cheeks", lambda face, shape: np.zeros(shape, bool))),
    ("jaw", "the head kept over a part drawn behind it", lambda: patches(
        patched(P, "NO_OVERLAP", ()), patched(P, "joins", lambda a, b, parts: True))),
    ("joins", "every part joined: a part keeps any part drawn behind it (main's overlap)",
     lambda: patched(P, "joins", lambda a, b, parts: True)),
    ("joins", "the torso ends where a leg begins, as the other parts do",
     lambda: patched(P, "GOES_ON", ())),
    ("joins", "no part joined: a joint's round end cut off", lambda: patched(P, "joins", lambda a, b, parts: False)),
    ("joins", "a torso with no pelvis cut never takes the hips", lambda: patched(P, "joins", joins_no_hips)),
    ("joins", "a template's own part joins none", lambda: patched(P, "joins", joins_known_only)),
    ("pelvis", "the pelvis made as it shows (main: it hid nothing)",
     lambda: patched(P, "_hull_whole", lambda part, vis, *a: vis[part] if part == "pelvis"
                     else real_hull_whole(part, vis, *a))),
    ("pelvis", "the pelvis kept over the thigh behind it, as a joint's round end is",
     lambda: patched(P, "UNDER_FRONT", ())),
    ("jaw", "the head made again over what a touch-up took off it (made, not kept)",
     lambda: patched(P, "layers", head_over_touchups)),
    ("jaw", "the redraw told nothing of what covers the part",
     lambda: patched(P, "covered_by", lambda occluded, vis: [])),
    ("jaw", "every part named, however little of the part it covers", lambda: patched(P, "MIN_COVER_PX", 0)),
    ("jaw", "what covers the part named the least first",
     lambda: patched(P, "covered_by", lambda occluded, vis: real_covered_by(occluded, vis)[::-1])),
]
real_covered_by = P.covered_by
real_layers = P.layers


def head_over_touchups(masks, hosts, order, j, a, off=None):
    """`layers` as if the head kept its whole over what a touch-up took off it, made there."""
    out = real_layers(masks, hosts, order, j, a, off)
    if off and "head" in off and "head" in out:
        h = out["head"]
        inside = a > 127
        vis = {n: m & inside for n, m in masks.items()}
        back = P.shape_of("head", vis, j, inside, a, hosts)["whole"] & off["head"] & ~h["vis"]
        h["whole"] = h["whole"] | back
        h["occluded"] = h["occluded"] | back
    return out
real_glasses_frame = P.glasses_frame
real_face_hidden = P.face_hidden
real_shape_of = P.shape_of
real_hull_whole = P._hull_whole


def head_as_it_shows(part, vis, j, inside, a, hosts):
    if part != "torso":
        return real_hull_whole(part, vis, j, inside, a, hosts)
    undo = patched(P, "_hull_whole",
                   lambda p, vs, *rest: vs[p] if p == "head" else real_hull_whole(p, vs, *rest))
    try:
        return real_hull_whole(part, vis, j, inside, a, hosts)
    finally:
        undo()


def torso_off_hands(part, vis, j, inside, a, hosts):
    out = real_hull_whole(part, vis, j, inside, a, hosts)
    if part == "torso":
        for n in ("hand_l", "hand_r"):
            out &= ~vis.get(n, np.zeros_like(out))
    return out


def face_hole_always(part, vis, j, inside, a, hosts):
    out = real_hull_whole(part, vis, j, inside, a, hosts)
    if part == "torso" and "head" in vis:
        out &= ~real_hull_whole("head", vis, j, inside, a, hosts) | vis[part]
    return out


def every_prop_framed(masks, hosts):
    real_glasses_frame(masks, hosts)
    for prop, host in hosts.items():
        if not prop.startswith("prop_glasses"):
            near = cv2.dilate(masks[prop].astype(np.uint8), np.ones((5, 5), np.uint8)).astype(bool)
            masks[prop] |= masks[host] & near
            masks[host] &= ~near


def frame_from_anything(masks, hosts):
    lens = masks["prop_glasses"].copy()
    real_glasses_frame(masks, hosts)
    near = cv2.dilate(lens.astype(np.uint8), np.ones((7, 7), np.uint8)).astype(bool)
    for n in masks:
        if n != "prop_glasses":
            masks["prop_glasses"] |= masks[n] & near
            masks[n] &= ~near


def hidden_by_share(occluded, j):
    h, w = occluded.shape
    out = []
    for name, idx in P.FACE_FEATURES.items():
        pts = np.rint(j["face"][list(idx)]).astype(int)
        ok = (pts[:, 0] >= 0) & (pts[:, 0] < w) & (pts[:, 1] >= 0) & (pts[:, 1] < h)
        if occluded[pts[ok, 1], pts[ok, 0]].mean() >= 0.25:
            out.append(name)
    return out if j["face_tracked"] else []
real_joints = R.joints_of


def face_required(frame, w, h, legs=False):
    j = real_joints(frame, w, h, legs)
    if not j["face_tracked"]:
        raise ValueError("The frame has no face tracked: pick another frame.")
    return j


def _no_veto():
    import video_to_clip

    real = video_to_clip.write_page

    def write(*a, may_replace=None, **kw):
        return real(*a, may_replace=None, **kw)

    return patched(video_to_clip, "write_page", write)


print("\nmutants of the job: each must turn its guard red")
for guard, what, plant in MUTANTS:
    undo = plant()
    QUIET[0] = True
    try:
        red = not GUARDS[guard]()
    except Exception:  # noqa: BLE001 — a mutant that breaks the job is caught too
        red = True
    finally:
        QUIET[0] = False
        undo()
    check(f"mutant caught by {guard}: {what}", red)

if FAILED:
    print(f"\n{len(FAILED)} failed")
    sys.exit(1)
print("\nall passed")
