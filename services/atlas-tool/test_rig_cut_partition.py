"""The frame-to-rig cut's partition (`rig_from_frame.partition`) rule by rule, on scenes built here.

Run:  py test_rig_cut_partition.py   (from services/atlas-tool)

The first automatic cut gave black-on-black clothes (a hoodie's sleeve on its body, one trouser leg)
to whatever SAM's box happened to hold: each part's mask stopped square at its prompt's box, the
front-most claim won every pixel, the seams were SAM's 256² grid, the face went to the hood and the
hand on the chin, and a glasses prop took the hair (`tools/frame-to-rig/eval_cut.py` measures it on
real frames). Each rule that replaced that is asserted here on a scene small enough to know the
answer, with SAM's masks stood in as sure (±8, as the real SAM is of a drawn part) or unsure:

- a mask's edge on its own prompt box is the box's: a baggy sleeve past it goes on as the joints say;
- SAM's sure claim beats the joints (a sleeve over the body's flank, past the arm's reach);
- where SAM is unsure, the seam follows the picture's edge, not SAM's grid;
- two parts SAM cannot tell apart (one sleeve) split at their joint, across the limb;
- a bone folded back along the next (a squat's thigh over its shin) keeps no more than its length;
- a pixel SAM surely gives one of two joined parts (a forearm drawn over its upper arm) stays its;
- the face is the head's, but for what a hand in front of it surely holds;
- specks and holes join their neighbours; a limb a part in front cuts in two keeps both pieces;
- past a shoulder, the body's side (the neck's slope, a collar) is the torso's, the deltoid the arm's;
- a glasses prop keeps to the eyes' band, never the hair;
- an arm's points keep off its own forearm folded across it, and its box takes in a baggy sleeve.

Every guard is proven live by a planted mutant: the step it guards broken, the guard must fail.
"""
from __future__ import annotations

import sys

import cv2
import numpy as np

import rig_from_frame as R

FAILED: list[str] = []
SURE = 8.0


def check(label: str, cond: bool, detail="") -> None:
    print(f"{'ok  ' if cond else 'FAIL'} {label}{'' if cond else '  ' + str(detail)}")
    if not cond:
        FAILED.append(label)


def face(cx: float, top: float, chin: float, half: float) -> np.ndarray:
    """A face mesh's 468 points round an oval, those the cut reads by index where a face has them."""
    t = np.linspace(0, 2 * np.pi, R.FACE_POINTS, endpoint=False)
    cy, ry = (top + chin) / 2, (chin - top) / 2
    F = np.stack([cx + half * np.sin(t), cy - ry * np.cos(t)], axis=1)
    eye_y = cy - 0.15 * ry
    for i, p in {10: (cx, top), 152: (cx, chin), 172: (cx - 0.8 * half, chin - 0.3 * ry),
                 397: (cx + 0.8 * half, chin - 0.3 * ry), 1: (cx, cy + 0.25 * ry), 168: (cx, eye_y),
                 33: (cx - 0.7 * half, eye_y), 133: (cx - 0.25 * half, eye_y),
                 159: (cx - 0.45 * half, eye_y - 4), 145: (cx - 0.45 * half, eye_y + 4),
                 263: (cx + 0.7 * half, eye_y), 362: (cx + 0.25 * half, eye_y),
                 386: (cx + 0.45 * half, eye_y - 4), 374: (cx + 0.45 * half, eye_y + 4)}.items():
        F[i] = p
    return F


def body(**at) -> dict:
    """A standing body's joints (shoulders 120 px apart), any of them moved by `at`."""
    pts = {"shoulder_l": (140, 150), "shoulder_r": (260, 150), "elbow_l": (135, 250),
           "elbow_r": (265, 250), "wrist_l": (130, 340), "wrist_r": (270, 340),
           "hip_l": (165, 380), "hip_r": (235, 380), "knee_l": (165, 480), "knee_r": (235, 480),
           "ankle_l": (165, 570), "ankle_r": (235, 570), "heel_l": (160, 585), "heel_r": (240, 585),
           "toe_l": (150, 590), "toe_r": (250, 590)}
    pts.update(at)
    j = {k: np.array(v, float) for k, v in pts.items()}
    j.update(hands={}, face=face(200, 40, 120, 35), face_tracked=True)
    j["pose"] = [(200.0, 80.0, 1.0)] * 33
    j["pose"][7], j["pose"][8] = (240.0, 80.0, 1.0), (160.0, 80.0, 1.0)
    return j


def capsule(shape, a, b, r: float) -> np.ndarray:
    m = np.zeros(shape, np.uint8)
    a, b = tuple(int(v) for v in a), tuple(int(v) for v in b)
    cv2.line(m, a, b, 1, thickness=int(2 * r))
    cv2.circle(m, a, int(r), 1, -1)
    cv2.circle(m, b, int(r), 1, -1)
    return m.astype(bool)


def sure(mask: np.ndarray) -> np.ndarray:
    return np.where(mask, SURE, -SURE).astype(np.float32)


def cut(shape, j: dict, order: list[str], logits: dict, alpha: np.ndarray, boxes=None, picture=None):
    """The partition of `logits` (front to back `order`), every box the whole picture unless given:
    the labels by name."""
    h, w = shape
    full = [0.0, 0.0, w - 1.0, h - 1.0]
    boxes = {n: (boxes or {}).get(n, full) for n in logits}
    if picture is None:
        picture = np.full((h, w, 3), 128, np.uint8)
    masks, _ = R.partition(logits, np.where(alpha, 255, 0).astype(np.uint8), order, j, boxes, picture)
    return masks


def share(masks: dict, part: str, where: np.ndarray) -> float:
    return float(masks[part][where].mean()) if where.any() else 0.0


def torso_hull(shape, j: dict) -> np.ndarray:
    m = np.zeros(shape, np.uint8)
    pts = [j["shoulder_l"], j["shoulder_r"], j["hip_r"], j["hip_l"]]
    cv2.fillPoly(m, [np.array(pts, np.int32)], 1)
    return m.astype(bool)


# --- the scenes -------------------------------------------------------------------------------------

S = (420, 400)


def g_box_edge() -> bool:
    """A baggy sleeve past its arm's tight box: SAM said no there only because its box ended."""
    j = body(elbow_l=(140, 260))
    sleeve = capsule(S, j["shoulder_l"], j["elbow_l"], 30)
    alpha = torso_hull(S, j) | sleeve
    tight = np.zeros(S, bool)
    tight[140:275, 125:156] = True
    masks = cut(S, j, ["upper_arm_l", "torso"],
                {"upper_arm_l": sure(tight & alpha), "torso": sure(alpha)}, alpha,
                boxes={"upper_arm_l": [125.0, 140.0, 155.0, 274.0]})
    past = np.zeros(S, bool)
    past[180:240, 121:124] = True
    return share(masks, "upper_arm_l", past & alpha) >= 0.95


def g_sure_beats_joints() -> bool:
    """A sleeve SAM surely draws over the body's flank, past the arm's reach, stays the arm's."""
    j = body(elbow_l=(140, 260))
    alpha = torso_hull(S, j) | capsule(S, j["shoulder_l"], j["elbow_l"], 14)
    sleeve = np.zeros(S, bool)
    sleeve[160:250, 140:186] = True
    masks = cut(S, j, ["upper_arm_l", "torso"],
                {"upper_arm_l": sure((capsule(S, j["shoulder_l"], j["elbow_l"], 14) | sleeve) & alpha),
                 "torso": sure(alpha & ~sleeve)}, alpha)
    flank = np.zeros(S, bool)
    flank[180:240, 178:185] = True
    return share(masks, "upper_arm_l", flank) >= 0.95


G = (500, 500)


def g_seam_on_edge() -> tuple[bool, float]:
    """Two parts SAM is unsure between (its logits cross at x = 251): the seam goes to the picture's
    edge 3 px away (x = 254), not SAM's crossing."""
    j = body(shoulder_l=(100, 100), shoulder_r=(400, 100), elbow_l=(240, 450), elbow_r=(262, 450))
    xs = np.arange(G[1], dtype=np.float32)
    t = np.clip(251.0 - xs, -3, 3)[None, :].repeat(G[0], 0)
    pic = np.full(G + (3,), 64, np.uint8)
    pic[:, 254:] = 192
    alpha = np.zeros(G, bool)
    alpha[360:460, 200:300] = True
    masks = cut(G, j, ["upper_arm_r", "upper_arm_l"], {"upper_arm_r": -t, "upper_arm_l": t}, alpha,
                picture=pic)
    seams = [int(np.argmax(masks["upper_arm_r"][y, 200:300])) + 200 for y in range(390, 431)]
    at = float(np.median(seams))
    return 253 <= at <= 255, at


def g_joint_across() -> bool:
    """One sleeve, SAM claiming all of it for both the upper arm and the forearm: cut at the elbow."""
    j = body(shoulder_l=(140, 100), elbow_l=(140, 210), wrist_l=(140, 320))
    arm = capsule(S, j["shoulder_l"], j["wrist_l"], 16)
    masks = cut(S, j, ["lower_arm_l", "upper_arm_l"],
                {"lower_arm_l": sure(arm), "upper_arm_l": sure(arm)}, arm)
    yy = np.mgrid[0:S[0], 0:S[1]][0]
    return (share(masks, "upper_arm_l", arm & (yy < 205)) >= 0.98
            and share(masks, "lower_arm_l", arm & (yy > 215)) >= 0.98)


def g_folded_length() -> bool:
    """A squat's thigh tracked folded back along its shin (the hip below the knee): one trouser leg
    SAM claims for both. The thigh keeps what lies along its own bone, nothing past its hip."""
    j = body(hip_l=(208, 250), knee_l=(200, 150), ankle_l=(200, 370), heel_l=(195, 385),
             toe_l=(185, 390))
    leg = capsule(S, (200, 140), (200, 380), 18)
    masks = cut(S, j, ["shin_l", "thigh_l"], {"shin_l": sure(leg), "thigh_l": sure(leg)}, leg)
    ys = np.nonzero(masks["thigh_l"])[0]
    reach = R.REACH["thigh"] * 120
    return ys.size >= 100 and float(ys.max()) <= 250 + reach


def g_sure_over_joint() -> bool:
    """A forearm drawn folded over its own upper arm: SAM surely gives it its pixels."""
    j = body(shoulder_l=(140, 150), elbow_l=(150, 300), wrist_l=(190, 170))
    upper = capsule(S, j["shoulder_l"], j["elbow_l"], 14)
    fore = capsule(S, j["elbow_l"], j["wrist_l"], 12)
    alpha = upper | fore
    masks = cut(S, j, ["lower_arm_l", "upper_arm_l"],
                {"lower_arm_l": sure(fore), "upper_arm_l": sure(upper & ~fore)}, alpha)
    return share(masks, "lower_arm_l", fore) >= 0.97


def g_face_first() -> bool:
    """The hood (the torso's mask) over the lower face and a hand at the chin: the face is the head's
    but for what the hand surely holds."""
    j = body()
    pts = np.array([(215 + 6 * np.cos(a), 112 + 6 * np.sin(a)) for a in np.linspace(0, 6.2, 21)])
    j["hands"] = {"r": {"pts": pts}}
    F = j["face"]
    oval = np.zeros(S, np.uint8)
    cv2.fillPoly(oval, [cv2.convexHull(F.astype(np.float32)).astype(np.int32)], 1)
    oval = oval.astype(bool)
    alpha = oval | torso_hull(S, j) | capsule(S, (200, 110), (200, 160), 20)
    yy = np.mgrid[0:S[0], 0:S[1]][0]
    hand = capsule(S, (215, 112), (215, 112), 7) & alpha
    masks = cut(S, j, ["hand_r", "head", "torso"],
                {"hand_r": sure(hand), "head": sure(oval & (yy < 88)),
                 "torso": sure(alpha & ~(oval & (yy < 88)))}, alpha)
    core = cv2.erode(oval.astype(np.uint8), np.ones((7, 7), np.uint8)).astype(bool)
    return (share(masks, "head", core & ~hand) >= 0.99
            and share(masks, "hand_r", cv2.erode(hand.astype(np.uint8), np.ones((3, 3), np.uint8)).astype(bool)) >= 0.95)


def g_specks() -> bool:
    """Single pixels SAM surely gives an arm, scattered over the body beside it, join the body."""
    j = body(elbow_l=(140, 260))
    arm = capsule(S, j["shoulder_l"], j["elbow_l"], 12)
    alpha = torso_hull(S, j) | arm
    rng = np.random.default_rng(7)
    specks = np.zeros(S, bool)
    specks[rng.integers(165, 250, 40), rng.integers(156, 159, 40)] = True
    masks = cut(S, j, ["upper_arm_l", "torso"],
                {"upper_arm_l": sure(arm | specks), "torso": sure(alpha)}, alpha)
    k, _ = cv2.connectedComponents(masks["upper_arm_l"].astype(np.uint8), connectivity=8)
    return k - 1 == 1


def g_split_kept() -> bool:
    """A forearm laid across a thigh cuts it in two: both pieces stay the thigh's."""
    j = body(hip_l=(100, 300), knee_l=(330, 300), elbow_l=(200, 200), wrist_l=(200, 400))
    thigh = capsule(S, j["hip_l"], j["knee_l"], 25)
    fore = np.zeros(S, bool)
    fore[200:400, 188:214] = True
    alpha = thigh | fore
    masks = cut(S, j, ["lower_arm_l", "thigh_l"],
                {"lower_arm_l": sure(fore), "thigh_l": sure(thigh & ~fore)}, alpha)
    xx = np.mgrid[0:S[0], 0:S[1]][1]
    return (share(masks, "thigh_l", thigh & ~fore & (xx < 180)) >= 0.97
            and share(masks, "thigh_l", thigh & ~fore & (xx > 222)) >= 0.97)


def g_root_reach() -> bool:
    """Neither mask sure: just past the left shoulder, the neck's side is the body's, the outer side
    (a deltoid's cap) the arm's."""
    j = body(elbow_l=(130, 260))
    alpha = np.ones(S, bool)
    zero = np.zeros(S, np.float32)
    masks = cut(S, j, ["upper_arm_l", "torso"], {"upper_arm_l": zero, "torso": zero}, alpha)
    # 18 px from the shoulder toward the neck (within the arm's 20 px reach, were it not halved
    # there), 13 px above the torso's outline (just past its 12 px reach).
    neck_side = np.zeros(S, bool)
    neck_side[133:136, 147:150] = True
    outer = np.zeros(S, bool)
    outer[143:147, 123:127] = True
    return share(masks, "torso", neck_side) >= 0.99 and share(masks, "upper_arm_l", outer) >= 0.99


def g_glasses_band() -> bool:
    """Lenses with the hair above them in one blob, SAM growing over the whole box: the glasses
    keep to the eyes' band."""
    j = body()
    F = j["face"]
    alpha = np.zeros(S, np.uint8)
    cv2.fillPoly(alpha, [cv2.convexHull(F.astype(np.float32)).astype(np.int32)], 255)
    alpha[20:45, 165:236] = 255
    blob = np.zeros(S, bool)
    for a, b in ((33, 133), (263, 362)):
        c = (F[a] + F[b]) / 2
        blob |= capsule(S, c, c, 11)
    blob |= capsule(S, (200, 25), (200, 74), 6)
    acc = (blob & (alpha > 0)).astype(np.float32)

    class GrowAll:
        def logits(self, e, pos, neg, box):
            return np.full(S, SURE, np.float32)

    props, meta, _ = R.find_props(acc, alpha, j, ["head", "hair_front"], GrowAll(), None)
    m = props.get("prop_glasses")
    yy = np.mgrid[0:S[0], 0:S[1]][0]
    # The face's top is at y 40, the band's at 54: a strand above that is hair.
    return m is not None and bool(m.any()) and not (m & (yy < 50)).any()


def g_arm_prompts() -> bool:
    """An arm folded with its forearm across its upper arm's lower half: the upper arm's points keep
    off the forearm; its box reaches PAD past its joints."""
    j = body(shoulder_l=(140, 150), elbow_l=(150, 300), wrist_l=(165, 170))
    prm = R.prompts(j, S, ["upper_arm_l", "lower_arm_l", "torso", "head"])
    pos = prm["upper_arm_l"][0]
    off = all(R._seg_dist(np.asarray(p, float), j["elbow_l"], j["wrist_l"]) > 0.1 * 120 for p in pos)
    box = prm["upper_arm_l"][2]
    wide = box[0] <= 140 - 0.29 * 120 and box[2] >= 150 + 0.29 * 120
    return off and wide


GUARDS = {
    "a mask's edge on its prompt box is the box's: the baggy sleeve past it is the arm's": g_box_edge,
    "SAM's sure claim beats the joints: a sleeve over the body's flank stays the arm's": g_sure_beats_joints,
    "where SAM is unsure the seam follows the picture's edge": lambda: g_seam_on_edge()[0],
    "one sleeve SAM cannot split is cut at its elbow": g_joint_across,
    "a thigh folded back along its shin keeps no more than its own length": g_folded_length,
    "a forearm SAM surely draws over its upper arm keeps its pixels": g_sure_over_joint,
    "the face is the head's but for what a hand in front surely holds": g_face_first,
    "specks SAM scatters join the part round them": g_specks,
    "a thigh a forearm cuts in two keeps both pieces": g_split_kept,
    "past a shoulder the neck's side is the torso's, the deltoid's cap the arm's": g_root_reach,
    "a glasses prop keeps to the eyes' band, never the hair": g_glasses_band,
    "an arm's points keep off its folded forearm, its box takes in a baggy sleeve": g_arm_prompts,
}


def run(only: str | None = None) -> dict[str, bool]:
    out = {}
    for label, g in GUARDS.items():
        if only is None or label == only:
            try:
                out[label] = bool(g())
            except Exception as e:  # noqa: BLE001 — a mutant may break a step outright
                print(f"     ({label}: {type(e).__name__}: {e})")
                out[label] = False
    return out


for label, ok in run().items():
    check(label, ok, f"seam at x = {g_seam_on_edge()[1]}" if "seam" in label else "")


# --- the mutants: each guard proven live ------------------------------------------------------------


def mutant(name: str, attr: str, fake, guard: str) -> None:
    real = getattr(R, attr)
    setattr(R, attr, fake)
    try:
        ok = run(guard)[guard]
    finally:
        setattr(R, attr, real)
    check(f"mutant: {name} fails '{guard}'", not ok)


labels = list(GUARDS)
mutant("a mask trusted to its box's edge", "box_trust", lambda box, shape, band: np.ones(shape, np.float32),
       labels[0])
mutant("the joints weighed twenty times", "GEO_WEIGHT", 20.0, labels[1])
mutant("the costs left unfiltered", "guided", lambda I, p, r, eps: p, labels[2])
mutant("no joint cuts", "joint_cuts", lambda label, names, j, trusted: None, labels[3])
mutant("a joint's line alone, its bones' lengths not weighed", "_seg_dists",
       lambda p, a, b: np.zeros(len(p)), labels[4])
mutant("the joints cut whatever SAM says", "JOINT_SURE", 1e9, labels[5])
mutant("the face not given to the head", "face_first", lambda *a: 0, labels[6])
mutant("specks left where they fall", "tidy", lambda *a: 0, labels[7])
mutant("a limb's cut-off piece handed to the part over it", "SPLIT_INSIDE", 2.0, labels[8])
mutant("an arm reaching as far past its shoulder on the body's side", "ROOT_REACH", 1.0, labels[9])
mutant("glasses not kept to the eyes' band", "eye_band", lambda j, shape: np.ones(shape, bool), labels[10])
mutant("an arm's points not kept off its forearm", "along_clear",
       lambda a, b, pieces, n=3: [np.asarray(a, float) + (np.asarray(b, float) - a) * t
                                  for t in (0.5, 0.65, 0.8)], labels[11])
mutant("an arm's box as tight as its bone", "PAD", {**R.PAD, "arm": 0.12}, labels[11])

print()
if FAILED:
    print(f"{len(FAILED)} failed")
    sys.exit(1)
print("all passed")
