"""The frame-to-rig cut (`rig_from_frame.py`, phase F1) on its fixture, with SAM stood in.

Run:  py test_rig_from_frame.py   (from services/atlas-tool)

The fixture (`fixtures/rig_from_frame/`, made by `tools/frame-to-rig/make_fixture.py`) is a drawn
half-body character with fixed joints and torch SAM 2.1 small's mask for every prompt. Here SAM
answers those masks, so the job runs end to end without its models: the prompts are the ones the
reference was made with; the partition gives every visible pixel exactly one part, front to back,
weighed against the joints, then the neck cut off the head and the torso by geometry
(below the jaw, above the shoulders, within its width; not prompted); the props are named by where they sit and the
hair cap on top of the head is not taken; a clip frame packed turned comes back upright; the job
refuses a sheet outside its project and a model that is not the pinned one, and writes its five
files under `rig-from-frame/<job>/`. A frame whose face the tracker lost (a hand over the chin,
sunglasses) is cut all the same, its head stood in from the pose's head points, but the head is
never cut from it (each of these guards proven live by a planted mutant). ONNX against torch is
`test_rig_from_frame_parity.py`.
"""
from __future__ import annotations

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
QUIET = [False]


def check(label: str, cond: bool, detail: str = "") -> bool:
    if not QUIET[0]:
        print(f"{'ok  ' if cond else 'FAIL'} {label}{'' if cond else '  ' + detail}")
        if not cond:
            FAILED.append(label)
    return bool(cond)


rgba = np.array(Image.open(FIX / "frame.png").convert("RGBA"))
H, W = rgba.shape[:2]
track = json.loads((FIX / "track.json").read_text(encoding="utf8"))
slots = json.loads((FIX / "slots.json").read_text(encoding="utf8"))
stored = json.loads((FIX / "prompts.json").read_text(encoding="utf8"))
ref = json.loads((FIX / "reference.json").read_text(encoding="utf8"))
bits = np.array(Image.open(FIX / "reference.png")).astype(np.int64)
ref_labels = np.array(Image.open(FIX / "labels.png"))
drawn = np.array(Image.open(FIX / "accessories.png")) > 0
vis = rgba[..., 3] > 127


def key(pos, neg, box) -> tuple:
    return tuple(round(float(v), 3) for v in [*np.ravel(pos), -1, *np.ravel(neg), -2, *box])


MASK = {key(p["pos"], p["neg"], p["box"]): (bits >> k) & 1 for k, p in enumerate(stored)}
# A part's prompt whose negatives or box moved with the face (a stand-in face: the torso's box
# reaches its nape) is answered by its points along the part.
BY_POINTS = {key(p["pos"], [], []): (bits >> k) & 1 for k, p in enumerate(stored)
             if not p["name"].startswith("prop:")}
SURE = float(ref["mask_logit"])


class StubSam:
    """SAM as the reference recorded it, as sure of each mask as SAM is of a drawn part (a prompt
    for the same points with other negatives or another box answered as it); any other prompt (the
    props step's) grows to the drawn prop it points into, inside its box."""

    def __init__(self):
        self.calls = []

    def embed(self, rgb):
        return R.Embedding(None, None, None, rgb.shape[:2])

    def logits(self, e, pos, neg, box):
        self.calls.append((pos, neg, box))
        m = MASK.get(key(pos, neg, box))
        if m is None:
            m = BY_POINTS.get(key(pos, [], []))
        if m is None:
            m = np.zeros((H, W), np.int64)
            x0, y0, x1, y1 = (int(v) for v in box)
            m[y0:y1 + 1, x0:x1 + 1] = drawn[y0:y1 + 1, x0:x1 + 1]
        return np.where(m > 0, SURE, -SURE).astype(np.float32)


# --- the prompts the reference was made with ------------------------------------------------------

j = R.joints_of(track, W, H)


def _far(frame: dict, where: str) -> bool:
    bad = json.loads(json.dumps(frame))
    lm = bad[where]["landmarks"]
    lm[0] = [1e7, -1e7, *lm[0][2:]]
    try:
        R.joints_of(bad, W, H)
    except ValueError:
        return True
    return False


check("a body tracked far outside the picture is refused (its outline would size to it)",
      _far(track, "pose"))
_far_face = json.loads(json.dumps(track))
_far_face["face"]["landmarks"][0] = [1e7, -1e7]
check("a face tracked far outside the picture is not read: the frame is cut with its stand-in",
      not _far(track, "face") and not R.joints_of(_far_face, W, H)["face_tracked"]
      and R.joints_of(track, W, H)["face_tracked"])
_legs = json.loads(json.dumps(track))
for _i in range(R.POSE_USED, 33):
    _legs["pose"]["landmarks"][_i] = [0.5, 6.0, *_legs["pose"]["landmarks"][_i][2:]]
try:
    R.joints_of(_legs, W, H)
    _legs_ok = True
except ValueError:
    _legs_ok = False
check("legs guessed far below a half-body picture do not refuse the frame (the cut never reads "
      "them)", _legs_ok)
parts = [p for p in R.cut_parts(slots) if p != "neck"]
prm = R.prompts(j, (H, W), parts)
same = all(key(*prm[p["name"]]) == key(p["pos"], p["neg"], p["box"])
           for p in stored if not p["name"].startswith("prop:"))
check("the job's prompts are the ones the reference was made with", same,
      "prompts() changed: remake the fixture (tools/frame-to-rig/make_fixture.py)")
check("every part the template has is prompted but the neck (cut by geometry)",
      sorted(prm) == sorted(parts) and "neck" in slots and "neck" not in prm, str(sorted(prm)))
check("an arm is prompted along its bone and kept off its neighbours",
      len(prm["upper_arm_l"][0]) == 3 and len(prm["upper_arm_l"][1]) == 3
      and all(prm["upper_arm_l"][2][0] <= x <= prm["upper_arm_l"][2][2] for x, _ in prm["upper_arm_l"][0]))
_sh_w = float(np.linalg.norm(j["shoulder_l"] - j["shoulder_r"]))
_box = prm["upper_arm_l"][2]
_reach = min(min(j["shoulder_l"][0], j["elbow_l"][0]) - _box[0], _box[2] - max(j["shoulder_l"][0], j["elbow_l"][0]))
check("an arm's box takes in its widest sleeve (SAM keeps inside its box: a tight one cut a baggy "
      "sleeve square)", _reach >= 0.29 * _sh_w or _box[0] <= 0 or _box[2] >= W - 1,
      f"{_reach:.0f} px past its joints of a {_sh_w:.0f} px shoulder width")
check("front to back follows the template's draw order (the `_r` arm over the `_l`, the head over "
      "the torso)", R.front_to_back(slots, parts) == ref["names"], str(R.front_to_back(slots, parts)))

# --- the cut, end to end with SAM stood in -------------------------------------------------------

sam = StubSam()
res = R.cut(rgba, track, slots, sam=sam, seg=None)
lab = res["labels"]
# The reference is the partition of torch's masks; the cut is that with the neck split off.
ref_masks = {n: ref_labels == i for i, n in enumerate(ref["names"])}
neck_ref = R.split_neck(ref_masks, j)
exp_names = R.front_to_back(slots, [*ref["names"], "neck"])
exp = np.full((H, W), R.BACKGROUND, np.uint8)
for i, n in enumerate(exp_names):
    exp[neck_ref if n == "neck" else ref_masks[n] & ~neck_ref] = i
R.despeck(exp, len(exp_names), int(vis.sum()))
check("the cut's parts are the reference's and the neck, in the draw order",
      res["names"] == exp_names, str(res["names"]))
check("the cut equals the partition of torch's masks, the neck split off it, its slivers joined to "
      "their neighbours", np.array_equal(lab, exp),
      f"{int((lab != exp).sum())} px differ")
top, base, r_neck = R.neck_axis(j)
ab = base - top
ys_n, xs_n = np.nonzero(lab == exp_names.index("neck"))
t_n = ((xs_n - top[0]) * ab[0] + (ys_n - top[1]) * ab[1]) / float(ab @ ab)
face_hull = np.zeros((H, W), np.uint8)
cv2.fillPoly(face_hull, [cv2.convexHull(j["face"].astype(np.float32)).astype(np.int32)], 1)
from_parts = set(np.unique(ref_labels[lab == exp_names.index("neck")]).tolist())
check("the neck is the head's and the torso's skin below the jaw and above the shoulders",
      xs_n.size >= R.MIN_NECK_PX and from_parts <= {ref["names"].index("head"), ref["names"].index("torso")}
      and not face_hull[ys_n, xs_n].any() and float(t_n.max()) <= 1.0 + 1e-6,
      f"{xs_n.size} px from {from_parts}, t up to {float(t_n.max()) if t_n.size else None}")
tiny = {n: m.copy() for n, m in ref_masks.items()}
tiny["head"] &= ~cv2.dilate(neck_ref.astype(np.uint8), np.ones((9, 9), np.uint8)).astype(bool)
tiny["torso"] &= ~cv2.dilate(neck_ref.astype(np.uint8), np.ones((9, 9), np.uint8)).astype(bool)
check("no neck showing, none is cut (the head and the torso keep their pixels)",
      not R.split_neck(tiny, j).any())
check("every visible pixel is in exactly one part, nothing outside the character",
      bool(((lab != R.BACKGROUND) == vis).all()))
check("the partition's account (what no mask claimed, the face given to the head, the specks moved) "
      "is the reference's", res["report"]["stats"] == ref["stats"],
      f"{res['report']['stats']} vs {ref['stats']}")
check("no part is left out", not res["report"]["not_cut"], str(res["report"]["not_cut"]))

# --- props --------------------------------------------------------------------------------------

real_accessories = R.accessories
R.accessories = lambda rgb, seg: drawn.astype(np.float32)
try:
    res_p = R.cut(rgba, track, slots, sam=StubSam(), seg=object())
finally:
    R.accessories = real_accessories
props = {p["name"]: p for p in res_p["report"]["props"]}
check("the glasses ride the head (its image carries the eyes), drawn before the front hair",
      props.get("prop_glasses", {}).get("bone") == "head"
      and props["prop_glasses"].get("before") == "hair_front", str(props.get("prop_glasses")))
check("the chain rides the chest, drawn over the neck (and under the chin)",
      props.get("prop_chain", {}).get("bone") == "chest" and props["prop_chain"].get("after") == "neck")
check("the watch rides its forearm, drawn after that arm's last finger",
      props.get("prop_wrist_r", {}).get("bone") == "lower_arm_r"
      and props["prop_wrist_r"].get("after") == "thumb_3_r", str(props.get("prop_wrist_r")))
check("the earring rides the head", props.get("prop_earring_l", {}).get("bone") == "head")
check("the hair cap on top of the head is not taken",
      any(r["why"] == "on top of the head" for r in res_p["report"]["rejected"])
      and all(n.startswith("prop_") for n in props), str(res_p["report"]["rejected"]))
lp = res_p["labels"]
gi = res_p["names"].index("prop_glasses")
lens = drawn[95:130, 210:310]
check("a prop is cut out of the part under it",
      props["prop_glasses"]["from"].get("head", 0) > 0 and bool((lp[95:130, 210:310][lens] == gi).all()))
check("each pixel is counted once: in a part or in the prop cut out of it",
      sum(p["px"] for p in res_p["report"]["parts"]) + sum(p["px"] for p in props.values())
      == int(vis.sum()))
check("props start ticked and riding their bone",
      all(p["take"] and p["motion"] == "rides" for p in props.values()))

# --- naming by joints on made-up pieces ----------------------------------------------------------


def blob(cx, cy, r) -> np.ndarray:
    yy, xx = np.mgrid[0:H, 0:W]
    return (xx - cx) ** 2 + (yy - cy) ** 2 <= r * r


F = j["face"]
check("a piece on the eyes is glasses", (R.classify(blob(*F[33], 6), j, slots) or {}).get("name") == "prop_glasses")
check("a big piece above the forehead is nobody's (hair or a hat)",
      R.classify(blob(F[10][0], F[10][1] - 30, 30), j, slots) is None)
waving = dict(j, hands={**j["hands"], "r": {"pts": j["hands"]["r"]["pts"] + (F[10] - [0, 60] - j["hands"]["r"]["pts"][0])}})
check("a big piece above the forehead by a hand raised over the head is still nobody's",
      R.classify(blob(F[10][0], F[10][1] - 60, 30), waving, slots) is None)
ring = j["hands"]["l"]["pts"][6]
check("a small piece on a finger is a ring on that hand",
      (R.classify(blob(*ring, 3), j, slots) or {}).get("name") == "prop_ring_l")
check("an arm's tail is its last finger slot", R.arm_tail(slots, "l") == "thumb_3_l")

# --- the frame from its sheet ------------------------------------------------------------------

frame_im = Image.fromarray(rgba)
bbox = frame_im.getbbox()
trimmed = frame_im.crop(bbox)
page = Image.new("RGBA", (700, 700), (9, 9, 9, 255))
page.paste(trimmed.transpose(Image.Transpose.ROTATE_270), (40, 30))
region = {"x": 40, "y": 30, "w": trimmed.width, "h": trimmed.height, "rotated": True,
          "offX": bbox[0], "offY": bbox[1]}
back = R.frame_from_page(page, region, (W, H))
check("a frame packed turned comes back upright, at its untrimmed place", np.array_equal(back, rgba))
page2 = Image.new("RGBA", (700, 700), (9, 9, 9, 255))
page2.paste(trimmed, (5, 7))
back2 = R.frame_from_page(page2, {"x": 5, "y": 7, "w": trimmed.width, "h": trimmed.height,
                                  "offX": bbox[0], "offY": bbox[1]}, (W, H))
check("a frame packed upright comes back at its untrimmed place", np.array_equal(back2, rgba))

# --- the job's input ---------------------------------------------------------------------------

PREFIX = "acme/game1"
good = {"job": "f2r-test-01", "frame": {"pageKey": f"{PREFIX}/sheets/x/x.png", "region": region,
                                        "canvas": [W, H]},
        "track": track, "template": {"id": "half-body", "slots": slots}}


def refused(p: dict) -> bool:
    try:
        R.validate(p, PREFIX)
    except ValueError:
        return True
    return False


check("a well-formed request is taken", not refused(good))
check("a sheet outside the project is refused",
      refused({**good, "frame": {**good["frame"], "pageKey": "other/game/sheets/x.png"}})
      and refused({**good, "frame": {**good["frame"], "pageKey": f"{PREFIX}/../x/sheets/x.png"}}))
check("a bad job id is refused", refused({**good, "job": "../x"}) and refused({**good, "job": "A"}))
check("a canvas past 4096 is refused", refused({**good, "frame": {**good["frame"], "canvas": [5000, 10]}}))
try:
    R.cut(rgba, track, [s for s in slots if not s.startswith("upper_arm")], sam=StubSam())
    check("a template without the Half body parts is refused", False)
except ValueError as e:
    check("a template without the Half body parts is refused", "upper_arm" in str(e))

# --- a frame whose face the tracker lost (a hand over the chin, sunglasses) -----------------------

# Its pose's head points where a tracker puts them on this face (the fixture's eyes and mouth all
# lie at one point): the nose, each eye's corners and middle, the mouth's corners; the ears as
# they are.
HEAD_POSE = {0: (1,), 1: (362,), 2: (386, 374), 3: (263,), 4: (133,), 5: (159, 145), 6: (33,),
             9: (291,), 10: (61,)}
faceless = json.loads(json.dumps(track))
for _k, _idx in HEAD_POSE.items():
    _q = j["face"][list(_idx)].mean(axis=0)
    faceless["pose"]["landmarks"][_k] = [_q[0] / W, _q[1] / H,
                                         *faceless["pose"]["landmarks"][_k][2:]]
faceless["face"] = None
# The stand-in covers the face it stands for at least this much (IoU of their outlines); the arms
# and hands a faceless frame gives are its tracked cut's at least ARMS_IOU.
STAND_IN_IOU = 0.6
ARMS_IOU = 0.95


def hull_of(pts) -> np.ndarray:
    m = np.zeros((H, W), np.uint8)
    cv2.fillPoly(m, [cv2.convexHull(np.asarray(pts, np.float32)).astype(np.int32)], 1)
    return m.astype(bool)


def g_stand_in() -> bool:
    js = R.joints_of(faceless, W, H)
    a, b = hull_of(j["face"]), hull_of(js["face"])
    iou = float((a & b).sum() / (a | b).sum())
    glasses = (R.classify(blob(*js["face"][33], 6), js, slots) or {}).get("name") == "prop_glasses"
    return check("a frame with no face tracked has its head stood in from the pose's head points: "
                 f"the face's outline (IoU ≥ {STAND_IN_IOU}), its eyes where glasses sit",
                 not js["face_tracked"] and js["face"].shape == (R.FACE_POINTS, 2)
                 and iou >= STAND_IN_IOU and glasses, f"IoU {iou:.2f}, glasses {glasses}")


def g_faceless_cut() -> bool:
    label = ("a frame with no face tracked is cut all the same: every part (the neck too), every "
             f"visible pixel in one, its arms and hands its tracked cut's (IoU ≥ {ARMS_IOU})")
    try:
        got = R.cut(rgba, faceless, slots, sam=StubSam(), seg=None)
    except ValueError as e:
        return check(label, False, str(e))
    lf = got["labels"]
    ious = {}
    for n in got["names"]:
        if "_arm_" in n or n.startswith("hand_"):
            a, b = lf == got["names"].index(n), lab == res["names"].index(n)
            ious[n] = round(float((a & b).sum() / max(1, (a | b).sum())), 3)
    return check(label, got["names"] == res["names"] and bool(((lf != R.BACKGROUND) == vis).all())
                 and len(ious) == 6 and min(ious.values()) >= ARMS_IOU, str(ious))


def g_head_needs_face() -> bool:
    try:
        R.need_face(R.joints_of(faceless, W, H), 7)
        said = ""
    except ValueError as e:
        said = str(e)
    try:
        R.need_face(j, 7)
        tracked_ok = True
    except ValueError:
        tracked_ok = False
    return check("…but the head is never cut from it: refused naming the head, the frame and how "
                 "to pick another (a frame with its face tracked gives it)",
                 "head" in said and "frame 7" in said and "frame chip" in said and tracked_ok, said)


def g_no_slivers() -> bool:
    """What the props and the neck leave of a part (the skin between a chain's links) and a prop's
    crumbs join their neighbours: no part or prop keeps a piece but its biggest under a speck."""
    R.accessories = lambda rgb, seg: drawn.astype(np.float32)
    try:
        got = R.cut(rgba, track, slots, sam=StubSam(), seg=object())
    finally:
        R.accessories = real_accessories
    small = max(R.SPECK_PX, int(R.SPECK * int(vis.sum())))
    left = {}
    for i, n in enumerate(got["names"]):
        _, _, st, _ = cv2.connectedComponentsWithStats((got["labels"] == i).astype(np.uint8), connectivity=8)
        areas = sorted(st[1:, cv2.CC_STAT_AREA].tolist(), reverse=True)
        if any(a < small for a in areas[1:]):
            left[n] = [a for a in areas[1:] if a < small]
    return check("what the props and the neck leave of a part, and a prop's crumbs, join their "
                 "neighbours", not left and got["report"]["despecked_px"] > 0, str(left))


FACE_GUARDS = {"stand_in": g_stand_in, "faceless_cut": g_faceless_cut, "head": g_head_needs_face,
               "slivers": g_no_slivers}
for _g in FACE_GUARDS.values():
    _g()

_joints = R.joints_of


def _face_required(frame, w, h, legs=False):
    out = _joints(frame, w, h, legs)
    if not out["face_tracked"]:
        raise ValueError("The frame has no face tracked: pick another frame.")
    return out


def mutant(label: str, attr: str, fake, guard: str) -> None:
    real = getattr(R, attr)
    setattr(R, attr, fake)
    QUIET[0] = True
    try:
        red = not FACE_GUARDS[guard]()
    except Exception:  # noqa: BLE001 — a mutant that breaks the cut is caught too
        red = True
    finally:
        QUIET[0] = False
        setattr(R, attr, real)
    check(f"mutant caught by {guard}: {label}", red)


mutant("the face required of every frame cut", "joints_of", _face_required, "faceless_cut")
mutant("the stand-in a point on the nose", "stand_in_face",
       lambda P, sh_w: np.repeat(np.array([P[0][:2]], float), R.FACE_POINTS, 0), "stand_in")
mutant("the head cut from a frame with no face", "need_face", lambda jj, frame: None, "head")
mutant("slivers left where the props cut them", "despeck", lambda labels, count, visible_px: 0, "slivers")

# --- the models ----------------------------------------------------------------------------------

check("every model is pinned by SHA-256 and size",
      all(len(sha) == 64 and size > 0 for _, sha, size in R.MODELS.values()))
with tempfile.TemporaryDirectory() as tmp:
    import os

    os.environ.pop("RIG_FROM_FRAME_MODELS", None)
    os.environ["ATLAS_STAGING"] = tmp
    real = dict(R.MODELS)
    body = b"not the model"
    import hashlib

    R.MODELS["decoder"] = ("d.onnx", hashlib.sha256(body).hexdigest(), len(body))
    asked = []
    got = R.model_file("decoder", fetch=lambda k: asked.append(k) or body)
    check("a model is fetched once from R2 under its hash and kept",
          got.read_bytes() == body and asked == [f"{R.MODEL_PREFIX}/{R.MODELS['decoder'][1][:12]}/d.onnx"]
          and R.model_file("decoder", fetch=lambda k: asked.append(k)) == got and len(asked) == 1)
    R.MODELS["decoder"] = ("e.onnx", "0" * 64, len(body))
    try:
        R.model_file("decoder", fetch=lambda k: body)
        check("a model that is not the pinned one is refused and dropped", False)
    except RuntimeError:
        check("a model that is not the pinned one is refused and dropped",
              not any(Path(tmp).rglob("e.onnx")))
    R.MODELS.clear()
    R.MODELS.update(real)

# --- SAM's plumbing ----------------------------------------------------------------------------


class Rec:
    def __init__(self, outs):
        self.outs, self.fed = outs, None

    def run(self, _names, feed):
        self.fed = feed
        return self.outs

    def get_inputs(self):
        return [type("I", (), {"name": "input_29"})()]


enc = Rec([np.zeros(1), np.zeros(1), np.zeros(1)])
low = np.full((256, 256), -5.0, np.float32)
low[:128] = 5.0
dec = Rec([low[None, None, None], np.zeros((1, 1, 1))])
s = R.Sam(enc, dec)
img = np.zeros((300, 600, 3), np.uint8)
img[:, :, 0] = 255
e = s.embed(img)
px = enc.fed["pixel_values"]
check("the encoder sees the picture at 1024², ImageNet-normalised, channels first",
      px.shape == (1, 3, 1024, 1024) and abs(float(px[0, 0, 5, 5]) - (1 - 0.485) / 0.229) < 1e-4
      and abs(float(px[0, 1, 5, 5]) - (0 - 0.456) / 0.224) < 1e-4)
out = s.logits(e, [[300, 150]], [[60, 30]], [0, 0, 599, 299])
fed = dec.fed
check("prompts are scaled into the 1024 picture, labels 1 in / 0 out, the box as two corners",
      np.allclose(fed["points"][0, 0], [[512, 512], [102.4, 102.4]])
      and fed["labels"].dtype == np.int64 and fed["labels"].tolist() == [[[1, 0]]]
      and np.allclose(fed["boxes"][0, 0], [0, 0, 599 * 1024 / 600, 299 * 1024 / 300]))
check("the mask's logits come back at the picture's size",
      out.shape == (300, 600) and out[10, 10] > 0 and out[290, 10] < 0)
z = np.zeros((1, 256, 256, 6), np.float32)
z[..., R.ACCESSORY] = 8.0
seg = Rec([z])
conf = R.accessories(img, seg)
x = seg.fed["input_29"]
check("the segmenter sees 256², in [-1, 1], and its logits are soft-maxed",
      x.shape == (1, 256, 256, 3) and abs(float(x[0, 3, 3, 0]) - 1.0) < 1e-5
      and abs(float(x[0, 3, 3, 1]) + 1.0) < 1e-5 and conf.shape == (300, 600)
      and abs(float(conf.mean()) - np.exp(8) / (np.exp(8) + 5)) < 1e-4)

# --- the job writes its five files --------------------------------------------------------------

store: dict[str, bytes] = {}
buf = io.BytesIO()
page.save(buf, "PNG")
R.accessories = lambda rgb, seg: drawn.astype(np.float32)
try:
    doc = R.run(good, project_prefix=PREFIX,
                get=lambda k: buf.getvalue() if k == good["frame"]["pageKey"] else None,
                put=lambda k, b, ct=None: store.__setitem__(k, b), sam=StubSam(), seg=object())
finally:
    R.accessories = real_accessories
root = f"{PREFIX}/rig-from-frame/f2r-test-01"
check("the job writes frame, joints, labels (and the same map as cut), overlay and cut.json under "
      "rig-from-frame/<job>/",
      sorted(store) == sorted(f"{root}/{n}" for n in ("frame.png", "track.json", "labels.png",
                                                      "labels.cut.png", "overlay.png", "cut.json"))
      and store[f"{root}/labels.cut.png"] == store[f"{root}/labels.png"])
saved = json.loads(store[f"{root}/cut.json"])
lab_saved = np.array(Image.open(io.BytesIO(store[f"{root}/labels.png"])))
# A cut made before `labels.cut.png` has its own map read back off its overlay.
over = np.array(Image.open(io.BytesIO(store[f"{root}/overlay.png"])).convert("RGB"))
back = P.from_overlay(over, R.composite_grey(rgba), saved, lab_saved)
n_parts = sum(1 for n in saved["names"] if n not in {p["name"] for p in saved.get("props") or []})
part_px, prop_px = (lab_saved < n_parts), (lab_saved >= n_parts) & (lab_saved != 255)
check("a cut's own label map reads back off its overlay: each part's pixels as cut but a few on a "
      "rim, a prop's as a prop, the rest as no part",
      back is not None and back.shape == lab_saved.shape and prop_px.any()
      and float((back[part_px] == lab_saved[part_px]).mean()) > 0.97
      and float((back[prop_px] == P.PROP_READ).mean()) > 0.9
      and float((back[lab_saved == 255] == 255).mean()) > 0.99,
      None if back is None else (float((back[part_px] == lab_saved[part_px]).mean()),
                                 float((back[prop_px] == P.PROP_READ).mean())))
check("an overlay that is not of this picture is not read",
      P.from_overlay(over, 255 - R.composite_grey(rgba), saved, lab_saved) is None)
check("labels.png indexes cut.json's names, background 255",
      saved["names"][: len(exp_names)] == exp_names and saved["background"] == 255
      and int(lab_saved.max(initial=0)) == 255 and set(np.unique(lab_saved)) <= set(range(len(saved["names"]))) | {255})
check("cut.json says where the frame came from and that the neck is cut",
      saved["source"]["pageKey"] == good["frame"]["pageKey"] and saved["neck"] is True
      and saved["size"] == [W, H] and saved["template"] == "half-body")
check("the frame is stored with its alpha",
      np.array_equal(np.array(Image.open(io.BytesIO(store[f"{root}/frame.png"])).convert("RGBA")), rgba))

if FAILED:
    print(f"\n{len(FAILED)} failed")
    sys.exit(1)
print("\nall passed")
