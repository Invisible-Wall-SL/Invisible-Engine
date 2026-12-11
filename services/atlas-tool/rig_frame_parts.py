"""Frame to rig, the parts and their sheet (phase F2b): a cut made whole, filled and packed.

docs/design/frame-to-rig.md §4.4 and §4.5. The cut (`rig_from_frame.py`, F1) left every visible
pixel of the frame in one part or prop of its label map; the launcher has fitted the template to the
cut's joints and says where each part's image sits when the rig is posed as the frame (the
attachment's matrix, rig units, y up). Per part this makes:

1. **Whole, occluded, overlap** (§4.4). The whole part is its visible pixels plus the shape it
   continues in behind what covers it, inside the character, with the pixels of the props worn on
   it within its hull (`hull_of`: not where they reach past it). A limb or the neck goes on hidden
   as its own outline does (`profile`: its drawn edges
   carried on from where they show, mirrored, or its twin limb's width), with round ends (the
   overlap a joint bends over); the torso as its hull through the shoulders and hips held to the
   mirror of the side that shows; a hand with its wrist's round end; the head as its hull with the
   face, held to the face below its cheeks and never over a part drawn behind it (`NO_OVERLAP`),
   one piece with what shows of it (`joined`), the cut's specks of it given to the part they lie in
   (`despeckled`). Nothing is made outside that outline. Of what is hidden, the
   pixels under a part drawn IN FRONT are *occluded*: revealed when that part moves, so they are
   made. The ones over a part drawn behind that it is joined to (`joins`: a joint they share) are the
   *overlap*: the part is drawn on top there, so the frame's own pixels are right. Over a part drawn
   behind that it is not joined to, the torso goes on, made (`GOES_ON`: a limb inside the body's
   outline is in front of it, the knee of a crouch), and any other part ends. The soft edge of the
   outline (alpha 1–127, in no part) joins the
   part beside it. Taken glasses take their frame from the head first (`glasses_frame`: the rims
   round the lenses, which the cut leaves in the head), and the head reports which of the face's
   features it hides (`face_hidden`), for its GPU redraw to name. A prop seen through (`lens_of`:
   glasses, unless the author says otherwise) has its lens rebuilt as its tint at an opacity
   (`see_through`), so the part behind it shows through and what the frame drew behind it does not.
2. **A canvas centred on its bone, turned to rest** (§4.5): image-up is the bone's up at setup and
   1 px is 1 rig unit, warped from the frame through the inverse of the attachment's matrix — so the
   rig posed as the frame draws the frame again. Untrimmed: the template places every image centred
   on its bone, and the canvas already ends where the part does on its far side.
3. **The CPU fill**: along a limb's or the neck's made outline its drawn edge goes on (the colour at
   the same place across it, carried along it: `extrude`); inside, and on the torso, head and
   hands, the occluded pixels are painted from the part's own by OpenCV's Telea — right for a
   seam's few pixels, a smear across an interior. A made outline is anti-aliased; the part's own
   pixels are never touched. Marked `cpu` in the report. A part the author took the GPU redraw for
   (`gpu`: phase F3, `rig_frame_fill.py`) gets that redraw instead, while the canvas it was redrawn
   on is still the one this request makes (else it keeps the CPU fill and says the redraw is stale).
4. **One sheet named by part**, the props among them, packed on the smallest page that holds them
   (`pack_sheet`: 2048 px a side, else up to 4096) and written to the project as any sheet is
   (page, TexturePacker JSON and manifest: `video_to_clip.write_page`), so ＋ New rig attaches each
   image to the template part of its name.

A part the author took from another frame (per-part frames) is made the same way from that
frame's kept cut, placed there by its own matrix, scale and origin (`from_other_cut`), and
reported with the frame it came from. A part the rig's template draws no image for (a module left
out: docs/design/rig-modules.md §5) is drawn into the part the request's `merge` names (a hand into
its forearm), the props it hosts with it. The report goes to `parts.json` in the job's folder and
back to the launcher.

A cut whose frame had its background taken off (`cut.json`'s `matte`) is read with the alpha the
author's brush left in its label map (`rig_frame_matte.brushed`): a pixel painted onto a part is the
character's, one painted to the background is not — every frame a part is taken from alike.
"""
from __future__ import annotations

import io
import json
import math
import re
import time

import cv2
import numpy as np
from PIL import Image

import pack as packer
import rig_frame_matte as M
import rig_from_frame as R

FILLS = ("cpu",)
FILL_ID = re.compile(r"^fill-[a-z0-9]{6,40}$")
# A hidden pixel this near the part's own is a seam, which the CPU fill paints well.
BAND = 8
TELEA_RADIUS = 6
# The fill reads the part this many canvas pixels in from its edge, when that leaves enough of it.
FILL_INSET = 3
MIN_FILL_SOURCE = 200
SHEET = re.compile(r"^[A-Za-z0-9_-]{1,80}$")
MAX_CANVAS = 2048
# The sheet's page: at most PAGE_MAX a side, else at most PAGE_LIMIT, every iPhone GPU's largest
# texture (the launcher's KTX2 cap, `ktx2Dimensions.DEFAULT_MAX_DIMENSION`). A canvas is centred on
# its bone, so a limb's is twice its length; placed largest-area first they took 2026×2114 px on the
# owner's NellyRigtest frame 80 while covering half a 2048 page, and tallest first 2038×1242.
PAGE_MAX = 2048
PAGE_LIMIT = 4096
PACK_ORDERS = {
    "area": lambda it: it["w"] * it["h"],
    "height": lambda it: (it["h"], it["w"]),
    "side": lambda it: (max(it["w"], it["h"]), min(it["w"], it["h"])),
    "width": lambda it: (it["w"], it["h"]),
    "perimeter": lambda it: it["w"] + it["h"],
}
# The largest parts a sheet too large for PAGE_LIMIT names.
NAMED_PARTS = 4
PADDING = 2
# Below this many rig units per frame pixel the frame is averaged down before the warp, so a large
# frame is not sampled sparsely.
AREA_BELOW = 0.75
LIMBS = {
    "upper_arm_l": ("shoulder_l", "elbow_l"),
    "lower_arm_l": ("elbow_l", "wrist_l"),
    "upper_arm_r": ("shoulder_r", "elbow_r"),
    "lower_arm_r": ("elbow_r", "wrist_r"),
    # A full body's legs (the cut reads them only for a template that has them); a foot runs from
    # its ankle to its toes.
    **{f"{k}_{s}": (f"{a}_{s}", f"{b}_{s}") for s in "lr"
       for k, a, b in (("thigh", "hip", "knee"), ("shin", "knee", "ankle"), ("foot", "ankle", "toe"))},
}
# A part whose joints lie this much outside the frame is reported cut off by its edge.
CROPPED = 0.5
# The outline (frame-to-rig §4.4): a part drawn along an axis is measured every BIN px along it; a
# made edge stays within OUTLINE_MAX of its half width from the axis; a part showing fewer than
# MIN_PROFILE_PX is drawn by its capsule. Its fill is read straightened, U_STEPS across.
BIN = 3
OUTLINE_MAX = 1.6
MIN_PROFILE_PX = 60
U_STEPS = 24
RIM = 4
# A taken glasses prop takes its frame: rims and temples are lines a pixel or three wide just outside
# what the segmenter and SAM find of the lenses, left in the head (the owner's NellyRigtest frame 10:
# silver round each lens, the bar over them), where the GPU redraw drew them back as frames. Its
# host's pixels within FRAME_RING of the glasses' width (their box's long side) of it are the prop's:
# 5.5 px there (158 px wide). At 3.2 px the rims went but a dark band of their outline stayed round
# the hole, and two seeds of three drew whole glasses back into it; at 5.5 px four seeds of five drew
# none, the fifth a faint clear temple arm, and the brows lost their lower edge only (the head is told
# to paint them). Sized by the glasses, not the face: a frame with no face tracked cuts them the same.
FRAME_RING = 0.035
# A prop seen through (glasses' lenses, a visor: `lens_of`) shows the part behind it as the frame
# drew it, the eyes in tinted lenses (the owner's NellyRigtest frame 80, 2026-12-11): over the head
# redrawn with its eyes open, two pairs of eyes. Its lens is what the cut found of it (the
# segmenter's and SAM's mask, before the glasses take their frame) less anything thinner than
# LENS_OPEN of the prop's short side (the bridge, a temple arm) and LENS_RIM px in from its edge (the
# rim's inner edge, kept as drawn); at least LENS_MIN_PX of it, else the prop is left as cut.
LENS_OPEN = 0.08
LENS_RIM = 1
LENS_MIN_PX = 40
# The lens's tint: a plane per channel fitted over it LENS_PASSES times, each dropping what lies more
# than LENS_TRIM robust deviations off it (the eyes, a brow seen through), so a lens's own shading
# (darker at its top) stays and nothing behind it does.
LENS_PASSES = 4
LENS_TRIM = 2.5
# What the lens is seen over: the host's own pixels within LENS_SKIN of the prop's width round it (at
# least LENS_SKIN_PX of them), their median colour. The lens is drawn so that over that skin it shows
# the frame's colour, and its opacity, unless the author sets one, is the least that does
# (a lens darker than the skin behind it in some channel needs that much of it), within LENS_OPACITY.
LENS_SKIN = 0.1
LENS_SKIN_PX = 20
LENS_OPACITY = (0.3, 0.95)
# A prop's `lens` in the cut: "auto", an opacity (LENS_SET's range), or "off"; one with none is seen
# through when it is glasses.
LENS_SET = (0.05, 1.0)
# The face's features as the face mesh places them: one whose points a head's occluded pixels cover
# any of is named to its redraw (`face_hidden`). Any, not a share: a hand over a mouth covers its
# corner, 2 of the mouth's 12 points on the owner's frame, and the lips go on under it.
FACE_FEATURES = {
    "eyes": (33, 133, 159, 145, 263, 362, 386, 374),
    "brows": (70, 63, 105, 66, 107, 300, 293, 334, 296, 336),
    "nose": (1, 4, 5, 98, 327),
    "mouth": (61, 291, 0, 17, 13, 14, 37, 267, 84, 314, 78, 308),
    "chin": (152, 148, 377, 175, 199),
}
# The head made whole is the hull of what shows of it and the face mesh, but never outside the mesh
# below its cheeks (mesh 234 and 454, at the ears): a hand at the chin had the hull run straight from
# the cheek past the knuckles to the chin, a wedge of hand and hoodie made as the head, where the
# kept cut has the jaw (the owner's NellyRigtest head, 2026-12-03).
CHEEKS = (234, 454)
# Parts made whole only under what is drawn in front of them, never over a part drawn behind (§4.4's
# overlap, a limb's round end over the joint it bends at) nor over what a touch-up took off them
# (`not_own`): where another part shows, the head is not. The face mesh is wider than a face turned
# into a hood, and the head kept the hood's black between its cheek and the hood as its own pixels,
# a dark wedge its outline does not have in the kept cut (the owner's NellyRigtest frame 10); and a
# strip the owner painted off the face onto the torso came back in the head (2026-12-03).
NO_OVERLAP = ("head",)
# Made whole under what is drawn in front of them only, as NO_OVERLAP's parts are, their specks left
# where the cut put them. The pelvis goes on through the waist and the hips (`_hull_whole`), under the
# torso's hem and an arm across it; made as it showed, it hid nothing (made 0 px on the owner's
# NellyRigtest frame 80, 2026-12-11, the left forearm across it), so 🎨 had nothing of it to redraw
# and a lean opened the waist on nothing. Over the thighs behind it, it ends.
UNDER_FRONT = ("pelvis",)
# The joints each part has in the templates' skeleton: two parts that share one are joined there, and
# a part keeps the frame's pixels of a part drawn behind it (§4.4's overlap) only over one it is
# joined to (its round end over the joint it bends at). The owner's NellyRigtest torso (frame 80, a
# crouch, 2026-12-07) kept 10070 px of the left shin and 4171 of its thigh, the knee drawn up in
# front of the belly, as its own: drawn behind it in the template's order, a part it shares no joint
# with. A torso in a template with no pelvis takes the hips (`joints_of`).
JOINTS = {
    "torso": ("neck", "shoulder_l", "shoulder_r", "waist"),
    "neck": ("neck", "jaw"),
    "head": ("jaw",),
    "pelvis": ("waist", "hip_l", "hip_r"),
    **{f"{k}_{s}": tuple(f"{j}_{s}" for j in js) for s in "lr" for k, js in (
        ("upper_arm", ("shoulder", "elbow")), ("lower_arm", ("elbow", "wrist")), ("hand", ("wrist",)),
        ("thigh", ("hip", "knee")), ("shin", ("knee", "ankle")), ("foot", ("ankle",)))},
}
# What another part drawn behind it that it is not joined to leaves of a part: the torso goes on under
# it, made (a limb inside the body's outline is in front of the body, whatever the template's order),
# so the owner's torso is a torso, the knee removed; any other part ends where it begins (a limb's
# outline reaching onto a part it is not joined to reaches past it: an arm resting on a knee, the
# owner's left arm over 1284 px of the left leg).
GOES_ON = ("torso",)
# A piece of a NO_OVERLAP part this small, apart from the rest of it, is the cut's noise: the part it
# lies in takes it (`despeckled`). Nine specks of 1–6 px labelled head lay in the hood round the
# owner's NellyRigtest head (frame 80, 2026-12-04), out to 15 px past its cheek: drawn as dark specks
# off the face, and stretching its hull over the sunglasses' lens tip.
SPECK_PX = 24
# A part or prop covering fewer of a part's occluded pixels than this is not named to its redraw.
MIN_COVER_PX = 24
# How far past what a part makes a GPU redraw may change its own pixels (`rig_frame_fill`'s blend
# band: the occluder's outline and shadow left round the hole, and the feather into the frame's own):
# taken with what it makes (`redrawn`).
REDRAW_REACH = 12
COMMENT = ("Made by the Invisible Rigger's frame to rig from one Flipbook frame: each part of "
           "the cut made whole, turned to its bone's rest and named as the rig template names it. "
           "Derived artifact: creating the rig from the cut again replaces it.")


def _finite(v) -> bool:
    return isinstance(v, (int, float)) and not isinstance(v, bool) and math.isfinite(v)


def _scale_origin(o: dict, what: str) -> tuple[float, list[float]]:
    k = o.get("scale")
    if not _finite(k) or k <= 0:
        raise ValueError(f"The {what} scale is not readable.")
    origin = o.get("origin")
    if not (isinstance(origin, list) and len(origin) == 2 and all(_finite(v) for v in origin)):
        raise ValueError(f"The {what} origin is not readable.")
    return float(k), [float(v) for v in origin]


def validate(payload: dict, *, sheet: bool = True) -> dict:
    """`{job, sheet, scale, origin, parts: [{name, matrix, source?}], order, merge?, fill?,
    replace?, gpu?}` checked. A part with `source: {job, scale, origin}` is cut from that job's frame (per-part
    frames), placed there by its matrix at that frame's scale and origin. `replace` lets the sheet
    be written over another cut's sheet of that name (🔄 Update rig) while it is still the version
    `replace_etag` names, never over anyone else's. `merge` maps a part of the cut no image is
    placed for to the placed part it is drawn into. `gpu` maps a placed part to the GPU redraw
    (`rig_frame_fill`) the author took for it. `sheet=False` checks the placement alone (the GPU
    redraw's request, which writes no sheet)."""
    job = str(payload.get("job") or "")
    if not R.JOB.match(job):
        raise ValueError("Bad job id.")
    sheet_name = str(payload.get("sheet") or "")
    if sheet and not SHEET.match(sheet_name):
        raise ValueError("Bad sheet name.")
    k, origin = _scale_origin(payload, "fit's")
    parts = payload.get("parts")
    if not isinstance(parts, list) or not parts:
        raise ValueError("No parts were placed.")
    matrices: dict[str, list[float]] = {}
    sources: dict[str, dict] = {}
    for p in parts:
        name = str((p or {}).get("name") or "")
        m = (p or {}).get("matrix")
        if not (isinstance(m, list) and len(m) == 6 and all(_finite(v) for v in m)):
            raise ValueError(f"The part {name or '?'} has no readable place.")
        if abs(m[0] * m[3] - m[1] * m[2]) < 1e-6:
            raise ValueError(f"The part {name} is drawn with no area.")
        matrices[name] = [float(v) for v in m]
        src = (p or {}).get("source")
        if src is not None:
            sjob = str((src or {}).get("job") or "") if isinstance(src, dict) else ""
            if not R.JOB.match(sjob) or sjob == job:
                raise ValueError(f"The part {name} is taken from no other cut.")
            sk, so = _scale_origin(src, f"{name}'s frame")
            sources[name] = {"job": sjob, "scale": sk, "origin": so}
    order = payload.get("order")
    if not (isinstance(order, list) and all(isinstance(n, str) for n in order)
            and set(matrices) <= set(order)):
        raise ValueError("The draw order does not name every part.")
    merge = payload.get("merge") or {}
    if not (isinstance(merge, dict) and all(isinstance(k, str) and isinstance(t, str)
                                            for k, t in merge.items())):
        raise ValueError("merge maps a part to the part it is drawn into.")
    for part, into in merge.items():
        if part in matrices or into not in matrices:
            raise ValueError(f"The part {part} is drawn into {into}, which is not placed alone.")
    fill = payload.get("fill") or "cpu"
    if fill not in FILLS:
        raise ValueError("The parts are filled on the CPU here; the GPU redraw (🎨) is queued apart "
                         "and taken per part with `gpu`.")
    replace = payload.get("replace", False)
    if not isinstance(replace, bool):
        raise ValueError("replace is true or false.")
    replace_etag = payload.get("replace_etag")
    if replace_etag is not None and not isinstance(replace_etag, str):
        raise ValueError("replace_etag is the sheet's ETag or null.")
    gpu = payload.get("gpu") or {}
    if not (isinstance(gpu, dict) and all(isinstance(n, str) and isinstance(f, str)
                                          and FILL_ID.match(f) for n, f in gpu.items())):
        raise ValueError("gpu maps a part to the GPU redraw taken for it.")
    unplaced = sorted(n for n in gpu if n not in matrices)
    if unplaced:
        raise ValueError("A GPU redraw was taken for " + ", ".join(unplaced) + ", which is not placed.")
    return {"job": job, "sheet": sheet_name, "scale": k, "origin": origin, "matrices": matrices,
            "order": list(order), "merge": dict(merge), "fill": fill, "sources": sources,
            "replace": replace, "replace_etag": replace_etag, "gpu": dict(gpu)}


# --- which pixels are whose -----------------------------------------------------------------------


def despeckled(labels: np.ndarray, cut: dict) -> np.ndarray:
    """The label map with each NO_OVERLAP part's specks (SPECK_PX or fewer pixels, apart from its
    largest piece) given to the label most of the pixels round each one have; one with only background
    round it stays."""
    out = labels
    for n in NO_OVERLAP:
        if n not in cut["names"]:
            continue
        i = cut["names"].index(n)
        k, lab, stats, _ = cv2.connectedComponentsWithStats((labels == i).astype(np.uint8), connectivity=8)
        if k <= 2:
            continue
        body = 1 + int(np.argmax(stats[1:, cv2.CC_STAT_AREA]))
        for c in range(1, k):
            if c == body or stats[c, cv2.CC_STAT_AREA] > SPECK_PX:
                continue
            x, y, w, h = (int(stats[c, s]) for s in (cv2.CC_STAT_LEFT, cv2.CC_STAT_TOP,
                                                     cv2.CC_STAT_WIDTH, cv2.CC_STAT_HEIGHT))
            y0, x0 = max(0, y - 1), max(0, x - 1)
            win = (slice(y0, y + h + 1), slice(x0, x + w + 1))
            speck = lab[win] == c
            ring = cv2.dilate(speck.astype(np.uint8), np.ones((3, 3), np.uint8)).astype(bool) & ~speck
            round_it = labels[win][ring]
            round_it = round_it[(round_it != R.BACKGROUND) & (round_it != i)]
            if not round_it.size:
                continue
            if out is labels:
                out = labels.copy()
            out[win][speck] = np.bincount(round_it).argmax()
    return out


def with_edges(labels: np.ndarray, alpha: np.ndarray) -> np.ndarray:
    """The label map with the outline's soft edge (0 < alpha ≤ 127, in no part) given to the part
    beside it, so a part keeps its anti-aliased outline."""
    lab = labels.astype(np.uint16) + 1
    lab[labels == R.BACKGROUND] = 0
    edge = (alpha > 0) & (lab == 0)
    k = np.ones((3, 3), np.uint8)
    for _ in range(4):
        if not edge.any():
            break
        grown = cv2.dilate(lab, k)
        take = edge & (grown > 0)
        lab[take] = grown[take]
        edge &= ~take
    out = (lab.astype(np.int32) - 1).clip(0, 254).astype(np.uint8)
    out[lab == 0] = R.BACKGROUND
    return out


def part_masks(labels: np.ndarray, cut: dict) -> tuple[dict, dict]:
    """Each part's and taken prop's pixels; a prop left ✗ is drawn into its host. Also each taken
    prop's host."""
    props = {p["name"]: p for p in cut.get("props") or []}
    masks: dict[str, np.ndarray] = {}
    for i, n in enumerate(cut["names"]):
        if n not in props:
            masks[n] = labels == i
    hosts = {}
    for i, n in enumerate(cut["names"]):
        p = props.get(n)
        if p is None:
            continue
        if p.get("take", True):
            masks[n] = labels == i
            hosts[n] = p["host"]
        else:
            masks[p["host"]] = masks.get(p["host"], np.zeros(labels.shape, bool)) | (labels == i)
    return masks, hosts


def glasses_frame(masks: dict, hosts: dict) -> None:
    """Each taken glasses prop given its host's pixels within FRAME_RING of its width of it: the rims
    and temples round its lenses. In place."""
    for prop, host in hosts.items():
        if not prop.startswith("prop_glasses") or host not in masks or not masks[prop].any():
            continue
        ys, xs = np.nonzero(masks[prop])
        ring = FRAME_RING * float(max(np.ptp(xs), np.ptp(ys)) + 1)
        near = cv2.distanceTransform((~masks[prop]).astype(np.uint8), cv2.DIST_L2, 5) <= ring
        take = masks[host] & near
        masks[prop] = masks[prop] | take
        masks[host] = masks[host] & ~take


def lens_of(prop: dict) -> float | str | None:
    """How a prop is seen through (`LENS_SET`): "auto", the author's opacity, or None when it is
    not; its `lens` in the cut, else "auto" for glasses. Anything else it says is read as none said."""
    v = prop.get("lens")
    if v == "off":
        return None
    if v == "auto":
        return "auto"
    if _finite(v) and LENS_SET[0] <= v <= LENS_SET[1]:
        return float(v)
    return "auto" if prop["name"].startswith("prop_glasses") else None


def lens_skin(rgba: np.ndarray, prop: np.ndarray, host: np.ndarray) -> np.ndarray | None:
    """The colour a see-through prop is seen over: the median of its host's own pixels within LENS_SKIN
    of its width round it, or None when fewer than LENS_SKIN_PX of them show."""
    if not prop.any():
        return None
    ys, xs = np.nonzero(prop)
    reach = LENS_SKIN * float(max(np.ptp(xs), np.ptp(ys)) + 1)
    near = cv2.distanceTransform((~prop).astype(np.uint8), cv2.DIST_L2, 5) <= reach
    round_it = near & ~prop & host & (rgba[..., 3] > 127)
    if int(round_it.sum()) < LENS_SKIN_PX:
        return None
    return np.median(rgba[round_it][:, :3].astype(np.float64), axis=0)


def see_through(img: np.ndarray, lens: np.ndarray, opacity: float | str,
                skin: np.ndarray | None) -> tuple[np.ndarray, dict | None]:
    """A see-through prop's canvas with its lens (`lens`: what the cut found of it there) rebuilt as
    its tint at `opacity` ("auto": the least that keeps the frame's colour over `skin`), so the part
    behind shows through it and nothing the frame drew behind it does; every other pixel as it was.
    Also its report: the opacity, whether it was found, the lens's pixels and its mean tint. A prop
    with no lens left to find is returned as it was, with None."""
    shown = img[..., 3] > 127
    m = lens & shown
    if not m.any():
        return img, None
    ys, xs = np.nonzero(shown)
    r = max(1, round(LENS_OPEN * (min(np.ptp(ys), np.ptp(xs)) + 1)))
    disk = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (2 * r + 1, 2 * r + 1))
    m = cv2.morphologyEx(m.astype(np.uint8), cv2.MORPH_OPEN, disk)
    m = cv2.erode(m, np.ones((2 * LENS_RIM + 1,) * 2, np.uint8)).astype(bool)
    if int(m.sum()) < LENS_MIN_PX:
        return img, None
    ys, xs = np.nonzero(m)
    rgb = img[ys, xs, :3].astype(np.float64)
    X = np.c_[xs, ys, np.ones(len(xs))]
    keep = np.ones(len(xs), bool)
    for _ in range(LENS_PASSES):
        coef = np.linalg.lstsq(X[keep], rgb[keep], rcond=None)[0]
        res = (rgb - X @ coef).mean(axis=1)
        mid = float(np.median(res[keep]))
        spread = 1.4826 * float(np.median(np.abs(res[keep] - mid))) + 1e-6
        nxt = np.abs(res - mid) <= LENS_TRIM * spread
        if int(nxt.sum()) < 3:
            break
        keep = nxt
    tint = X @ coef
    mean = tint.mean(axis=0)
    found = opacity == "auto"
    if not found:
        a = float(opacity)
    elif skin is None:
        a = LENS_OPACITY[1]
    else:
        need = max(1.0 - float(mean[c]) / max(float(skin[c]), 1.0) for c in range(3))
        a = min(max(need, LENS_OPACITY[0]), LENS_OPACITY[1])
    colour = tint if skin is None else (tint - (1.0 - a) * skin) / a
    out = img.copy()
    out[ys, xs, :3] = np.clip(np.rint(colour), 0, 255).astype(np.uint8)
    out[ys, xs, 3] = np.clip(np.rint(a * img[ys, xs, 3].astype(np.float64)), 0, 255).astype(np.uint8)
    return out, {"opacity": round(a, 3), "auto": found, "px": int(m.sum()),
                 "tint": [round(float(c)) for c in mean]}


def face_hidden(occluded: np.ndarray, j: dict) -> list[str]:
    """The face's features (FACE_FEATURES) the occluded pixels cover a point of: what the head's
    redraw is told to paint."""
    if not j["face_tracked"]:
        return []
    h, w = occluded.shape
    out = []
    for name, idx in FACE_FEATURES.items():
        pts = np.rint(j["face"][list(idx)]).astype(int)
        inside = (pts[:, 0] >= 0) & (pts[:, 0] < w) & (pts[:, 1] >= 0) & (pts[:, 1] < h)
        if occluded[pts[inside, 1], pts[inside, 0]].any():
            out.append(name)
    return out


def axis_of(part: str, j: dict):
    """The line a part is drawn along, from its base: a limb's joints, the neck from the shoulders'
    middle to the jaw's, the torso from the hips' middle to the shoulders'. None for a hand, the head
    and a prop."""
    if part in LIMBS:
        return tuple(np.asarray(_joint(j, n), float) for n in LIMBS[part])
    if part == "neck":
        top, base, _ = R.neck_axis(j)
        return np.asarray(base, float), np.asarray(top, float)
    if part == "torso":
        return ((np.asarray(j["hip_l"], float) + j["hip_r"]) / 2,
                (np.asarray(j["shoulder_l"], float) + j["shoulder_r"]) / 2)
    return None


def profile(v: np.ndarray, a, b, alpha: np.ndarray, r0: float, mirror: bool,
            twin: dict | None = None) -> dict:
    """The part's outline along its axis a → b (frame-to-rig §4.4, the silhouette kept): per BIN
    across the axis, the visible pixels' two edges. An edge with the background beyond it is the
    drawn silhouette (known); one against another part is where the part goes on hidden (unknown).
    An unknown edge is drawn on from the same side's known edges on both sides of it, else from the
    other edge (the axis a symmetry line when `mirror`, the part's own width otherwise, or its twin
    limb's when the other side shows it), else the nearest known edge of the same side, else r0."""
    h, w = v.shape
    ab = np.asarray(b, float) - np.asarray(a, float)
    L = max(1e-6, float(np.hypot(*ab)))
    u = ab / L
    n = np.array([-u[1], u[0]])
    ys, xs = np.nonzero(v)
    px = np.stack([xs + 0.5, ys + 0.5], 1) - a
    t, d = px @ u, px @ n
    t0 = min(0.0, float(t.min()) if t.size else 0.0)
    t1 = max(L, float(t.max()) if t.size else L)
    nb = max(1, int(math.ceil((t1 - t0) / BIN)))
    idx = np.clip(((t - t0) / BIN).astype(int), 0, nb - 1)
    hi = np.full(nb, np.nan)
    lo = np.full(nb, np.nan)
    np.fmax.at(hi, idx, d)
    np.fmin.at(lo, idx, d)

    def outside(tt, dd) -> bool:
        p = a + u * tt + n * dd
        x, y = int(math.floor(p[0])), int(math.floor(p[1]))
        return not (0 <= x < w and 0 <= y < h) or alpha[y, x] <= 127

    tc = t0 + (np.arange(nb) + 0.5) * BIN
    known_hi = np.array([not np.isnan(hi[i]) and outside(tc[i], hi[i] + 2) for i in range(nb)])
    known_lo = np.array([not np.isnan(lo[i]) and outside(tc[i], lo[i] - 2) for i in range(nb)])
    both = known_hi & known_lo
    width = float(np.median(hi[both] - lo[both])) if both.sum() >= 3 else 2 * r0
    # The twin limb's width at the same share of its length: a performer's two arms are one size.
    twin_w = (np.interp(np.clip(tc / L, 0, 1) * twin["L"], twin["tc"], twin["width"])
              if twin is not None else None)
    est_hi, est_lo = hi.copy(), lo.copy()
    for side, val, known, other, other_known, sign in (
            ("hi", est_hi, known_hi, lo, known_lo, 1), ("lo", est_lo, known_lo, hi, known_hi, -1)):
        ks = np.nonzero(known)[0]
        for i in range(nb):
            if known[i]:
                continue
            seen = val[i]
            if ks.size and ks[0] < i < ks[-1]:
                guess = float(np.interp(i, ks, val[ks]))
            elif other_known[i]:
                wd = twin_w[i] if twin_w is not None else width
                guess = -other[i] if mirror else other[i] + sign * wd
            elif ks.size:
                guess = float(val[ks[np.argmin(np.abs(ks - i))]])
            else:
                guess = sign * r0
            guess = float(np.clip(guess, -OUTLINE_MAX * r0, OUTLINE_MAX * r0))
            # A hidden edge never draws the part narrower than what of it shows.
            val[i] = max(guess, seen) if sign > 0 and not np.isnan(seen) else (
                min(guess, seen) if sign < 0 and not np.isnan(seen) else guess)
    return {"a": np.asarray(a, float), "u": u, "n": n, "L": L, "t0": t0, "nb": nb, "tc": tc,
            "hi": est_hi, "lo": est_lo, "known": known_hi & known_lo, "width": est_hi - est_lo}


def outline_mask(shape, pr: dict, ends: bool) -> np.ndarray:
    """The profile drawn as a polygon, with round ends at its joints (the overlap a joint bends
    over) when `ends`."""
    a, u, n, tc = pr["a"], pr["u"], pr["n"], pr["tc"]
    keep = ~(np.isnan(pr["hi"]) | np.isnan(pr["lo"]))
    if ends:
        keep &= (tc >= 0) & (tc <= pr["L"])
    m = np.zeros(shape, np.uint8)
    if keep.sum() < 2:
        return m.astype(bool)
    top = [a + u * t + n * e for t, e in zip(tc[keep], pr["hi"][keep])]
    bot = [a + u * t + n * e for t, e in zip(tc[keep][::-1], pr["lo"][keep][::-1])]
    cv2.fillPoly(m, [np.round(np.array(top + bot)).astype(np.int32)], 1)
    if ends:
        for t_end, k in ((0.0, int(np.argmax(keep))), (pr["L"], len(keep) - 1 - int(np.argmax(keep[::-1])))):
            r = (pr["hi"][k] - pr["lo"][k]) / 2
            c = a + u * t_end + n * (pr["hi"][k] + pr["lo"][k]) / 2
            cv2.circle(m, _pt(c), max(1, int(r)), 1, -1)
    return m.astype(bool)


def extrude(rgb: np.ndarray, v: np.ndarray, todo: np.ndarray, pr: dict):
    """Colours for the `todo` pixels carried along the axis from the visible ones at the same place
    across the part (its outline, its highlight): a limb's shading runs along it. The part is read
    straightened, BIN along by U_STEPS across; an empty cell takes the nearest filled one along."""
    a, u, n, t0, nb = pr["a"], pr["u"], pr["n"], pr["t0"], pr["nb"]

    def cells(mask):
        ys, xs = np.nonzero(mask)
        p = np.stack([xs + 0.5, ys + 0.5], 1) - a
        i = np.clip(((p @ u - t0) / BIN).astype(int), 0, nb - 1)
        span = np.maximum(pr["width"][i], 1e-6)
        k = np.clip(((p @ n - pr["lo"][i]) / span * U_STEPS).astype(int), 0, U_STEPS - 1)
        return ys, xs, i, k

    ys, xs, i, k = cells(v)
    acc = np.zeros((nb, U_STEPS, 3))
    cnt = np.zeros((nb, U_STEPS))
    np.add.at(acc, (i, k), rgb[ys, xs].astype(np.float64))
    np.add.at(cnt, (i, k), 1)
    grid = np.full((nb, U_STEPS, 3), np.nan)
    have = cnt > 0
    grid[have] = acc[have] / cnt[have][:, None]
    bins = np.arange(nb)
    for c in range(U_STEPS):
        ok = have[:, c]
        if ok.any():
            for ch in range(3):
                grid[:, c, ch] = np.interp(bins, bins[ok], grid[ok, c, ch])
    ty, tx, ti, tk = cells(todo)
    out = np.zeros_like(rgb)
    got = np.zeros(todo.shape, bool)
    col = grid[ti, tk]
    fine = ~np.isnan(col).any(1)
    out[ty[fine], tx[fine]] = np.clip(np.rint(col[fine]), 0, 255).astype(np.uint8)
    got[ty[fine], tx[fine]] = True
    return out, got


def shape_of(part: str, vis: dict, j: dict, inside: np.ndarray, alpha: np.ndarray,
             hosts: dict | None = None) -> dict:
    """Where the whole part would be (docs/design/frame-to-rig.md §4.4): its visible pixels plus the
    shape it continues in behind what covers it, inside the character's outline; and the profile it
    was drawn from (None for a part drawn by its capsule or its hull). `hosts`: each taken prop's
    host."""
    v = vis[part]
    shape = inside.shape
    ax = axis_of(part, j)
    if ax is not None and part != "torso" and v.sum() >= MIN_PROFILE_PX:
        a, b = ax
        r0 = _half_width(v, a, b)
        twin = None
        if part in LIMBS:
            other = part[:-1] + ("r" if part[-1] == "l" else "l")
            ov = vis.get(other)
            if ov is not None and ov.sum() >= MIN_PROFILE_PX:
                oa, ob = axis_of(other, j)
                tp = profile(ov, oa, ob, alpha, _half_width(ov, oa, ob), False)
                if tp["known"].sum() >= 3:
                    twin = {"L": tp["L"], "tc": tp["tc"][tp["known"]], "width": tp["width"][tp["known"]]}
        pr = profile(v, a, b, alpha, r0, part == "neck", twin)
        out = outline_mask(shape, pr, True)
        cap = _capsule(shape, a, b, OUTLINE_MAX * r0)
        return {"whole": v | (out & cap & inside), "profile": pr}
    if part in LIMBS:
        a, b = (_joint(j, n) for n in LIMBS[part])
        cap = _capsule(shape, a, b, _half_width(v, a, b))
        return {"whole": v | (cap & inside), "profile": None}
    return {"whole": _hull_whole(part, vis, j, inside, alpha, hosts or {}), "profile": None}


def _hull_whole(part: str, vis: dict, j: dict, inside: np.ndarray, alpha: np.ndarray,
                hosts: dict) -> np.ndarray:
    v = vis[part]
    shape = inside.shape
    if part.startswith("hand_"):
        s = part[-1]
        if s not in j["hands"]:
            return v
        # The hand as cut plus its wrist's round end. A hull over a spread hand, or capsules on the
        # tracked fingers, would carry patches of the body wherever the hand moves.
        fore = vis.get(f"lower_arm_{s}")
        r = _half_width(fore, j[f"elbow_{s}"], R.wrist(j, s)) if fore is not None and fore.any() else 12
        m = np.zeros(shape, np.uint8)
        cv2.circle(m, _pt(j["hands"][s]["pts"][0]), int(r), 1, -1)
        return v | (m.astype(bool) & inside)
    if part == "torso":
        # Its hull through the shoulders and hips, held to the mirror of the side that shows where
        # an arm hides the other: a hull alone runs straight from shoulder to hip under the arm.
        pts = np.argwhere(v)[:, ::-1].astype(np.float32)
        extra = np.array([j["shoulder_l"], j["shoulder_r"], j["hip_l"], j["hip_r"]], np.float32)
        extra[:, 1] = np.minimum(extra[:, 1], shape[0] - 1)
        m = np.zeros(shape, np.uint8)
        cv2.fillPoly(m, [cv2.convexHull(np.vstack([pts, extra])).astype(np.int32)], 1)
        hull = m.astype(bool)
        if v.sum() >= MIN_PROFILE_PX:
            a, b = axis_of("torso", j)
            pr = profile(v, a, b, alpha, _half_width(v, a, b), True)
            near = cv2.dilate(outline_mask(shape, pr, False).astype(np.uint8), np.ones((5, 5), np.uint8))
            hull &= near.astype(bool)
        # Never the head or the neck, nor what they wear: behind a prop is its host, whole under it.
        # The hood round a face put the face's sunglasses in the torso's hull, made there as a
        # glasses-shaped patch every fill painted back as sunglasses (the owner's NellyRigtest
        # frame 10, 2026-12-02). The head counts whole, hidden or not: a hand at the chin had the
        # torso made over the chin, in the face's opening, which the GPU redraw read as the white
        # it is shown round the part and painted white (the same frame).
        others = np.zeros(shape, bool)
        for n in ("neck", *(p for p, host in hosts.items() if host in ("head", "neck"))):
            others |= vis.get(n, np.zeros(shape, bool))
        if "head" in vis and vis["head"].any():
            others |= _hull_whole("head", vis, j, inside, alpha, hosts)
        return v | (hull & inside & ~others)
    if part == "pelvis":
        # Its hull through the waist and the hips, as the cut finds it (`rig_from_frame.reaches`).
        waist = [j[f"shoulder_{s}"] + (j[f"hip_{s}"] - j[f"shoulder_{s}"]) * R.WAIST for s in "lr"]
        extra = np.array([*waist, j["hip_l"], j["hip_r"]], np.float32)
        extra[:, 1] = np.clip(extra[:, 1], 0, shape[0] - 1)
        extra[:, 0] = np.clip(extra[:, 0], 0, shape[1] - 1)
        pts = np.vstack([np.argwhere(v)[:, ::-1].astype(np.float32), extra])
        m = np.zeros(shape, np.uint8)
        cv2.fillPoly(m, [cv2.convexHull(pts).astype(np.int32)], 1)
        return v | (m.astype(bool) & inside)
    if part == "head":
        pts = np.vstack([np.argwhere(v)[:, ::-1], j["face"]]).astype(np.float32)
        m = np.zeros(shape, np.uint8)
        cv2.fillPoly(m, [cv2.convexHull(pts).astype(np.int32)], 1)
        hull = m.astype(bool)
        if j["face_tracked"]:
            hull &= ~below_cheeks(j["face"], shape)
        return v | (hull & inside)
    return v


def below_cheeks(face: np.ndarray, shape) -> np.ndarray:
    """Where a head is not, past what shows of it: outside the face mesh below its cheeks (CHEEKS),
    the face's own up. There a head ends at its jaw, which the mesh follows; the hull of what shows
    runs straight from a cheek to the chin across what hides the jaw."""
    m = np.zeros(shape, np.uint8)
    cv2.fillPoly(m, [cv2.convexHull(face.astype(np.float32)).astype(np.int32)], 1)
    chin = np.asarray(face[152], float)
    up = np.asarray(face[10], float) - chin
    up /= max(float(np.linalg.norm(up)), 1e-6)
    cheeks = min(float((np.asarray(face[i], float) - chin) @ up) for i in CHEEKS)
    ys, xs = np.mgrid[0:shape[0], 0:shape[1]]
    height = (xs + 0.5 - chin[0]) * up[0] + (ys + 0.5 - chin[1]) * up[1]
    return (height < cheeks) & ~m.astype(bool)


def _pt(p) -> tuple[int, int]:
    return int(round(float(p[0]))), int(round(float(p[1])))


def _joint(j: dict, name: str):
    return R.wrist(j, name[-1]) if name.startswith("wrist") else j[name]


def _capsule(shape, a, b, r: float) -> np.ndarray:
    m = np.zeros(shape, np.uint8)
    cv2.line(m, _pt(a), _pt(b), 1, thickness=max(1, int(2 * r)))
    cv2.circle(m, _pt(a), int(r), 1, -1)
    cv2.circle(m, _pt(b), int(r), 1, -1)
    return m.astype(bool)


def _half_width(v: np.ndarray, a, b) -> float:
    """A limb's half width: the 90th percentile of its pixels' distance from its bone, along the
    middle of the bone."""
    ys, xs = np.nonzero(v)
    ab = np.asarray(b, float) - np.asarray(a, float)
    L2 = max(1e-6, float(ab @ ab))
    t = ((xs - a[0]) * ab[0] + (ys - a[1]) * ab[1]) / L2
    d = np.abs((xs - a[0]) * ab[1] - (ys - a[1]) * ab[0]) / math.sqrt(L2)
    mid = (t > 0.2) & (t < 0.8)
    return float(np.percentile(d[mid], 90)) if mid.sum() > 20 else 12.0


def cut_off(part: str, j: dict, w: int, h: int) -> float:
    """How much of what places the part (its bone's segment, its hand's or face's points) lies
    outside the frame: a limb out of the picture is not in its cut."""
    if part in LIMBS:
        a, b = (np.asarray(_joint(j, n), float) for n in LIMBS[part])
        pts = a + (b - a) * np.linspace(0, 1, 21)[:, None]
    elif part.startswith("hand_") and part[-1] in j["hands"]:
        pts = j["hands"][part[-1]]["pts"]
    elif part == "head":
        pts = j["face"]
    else:
        return 0.0
    pts = np.asarray(pts, float)
    out = (pts[:, 0] < 0) | (pts[:, 0] > w) | (pts[:, 1] < 0) | (pts[:, 1] > h)
    return float(out.mean())


def joins(a: str, b: str, parts) -> bool:
    """Whether parts `a` and `b` share a joint (JOINTS); with no pelvis among `parts` the torso takes
    the hips, so the thighs hang from it. A part JOINTS does not know (a template's own) joins every
    part, as every part did before there were joints."""
    if a not in JOINTS or b not in JOINTS:
        return True

    def of(n: str) -> set:
        got = set(JOINTS.get(n, ()))
        if n == "torso" and "pelvis" not in parts:
            got |= {"hip_l", "hip_r"}
        return got

    return bool(of(a) & of(b))


def layers(masks: dict, hosts: dict, order: list[str], j: dict, alpha: np.ndarray,
           off: dict | None = None) -> dict:
    """Per part and taken prop: its visible pixels, the whole shape, what in it is occluded (under a
    part drawn in front: made) and what is overlap (over a part drawn behind that it `joins`: the
    frame's own). Over a part drawn behind that it does not join, a part GOES_ON (made there) or ends.
    `off` (`not_own`): per part, pixels that are never its own though the part behind them is drawn
    behind it; where its whole reaches them they are made. A prop counts as its host."""
    inside = alpha > 127
    rank = {n: i for i, n in enumerate(order)}
    vis = {n: m & inside for n, m in masks.items()}
    worn = np.zeros(alpha.shape, bool)
    for prop in hosts:
        worn |= vis[prop]
    out = {}
    for n in masks:
        v = vis[n]
        pr = None
        if n in hosts:
            whole = v.copy()
        else:
            got = shape_of(n, vis, j, inside, alpha, hosts)
            whole, pr = got["whole"], got["profile"]
            worn_here = [vis[p] for p, host in hosts.items() if host == n]
            if worn_here:
                reach = hull_of(whole)
                for m in worn_here:
                    whole |= m & reach
        front = np.zeros_like(v)
        apart = np.zeros_like(v)
        for o in masks:
            if rank[o] > rank[n]:
                front |= vis[o]
            elif o != n and n not in hosts and hosts.get(o) != n and not joins(n, hosts.get(o, o), masks):
                apart |= vis[o]
        made = front | off[n] if off and n in off else front
        if n in GOES_ON:
            made = made | apart
        elif apart.any():
            whole = joined(v, whole & ~apart)
        if n in NO_OVERLAP or n in UNDER_FRONT:
            whole = joined(v, whole & front)
        hidden = whole & ~v
        out[n] = {"vis": v, "whole": whole, "occluded": hidden & made, "overlap": hidden & ~made,
                  "under_props": hidden & front & worn, "profile": pr}
    return out


def hull_of(m: np.ndarray) -> np.ndarray:
    """The convex hull of a mask's pixels, filled: how far a prop's host is whole under it. Sunglasses
    stick out past a turned face (the lens past the cheek, the temple arm past the hair), and the head
    was made under all of them, where the GPU redraw, told to remove the glasses, painted the white
    it is shown on (the owner's NellyRigtest frame 80, 2026-12-04)."""
    if not m.any():
        return m.copy()
    out = np.zeros(m.shape, np.uint8)
    cv2.fillPoly(out, [cv2.convexHull(np.argwhere(m)[:, ::-1].astype(np.int32))], 1)
    return out.astype(bool) | m


def joined(v: np.ndarray, extra: np.ndarray) -> np.ndarray:
    """`v` with the pieces of `extra` that touch it: a part is made whole as one piece with what shows
    of it. A hull reaches what is drawn in front of the part past a gap (a fingertip, a lens tip), and
    those detached bits were made as specks off the part (the same head: four, 6–22 px)."""
    n, lab = cv2.connectedComponents((v | extra).astype(np.uint8), connectivity=8)
    keep = np.zeros(n, bool)
    keep[np.unique(lab[v])] = True
    keep[0] = False
    return v | (extra & keep[lab])


def not_own(masks: dict, original: dict | None, elsewhere=frozenset()) -> dict:
    """Per part, the pixels it may not keep as the frame's own where its whole reaches over a part
    drawn behind it (§4.4's overlap): this frame's pixels of a part drawn from another frame
    (`elsewhere`), which the rig does not draw, so a round end over them would carry a patch of what
    is not there (a foot in front of its shin carried this frame's trouser hem over the shin another
    frame gives); and what the author's touch-ups took off the part (`original`: each part's pixels as
    the cut gave them, `cut_masks`), which the overlap gave back to it (a hem painted off the foot onto
    the shin behind it was still on the foot)."""
    if not masks:
        return {}
    moved = np.zeros(next(iter(masks.values())).shape, bool)
    for n in elsewhere:
        if n in masks:
            moved |= masks[n]
    out = {}
    for n, m in masks.items():
        off = moved.copy()
        if original and n in original:
            off |= original[n] & ~m
        if off.any():
            out[n] = off
    return out


def cut_masks(original: np.ndarray, cut: dict, merge: dict) -> dict:
    """Each part's pixels in the cut's own label map (`original_labels`), the parts a module leaves out
    drawn into theirs as `make_parts` draws them; props are left out (their indices move as props are
    added and removed, a part's never do)."""
    props = {p["name"] for p in cut.get("props") or []}
    out = {n: original == i for i, n in enumerate(cut["names"]) if n not in props}
    for part, into in merge.items():
        if part in out:
            out[into] = out.get(into, np.zeros(original.shape, bool)) | out.pop(part)
    return out


# --- the canvases ---------------------------------------------------------------------------------


def canvas_size(whole: np.ndarray, m: list[float], k: float, origin) -> tuple[int, int]:
    """A canvas centred on the attachment, as large as the whole part's farthest pixel each way."""
    ys, xs = np.nonzero(whole)
    a, b, c, d, tx, ty = m
    wx = k * (xs + 0.5 - origin[0]) - tx
    wy = -k * (ys + 0.5 - origin[1]) - ty
    det = a * d - b * c
    lu = (d * wx - b * wy) / det
    lv = (-c * wx + a * wy) / det
    w = 2 * int(math.ceil(float(np.abs(lu).max()) + 2))
    h = 2 * int(math.ceil(float(np.abs(lv).max()) + 2))
    if max(w, h) > MAX_CANVAS:
        raise ValueError(f"A part's image would be {w}×{h} px, past {MAX_CANVAS}: the frame is drawn "
                         "far larger than the template.")
    return w, h


def canvas_map(m: list[float], k: float, origin, size: tuple[int, int]) -> np.ndarray:
    """The affine from a canvas pixel to the frame pixel it shows (OpenCV's pixel centres): canvas
    pixel (i, j) is the attachment's local point (i + ½ − W/2, H/2 − j − ½), the matrix takes it to
    the rig's world, and the fit's scale and origin to the frame."""
    a, b, c, d, tx, ty = m
    cu, cv = 0.5 - size[0] / 2, size[1] / 2 - 0.5
    return np.array([
        [a / k, -b / k, (a * cu + b * cv + tx) / k + origin[0] - 0.5],
        [-c / k, d / k, -(c * cu + d * cv + ty) / k + origin[1] - 0.5],
    ], np.float64)


def cpu_fill(rgb: np.ndarray, known: np.ndarray, guide: np.ndarray | None = None,
             guided: np.ndarray | None = None) -> np.ndarray:
    """The pixels not `known` painted on the CPU (no model): where `guided`, the guide's colours (a
    limb's own shading carried along it, `extrude`), elsewhere from the known pixels by OpenCV's
    Telea."""
    bgr = cv2.cvtColor(np.ascontiguousarray(rgb), cv2.COLOR_RGB2BGR)
    out = cv2.cvtColor(cv2.inpaint(bgr, (~known).astype(np.uint8), TELEA_RADIUS, cv2.INPAINT_TELEA),
                       cv2.COLOR_BGR2RGB)
    if guide is not None and guided is not None:
        out = np.where(guided[..., None], guide, out)
    return out


FILL = {"cpu": cpu_fill}


def to_canvas(shape, m: list[float], k: float, origin, size: tuple[int, int]):
    """What takes an array the frame's size (`shape`) onto a part's canvas, as its image is: through
    the inverse of its matrix, averaged down first below AREA_BELOW rig units per frame pixel."""
    A = canvas_map(m, k, origin, size)
    shrink = None
    if k < AREA_BELOW:
        h, w = shape
        shrink = (max(1, round(w * k)), max(1, round(h * k)))
        fx, fy = shrink[0] / w, shrink[1] / h
        A = np.array([[fx * A[0, 0], fx * A[0, 1], fx * (A[0, 2] + 0.5) - 0.5],
                      [fy * A[1, 0], fy * A[1, 1], fy * (A[1, 2] + 0.5) - 0.5]])

    def warp(x):
        if shrink is not None:
            x = cv2.resize(x, shrink, interpolation=cv2.INTER_AREA)
        return cv2.warpAffine(x, A.astype(np.float32), size,
                              flags=cv2.INTER_LINEAR | cv2.WARP_INVERSE_MAP,
                              borderMode=cv2.BORDER_CONSTANT, borderValue=(0, 0, 0, 0))

    return warp


def part_canvas(rgba: np.ndarray, layer: dict, m: list[float], k: float, origin, fill: str):
    """The part's image: its own pixels and overlap from the frame, its occluded pixels filled, on a
    canvas centred on its attachment and turned to rest; its size; which of its pixels are the
    frame's own (the rest of what it covers is made); the image with its occluded pixels as the
    frame shows them (what covers it there: a GPU redraw that removes it starts from that); and its
    `rim`: made pixels nothing covers, the warp's blur of its own soft outline (their own share under
    half), which a redraw leaves as they are. Warped premultiplied, so a soft edge keeps its colour."""
    own = layer["vis"] | layer["edge"] | layer["overlap"]
    occ = layer["occluded"]
    a_src = np.where(own, rgba[..., 3], 0).astype(np.float32) / 255.0
    a_occ = np.where(occ, rgba[..., 3], 0).astype(np.float32) / 255.0
    over = np.dstack([rgba[..., :3].astype(np.float32) * a_occ[..., None], a_occ])
    whole_a = np.where(occ, 1.0, a_src).astype(np.float32)
    # A made stretch of the outline is anti-aliased as a drawn one is: half covered on its rim.
    rim = occ & ~cv2.erode((layer["whole"] | layer["edge"]).astype(np.uint8),
                           np.ones((3, 3), np.uint8)).astype(bool)
    whole_a[rim] = 0.5
    pre = rgba[..., :3].astype(np.float32) * a_src[..., None]
    guide = np.zeros(rgba.shape[:2] + (4,), np.float32)
    pr = layer.get("profile")
    if pr is not None and occ.any():
        # The drawn edge carried along the made outline, RIM px deep; the inside is Telea's (carried
        # all the way in, a limb's shading streaks).
        inner = cv2.distanceTransform((layer["whole"] | layer["edge"]).astype(np.uint8), cv2.DIST_L2, 3)
        ex, got = extrude(rgba[..., :3], layer["vis"], occ & (inner <= RIM), pr)
        guide = np.dstack([ex.astype(np.float32) * got[..., None], got.astype(np.float32)])
    size = canvas_size(layer["whole"] | layer["edge"], m, k, origin)
    warp = to_canvas(rgba.shape[:2], m, k, origin, size)
    src_a = np.dstack([pre, a_src])
    src_b = np.dstack([own.astype(np.float32), whole_a, occ.astype(np.float32)])
    wa, wb, wg = warp(src_a), warp(src_b), warp(guide)
    a_c = wa[..., 3]
    col = np.where(a_c[..., None] > 1e-4, wa[..., :3] / np.maximum(a_c[..., None], 1e-4), 0)
    col = np.clip(np.rint(col), 0, 255).astype(np.uint8)
    known = wb[..., 0] > 0.5
    alpha = np.clip(np.rint(wb[..., 1] * 255), 0, 255).astype(np.uint8)
    guided = wg[..., 3] > 0.5
    carried = np.clip(np.rint(wg[..., :3] / np.maximum(wg[..., 3:4], 1e-4)), 0, 255).astype(np.uint8)
    rgb = col
    if occ.any() and known.any():
        # Filled from the part's pixels a few in from its edge: the edge against the part that
        # covers it is often that part's drawn outline, which would streak across the fill. The
        # part's own pixels are put back over the fill, so nothing visible changes.
        inner = cv2.erode(known.astype(np.uint8), np.ones((3, 3), np.uint8),
                          iterations=FILL_INSET).astype(bool)
        made = FILL[fill](col, inner if inner.sum() >= MIN_FILL_SOURCE else known, carried,
                          guided & ~known)
        rgb = np.where(known[..., None], col, made)
    rgb[alpha == 0] = 0
    wo = warp(over)
    shown = (wo[..., 3] > 0.5) & ~known & (alpha > 0)
    seen = rgb.copy()
    seen[shown] = np.clip(np.rint(wo[..., :3][shown] / wo[..., 3:4][shown]), 0, 255).astype(np.uint8)
    rim = (alpha > 0) & ~known & (wb[..., 2] < 1e-6)
    return np.dstack([rgb, alpha]), size, known, np.dstack([seen, alpha]), rim


# --- the job --------------------------------------------------------------------------------------


def _png(arr) -> bytes:
    buf = io.BytesIO()
    Image.fromarray(arr).save(buf, "PNG", optimize=True)
    return buf.getvalue()


def make_parts(rgba: np.ndarray, labels: np.ndarray, cut: dict, track: dict, v: dict,
               elsewhere=frozenset(), original: np.ndarray | None = None) -> dict:
    """Every placed part's image, which of its pixels are the frame's own (`known`), the image as the
    frame shows its made pixels (`seen`: what covers it there), its made pixels nothing covers
    (`rim`), and the report, from the frame, its cut and the request. The parts `elsewhere` are made
    from another
    frame: placed or not here, none is made. `original`: the cut's own label map, before the author's
    touch-ups (`original_labels`), for what they took off each part (`not_own`). The head is made
    only from a frame with its face tracked (`need_face`); every other part from any."""
    h, w = labels.shape
    alpha = rgba[..., 3]
    j = R.joints_of(track, w, h, R.has_legs(cut["names"]))
    labels = despeckled(labels, cut)
    if original is not None:
        original = despeckled(original, cut)
    edged = with_edges(labels, alpha)
    masks, hosts = part_masks(labels, cut)
    edge_masks, _ = part_masks(edged, cut)
    merge = v.get("merge") or {}
    for part, into in merge.items():
        for m in (masks, edge_masks):
            if part in m:
                m[into] = m.get(into, np.zeros(labels.shape, bool)) | m.pop(part)
        hosts = {p: into if h == part else h for p, h in hosts.items()}
    off = not_own(masks, cut_masks(original, cut, merge) if original is not None else None,
                  elsewhere)
    # A see-through prop's lens is what the cut found of it, before glasses take their frame.
    seen_through = {p["name"]: lens_of(p) for p in cut.get("props") or []}
    lenses = {n: masks[n].copy() for n in hosts if seen_through.get(n) is not None}
    for m in (masks, edge_masks):
        glasses_frame(m, hosts)
    placed ={n: m for n, m in v["matrices"].items() if n not in elsewhere}
    unplaced = sorted(n for n in masks if masks[n].any() and n not in placed and n not in elsewhere)
    if unplaced:
        raise ValueError("The request places no image for " + ", ".join(unplaced) + ".")
    unknown = sorted(n for n in placed if n not in masks)
    if unknown:
        raise ValueError("The cut has no " + ", ".join(unknown) + ".")
    if "head" in placed:
        R.need_face(j, (cut.get("clip") or {}).get("frame"))
    lay = layers(masks, hosts, v["order"], j, alpha, off)
    images, known, seen, rim, report, hides, covers = {}, {}, {}, {}, {}, {}, {}
    for n in [x for x in v["order"] if x in placed]:
        layer = lay[n]
        layer["edge"] = edge_masks[n] & ~layer["vis"] & ~(alpha > 127)
        if not layer["vis"].any():
            report[n] = {"visible_px": 0, "skipped": "not in the frame"}
            continue
        img, size, known[n], seen[n], rim[n] = part_canvas(rgba, layer, placed[n], v["scale"],
                                                           v["origin"], v["fill"])
        lens = None
        if n in lenses:
            on = to_canvas(labels.shape, placed[n], v["scale"], v["origin"], size)
            was = img
            img, lens = see_through(img, on(lenses[n].astype(np.float32)) > 0.5, seen_through[n],
                                    lens_skin(rgba, masks[n], masks[hosts[n]]))
            redone = (img != was).any(axis=-1)
            seen[n][redone] = img[redone]
        images[n] = img
        if n == "head":
            hides[n] = face_hidden(layer["occluded"], j)
        covers[n] = covered_by(layer["occluded"], {o: lay[o]["vis"] for o in lay if o != n})
        own = layer["vis"] | layer["overlap"]
        dist = cv2.distanceTransform((~own).astype(np.uint8), cv2.DIST_L2, 5)
        occ = layer["occluded"]
        band = occ & (dist <= BAND)
        report[n] = {
            "visible_px": int(layer["vis"].sum()),
            "whole_px": int(layer["whole"].sum()),
            "overlap_px": int(layer["overlap"].sum()),
            "occluded_px": int(occ.sum()),
            "under_props_px": int(layer["under_props"].sum()),
            "seam_band_px": int(band.sum()),
            "interior_px": int((occ & ~band).sum()),
            "deepest_px": round(float(dist[occ].max()) if occ.any() else 0.0, 1),
            "filled": v["fill"] if occ.any() else None,
            "outline": ("profile" if layer["profile"] is not None else "capsule" if n in LIMBS
                        else "mirror" if n == "torso" else "hull" if n not in hosts else "prop"),
            "size": list(size),
            "cut_off": round(cut_off(n, j, w, h), 2),
            **({"prop": True, "host": hosts[n]} if n in hosts else {}),
            **({"lens": lens} if lens else {}),
            **({"drawn_in": sorted(p for p, t in merge.items() if t == n)}
               if n in merge.values() else {}),
        }
    return {"images": images, "known": known, "seen": seen, "rim": rim, "report": report,
            "hides": hides, "covers": covers}


def covered_by(occluded: np.ndarray, vis: dict) -> list[str]:
    """The parts and props drawn over a part's occluded pixels, at least MIN_COVER_PX of them each,
    the most first: what its GPU redraw is told to remove."""
    px = {o: int((occluded & m).sum()) for o, m in vis.items()}
    return sorted((o for o, n in px.items() if n >= MIN_COVER_PX), key=lambda o: (-px[o], o))


def pack_sheet(images: dict, scale: float | None = None) -> dict:
    """The parts on the smallest page any of PACK_ORDERS packs them on within PAGE_MAX a side, else
    within PAGE_LIMIT. ValueError naming the largest parts when not even that holds them; `scale`
    (rig units per frame pixel) says how large the frame draws them."""
    items = [{"name": n, "w": int(im.shape[1]), "h": int(im.shape[0])} for n, im in images.items()]
    for side in (PAGE_MAX, PAGE_LIMIT):
        fits = [p for p in (packer.pack(items, width=side, height=0, padding=PADDING,
                                        allow_rotation=False, key=k) for k in PACK_ORDERS.values())
                if p["width"] <= side and p["height"] <= side]
        if fits:
            return min(fits, key=lambda p: p["width"] * p["height"])
    big = sorted(items, key=lambda it: -it["w"] * it["h"])[:NAMED_PARTS]
    raise ValueError(
        f"The parts do not fit one {PAGE_LIMIT}-px page, the largest a phone draws: "
        + ", ".join(f"{it['name']} {it['w']}×{it['h']}" for it in big)
        + (f" px, each drawn at {scale:.2f}× the frame" if scale else " px")
        + ". The rig is sized by the template's shoulders over the frame's: drag the shoulder joints "
          "out to the shoulders and re-cut, or cut a frame that faces the camera.")


def _cut_files(root: str, get) -> tuple[dict, np.ndarray, np.ndarray, dict]:
    files = {n: get(f"{root}/{n}") for n in ("cut.json", "frame.png", "labels.png", "track.json")}
    if any(b is None for b in files.values()):
        raise ValueError("That cut is gone: cut the frame again.")
    rgba = np.array(Image.open(io.BytesIO(files["frame.png"])).convert("RGBA"))
    labels = np.array(Image.open(io.BytesIO(files["labels.png"])))
    if labels.ndim == 3:
        labels = labels[..., 0]
    if labels.shape != rgba.shape[:2]:
        raise ValueError("The cut's label map is not the frame's size.")
    cut = json.loads(files["cut.json"])
    if cut.get("matte"):
        rgba = M.brushed(rgba, labels, int(cut.get("background", R.BACKGROUND)))
    return cut, rgba, labels, json.loads(files["track.json"])


# A pixel of the cut's overlay that reads as no one colour (a region's white rim, a joint's mark) is
# read as its nearest one that does; a prop's, as a prop (which one is not read: props are added and
# removed, so their indices move).
PROP_READ = 254
# An overlay read back where under this share of the character's pixels reads is taken as unread.
OVERLAY_SURE = 0.8


def from_overlay(over: np.ndarray, pic: np.ndarray, cut: dict, labels: np.ndarray) -> np.ndarray | None:
    """The cut's own label map read back off its overlay (`rig_from_frame.overlay`, drawn over `pic`,
    the picture the cut was made from): a pixel is the part whose colour mixed into `pic` gives it
    exactly, a prop (PROP_READ) or not the character where it is `pic` dimmed. Indexed as `cut`'s
    names are now (a part's index never moves). None when under OVERLAY_SURE of the character reads."""
    rgb = pic[..., :3]
    props = {p["name"] for p in cut.get("props") or []}
    out = np.zeros(labels.shape, np.uint8)
    hits = np.zeros(labels.shape, np.uint8)
    colours = [(i, R.COLOURS[n]) for i, n in enumerate(cut["names"]) if n in R.COLOURS and n not in props]
    for i, c in [*colours, (PROP_READ, R.PROP_COLOUR)]:
        m = ((0.45 * rgb + 0.55 * np.array(c, np.float32)).astype(np.uint8) == over).all(axis=2)
        out[m] = i
        hits += m
    bare = ((rgb.astype(np.float32) * 0.35).astype(np.uint8) == over).all(axis=2) & (hits == 0)
    out[bare] = R.BACKGROUND
    read = (hits == 1) | bare
    character = labels != R.BACKGROUND
    if not character.any() or (read & character).sum() < OVERLAY_SURE * character.sum():
        return None
    _, nearest = cv2.distanceTransformWithLabels(np.where(read, 0, 255).astype(np.uint8), cv2.DIST_L2,
                                                 5, labelType=cv2.DIST_LABEL_PIXEL)
    of = np.zeros(int(nearest.max()) + 1, np.uint8)
    of[nearest[read]] = out[read]
    return of[nearest]


def _label_map(blob: bytes | None) -> np.ndarray | None:
    if not blob:
        return None
    try:
        m = np.array(Image.open(io.BytesIO(blob)))
    except (OSError, ValueError):
        return None
    return m[..., 0] if m.ndim == 3 else m


def original_labels(root: str, get, cut: dict, labels: np.ndarray,
                    rgba: np.ndarray) -> np.ndarray | None:
    """The cut's own label map, before the author's touch-ups: `labels.cut.png`, which the cut writes
    beside the `labels.png` 💾 Keep rewrites; for a cut made before it did, read back off the cut's
    `overlay.png` (`from_overlay`: drawn over `source.png` for a frame whose background was taken off,
    else over the frame on grey, as the cut saw them). None when neither reads at the frame's size:
    every touch-up is then taken as the cut's own."""
    got = _label_map(get(f"{root}/labels.cut.png"))
    if got is not None:
        return got if got.shape == labels.shape else None
    over = get(f"{root}/overlay.png")
    if not over:
        return None
    try:
        over = np.array(Image.open(io.BytesIO(over)).convert("RGB"))
        if cut.get("matte"):
            src = get(f"{root}/source.png")
            pic = np.array(Image.open(io.BytesIO(src)).convert("RGB")) if src else None
        else:
            pic = R.composite_grey(rgba)
    except (OSError, ValueError):
        return None
    if pic is None or over.shape != pic.shape or over.shape[:2] != labels.shape:
        return None
    return from_overlay(over, pic, cut, labels)


def from_other_cut(job: str, names: list[str], v: dict, project_prefix: str, get) -> dict:
    """Parts `names` made from another frame's kept cut (per-part frames): read off that frame by
    their matrices at its scale and origin, made whole among that cut's own parts. Its props are
    drawn into their hosts (the rig's props are the main cut's)."""
    root = f"{project_prefix}/rig-from-frame/{job}"
    try:
        cut, rgba, labels, track = _cut_files(root, get)
    except ValueError:
        raise ValueError(f"The cut {', '.join(names)} is taken from is gone: pick its frame again.")
    missing = [n for n in names if n not in cut["names"]]
    if missing:
        raise ValueError(f"The frame {', '.join(missing)} is taken from has no such part.")
    cut = dict(cut, props=[dict(p, take=False) for p in cut.get("props") or []])
    src = v["sources"][names[0]]
    vv = dict(v, matrices={n: v["matrices"][n] for n in names}, scale=src["scale"],
              origin=src["origin"])
    others = frozenset(n for n in cut["names"] if n not in names)
    made = make_parts(rgba, labels, cut, track, vv, elsewhere=others,
                      original=original_labels(root, get, cut, labels, rgba))
    frame = (cut.get("clip") or {}).get("frame")
    for n in made["report"]:
        made["report"][n]["from"] = {"job": job, "frame": frame}
    return made


def build(v: dict, *, project_prefix: str, get) -> tuple[dict, dict]:
    """Every part as `v` places it, those taken from other frames too, CPU-filled (`make_parts`),
    and the cut. The GPU redraw starts from these canvases, and `run` packs them."""
    root = f"{project_prefix}/rig-from-frame/{v['job']}"
    cut, rgba, labels, track = _cut_files(root, get)
    sourced = v["sources"]
    made = make_parts(rgba, labels, cut, track, v, elsewhere=frozenset(sourced),
                      original=original_labels(root, get, cut, labels, rgba))
    for sjob in sorted({s["job"] for s in sourced.values()}):
        theirs = from_other_cut(sjob, [n for n, s in sourced.items() if s["job"] == sjob], v,
                                project_prefix, get)
        for k in ("images", "known", "seen", "rim", "report", "hides", "covers"):
            made[k].update(theirs[k])
    if not made["images"]:
        raise ValueError("No part of the cut is in the frame.")
    return made, cut


def _rgba(blob: bytes | None) -> np.ndarray | None:
    if not blob:
        return None
    try:
        return np.array(Image.open(io.BytesIO(blob)).convert("RGBA"))
    except (OSError, ValueError):
        return None


# A redraw belongs to the canvas made now when the two differ only by rounding: its alpha in at most
# this share of the pixels by more than ALPHA_STEP, the frame's own pixels by at most OWN_MEAN on
# average. A re-cut, a dragged joint, another frame for the part or another module set move the
# canvas far past these.
STALE_SHARE = 0.001
ALPHA_STEP = 2
OWN_MEAN = 1.0
# …and when the pixels it covers are the ones it covered: no more than this many (or this share) of
# today's made pixels were the frame's own, or outside it, when it was redrawn. A brush touch-up moving
# a patch between the part and the one over it changes which pixels are made, not the alpha.
MADE_SLIVER_PX = 16
MADE_SLIVER = 0.01


def _mask(blob: bytes | None) -> np.ndarray | None:
    if not blob:
        return None
    try:
        m = np.array(Image.open(io.BytesIO(blob)))
    except (OSError, ValueError):
        return None
    return (m[..., 0] if m.ndim == 3 else m) > 127


def redraw_problem(img: np.ndarray, known: np.ndarray, before: np.ndarray | None,
                   after: np.ndarray | None, old_made: np.ndarray | None,
                   rim: np.ndarray | None = None) -> str:
    """Why the GPU redraw (`after`, made on the canvas `before`, where it redrew `old_made`) cannot be
    put on the part's canvas made now (`img`, the frame's own pixels `known`, its `rim` never
    redrawn), or "" when it can."""
    if before is None or after is None or old_made is None:
        return "missing"
    if before.shape != img.shape or after.shape != img.shape or old_made.shape != img.shape[:2]:
        return "stale"
    made_now = (img[..., 3] > 0) & ~known
    if rim is not None:
        made_now &= ~rim
    if int((made_now & ~old_made).sum()) > max(MADE_SLIVER_PX, MADE_SLIVER * int(made_now.sum())):
        return "stale"
    da = np.abs(before[..., 3].astype(np.int16) - img[..., 3])
    if (da > ALPHA_STEP).mean() > STALE_SHARE:
        return "stale"
    if known.any():
        own = np.abs(before[..., :3].astype(np.int16) - img[..., :3])[known]
        if float(own.mean()) > OWN_MEAN:
            return "stale"
    return ""


def redrawn(img: np.ndarray, known: np.ndarray, after: np.ndarray, old_made: np.ndarray,
            before: np.ndarray) -> np.ndarray:
    """The part's canvas with what it covers taken from the redraw where the redraw covered it too,
    and the frame's own pixels the redraw blended it into (`before`, the canvas it was made on: within
    REDRAW_REACH of them, where it changed them): the silhouette (alpha), the own pixels farther off
    and a sliver made only now stay the canvas's."""
    out = img.copy()
    made = (img[..., 3] > 0) & ~known & old_made
    out[made, :3] = after[made, :3]
    near = cv2.distanceTransform((~old_made).astype(np.uint8), cv2.DIST_L2,
                                 cv2.DIST_MASK_PRECISE) <= REDRAW_REACH
    blend = near & known & (img[..., 3] > 0) & (after[..., :3] != before[..., :3]).any(axis=2)
    out[blend, :3] = after[blend, :3]
    return out


def fill_quality(get, at: str) -> str:
    """The quality a redraw was made at (`rig_frame_fill`'s `fill.json`): `patch` for a patch fill
    (no GPU), else the GPU's; `standard` when it cannot be read."""
    try:
        doc = json.loads(get(f"{at}/fill.json") or b"{}")
    except ValueError:
        return "standard"
    return str(doc.get("quality") or "standard") if isinstance(doc, dict) else "standard"


def take_redraws(made: dict, v: dict, root: str, get) -> dict:
    """The GPU redraws the author took (`v["gpu"]`), each put on its part in place of the CPU fill
    when it was made on the canvas made now; else the part keeps the CPU fill and its report says
    why (`stale`: the cut, a joint, the part's frame or the module set changed since; `missing`:
    the redraw is gone or never finished). Returns the redraws taken, part → fill."""
    taken = {}
    for part, fid in sorted(v["gpu"].items()):
        img = made["images"].get(part)
        rep = made["report"].get(part)
        if img is None or rep is None:
            continue
        at = f"{root}/fill/{fid}/{part}"
        before, after = _rgba(get(f"{at}.cpu.png")), _rgba(get(f"{at}.gpu.png"))
        old_made = _mask(get(f"{at}.mask.png"))
        why = redraw_problem(img, made["known"][part], before, after, old_made, made["rim"][part])
        if why:
            rep["redraw"] = {"fill": fid, "taken": False, "why": why}
            continue
        made["images"][part] = redrawn(img, made["known"][part], after, old_made, before)
        rep["filled"] = "patch" if fill_quality(get, f"{root}/fill/{fid}") == "patch" else "gpu"
        rep["redraw"] = {"fill": fid, "taken": True}
        taken[part] = fid
    return taken


def run(payload: dict, *, project_prefix: str, get=None, put=None, write_page=None) -> dict:
    """The parts of a cut made whole, filled, turned to rest and packed into the project's sheet
    `<sheet>`; `parts.json` written beside the cut. ValueError for anything the author can fix."""
    v = validate(payload)
    if get is None or put is None:
        import storage

        get = get or storage.get
        put = put or storage.put
    if write_page is None:
        import video_to_clip

        write_page = video_to_clip.write_page
    started = time.perf_counter()
    root = f"{project_prefix}/rig-from-frame/{v['job']}"
    made, cut = build(v, project_prefix=project_prefix, get=get)
    taken = take_redraws(made, v, root, get)
    packed = pack_sheet(made["images"], v["scale"])
    tiles = {n: Image.fromarray(im) for n, im in made["images"].items()}
    trims = {n: (0, 0, int(im.shape[1]), int(im.shape[0])) for n, im in made["images"].items()}
    stamp = {"rig_from_frame": {"job": v["job"], "template": cut.get("template"),
                                "fill": v["fill"], **({"gpu": taken} if taken else {})}}

    # A sheet of that name is written again by the cut that made it, or, by 🔄 Update rig (`replace`),
    # when it is any cut's and still the version the launcher saw (`replace_etag`, null for none): the
    # launcher names the rig's sheet its bundle is not drawn from, and a sheet another update wrote
    # since may be the one that bundle has moved to.
    def ours(body: bytes, etag: str) -> bool:
        try:
            made = json.loads(body).get("rig_from_frame") or {}
        except ValueError:
            return False
        if made.get("job") == v["job"] and not v["replace"]:
            return True
        seen = (v["replace_etag"] or "").strip('"')
        return v["replace"] and bool(made.get("job")) and bool(seen) and seen == (etag or "").strip('"')

    page = write_page(0, v["sheet"], packed, tiles, trims, comment=COMMENT, tool="rigger",
                      extra=stamp, may_replace=ours)
    doc = {
        "version": 1,
        "job": v["job"],
        "sheet": v["sheet"],
        "manifestKey": page["manifest_key"],
        "pageKey": page["page_key"],
        "fill": v["fill"],
        "gpu": taken,
        "scale": v["scale"],
        "parts": made["report"],
        "seconds": round(time.perf_counter() - started, 2),
    }
    put(f"{root}/parts.json", json.dumps(doc, indent=1).encode(), "application/json")
    return doc
