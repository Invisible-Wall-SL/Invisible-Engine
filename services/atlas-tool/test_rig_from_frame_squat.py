"""The frame-to-rig cut of a whole, squatting character: the legs, the feet and the pelvis cut as the
arms are, on its fixture, with SAM stood in.

Run:  PYTHONPATH=".;../_shared" py test_rig_from_frame_squat.py   (from services/atlas-tool)

The fixture (`fixtures/rig_from_frame_squat/`, made by `tools/frame-to-rig/make_squat_fixture.py`) is
a character drawn squatting as the owner's NellyRigtest does: the knees folded about 140° and spread,
the feet flat, the picture-left fist at the chin with its elbow on the knee, the picture-right forearm
laid across the knee with its hand hanging over the thigh. Each pixel's part is known (`drawn.png`),
so SAM is stood in by a good one: it answers the drawn parts the positive points fall on less those a
negative falls on, 2 px wider, inside the box. Asserted, with Full body's slots (`slots.json`):

- joints: a template with legs reads the knees, ankles, heels and toes (and refuses them tracked far
  outside the picture); one without (Half body) reads none, as before;
- parts: the pelvis and both legs' thighs, shins and feet are cut only for a template with legs;
- prompts: each leg segment's points lie on its own drawing, none on the arm or hand over it, which
  is a negative; an arm over a leg takes that leg as a negative; the torso stops at the waist;
- the cut: every drawn part's pixels are its own (the thigh under the forearm and hand too, its far
  side kept rather than handed to the forearm), the forearm and hand over the knee keep theirs (the
  thigh under them takes none), the torso takes none of the pelvis; a leg below the picture's edge
  is not cut;
- the parts job: each leg is drawn on behind what covers it along its bone (its profile), the thigh
  across the forearm whole, the knee and the ankle with round ends;
- every guard is proven live by a planted mutant: the step it guards broken, the guard must fail.
"""
from __future__ import annotations

import json
import sys
from pathlib import Path

import cv2
import numpy as np
from PIL import Image

import rig_frame_parts as P
import rig_from_frame as R

FAILED: list[str] = []
FIX = Path(__file__).resolve().parent / "fixtures" / "rig_from_frame_squat"
HALF = Path(__file__).resolve().parent / "fixtures" / "rig_from_frame"


def check(label: str, cond: bool, detail="") -> None:
    print(f"{'ok  ' if cond else 'FAIL'} {label}{'' if cond else '  ' + str(detail)}")
    if not cond:
        FAILED.append(label)


rgba = np.array(Image.open(FIX / "frame.png").convert("RGBA"))
H, W = rgba.shape[:2]
track = json.loads((FIX / "track.json").read_text(encoding="utf8"))
slots = json.loads((FIX / "slots.json").read_text(encoding="utf8"))
half_slots = json.loads((HALF / "slots.json").read_text(encoding="utf8"))
drawn = np.array(Image.open(FIX / "drawn.png"))
NAMES = json.loads((FIX / "drawn.json").read_text(encoding="utf8"))["names"]
DRAWN = {n: drawn == i for i, n in enumerate(NAMES)}
vis = rgba[..., 3] > 127
LEG_SEGS = [f"{k}_{s}" for s in "lr" for k in ("thigh", "shin", "foot")]


def on(pts) -> list[str]:
    out = []
    for x, y in pts:
        xi, yi = int(round(float(x))), int(round(float(y)))
        if 0 <= yi < H and 0 <= xi < W and drawn[yi, xi] != 255:
            out.append(NAMES[int(drawn[yi, xi])])
    return out


# As sure of its mask as SAM is of a drawn part (the half-body gate's recorded masks are read so).
SURE = float(json.loads((HALF / "reference.json").read_text(encoding="utf8"))["mask_logit"])


class DrawnSam:
    """A good SAM: the drawn parts the positive points fall on less those a negative falls on (the
    most-hit one when that leaves none), 2 px wider, inside the box."""

    def embed(self, rgb):
        return R.Embedding(None, None, None, rgb.shape[:2])

    def logits(self, e, pos, neg, box):
        p, n = on(pos), set(on(neg))
        keep = sorted(set(p) - n) or ([max(set(p), key=p.count)] if p else [])
        m = np.zeros((H, W), bool)
        for k in keep:
            m |= DRAWN[k]
        m = cv2.dilate(m.astype(np.uint8), np.ones((5, 5), np.uint8)).astype(bool)
        x0, y0, x1, y1 = (int(v) for v in box)
        inbox = np.zeros_like(m)
        inbox[y0:y1 + 1, x0:x1 + 1] = True
        return np.where(m & inbox, SURE, -SURE).astype(np.float32)


def shares(labels: np.ndarray, names: list[str]) -> dict:
    """Per drawn part, the share of its pixels the cut gives each part."""
    out = {}
    for n, m in DRAWN.items():
        tot = max(1, int(m.sum()))
        out[n] = {c: int((m & (labels == k)).sum()) / tot for k, c in enumerate(names)}
    return out


def core(part: str) -> np.ndarray:
    """A drawn part's pixels more than 3 px from every other part's: what a SAM's bleed at an edge
    cannot take."""
    others = cv2.dilate((drawn != NAMES.index(part)).astype(np.uint8), np.ones((7, 7), np.uint8))
    return DRAWN[part] & ~others.astype(bool)


def split_kept(labels: np.ndarray, names: list[str]) -> bool:
    """The thigh the forearm and hand lie across is the thigh's on every side of them: its pieces
    are not handed to the arm over it."""
    if "thigh_r" not in names:
        return False
    c = core("thigh_r")
    k, _, st, _ = cv2.connectedComponentsWithStats(c.astype(np.uint8), connectivity=8)
    return k - 1 >= 2 and float((labels[c] == names.index("thigh_r")).mean()) >= 0.97


def guards() -> dict[str, bool]:
    """Every guard of the squat, by label (the mutants re-run them)."""
    g: dict[str, bool] = {}
    try:
        j = R.joints_of(track, W, H, R.has_legs(slots))
    except Exception:  # noqa: BLE001 — a mutant may break the joints; every guard then fails
        j = {}
    g["joints: a template with legs reads the knees, ankles, heels and toes"] = all(
        f"{n}_{s}" in j for s in "lr" for n in ("knee", "ankle", "heel", "toe"))
    parts = R.cut_parts(slots)
    g["parts: Full body cuts the pelvis and both legs"] = all(
        p in parts for p in ("pelvis", *LEG_SEGS))
    g["parts: Half body's pelvis stays in its torso (no legs, no pelvis)"] = (
        "pelvis" in half_slots and not any(p in R.cut_parts(half_slots) for p in ("pelvis", *LEG_SEGS)))
    try:
        prm = R.prompts(j, (H, W), [p for p in parts if p != "neck"]) if j else {}
    except Exception:  # noqa: BLE001
        prm = {}
    legs_on = all(p in prm and set(on(prm[p][0])) == {p} for p in LEG_SEGS)
    g["prompts: each leg segment's points lie on its own drawing, none on an arm or hand"] = legs_on
    over = prm.get("thigh_r")
    g["prompts: the forearm and hand over the thigh are its negatives"] = bool(
        over and {"lower_arm_r", "hand_r"} <= set(on(over[1])))
    arm = prm.get("lower_arm_r")
    g["prompts: the forearm across the knee takes that leg as a negative"] = bool(
        arm and "thigh_r" in on(arm[1]) and "thigh_r" not in on(arm[0]))
    elbow = prm.get("upper_arm_l")
    g["prompts: the arm with its elbow on the knee keeps off that thigh"] = bool(
        elbow and "thigh_l" in on(elbow[1]))
    torso = prm.get("torso")
    pel = prm.get("pelvis")
    g["prompts: the torso stops at the waist, the pelvis its negative"] = bool(
        torso and pel and "pelvis" in on(torso[1]) and "pelvis" not in on(torso[0])
        and torso[2][3] < float(np.nonzero(DRAWN["pelvis"])[0].mean())
        and set(on(pel[0])) == {"pelvis"})
    try:
        res = R.cut(rgba, track, slots, sam=DrawnSam())
    except Exception as e:  # noqa: BLE001
        res = {"labels": np.full((H, W), 255, np.uint8), "names": [], "report": {"not_cut": [str(e)]}}
    lab, names = res["labels"], res["names"]
    sh = shares(lab, names)
    own = {n: sh[n].get(n, 0.0) for n in NAMES}
    g["the cut: each leg segment and the pelvis keep at least 0.9 of their pixels"] = all(
        own[p] >= 0.9 for p in ("pelvis", "thigh_l", "shin_l", "foot_l", "shin_r", "foot_r"))
    g["the cut: the thigh under the forearm and hand keeps at least 0.7 of its pixels"] = (
        own["thigh_r"] >= 0.7)
    g["the cut: the thigh is the thigh's on every side of the forearm and hand"] = split_kept(lab, names)
    # The hand gives its own forearm the round base of its drawn palm past the wrist (the joint's cut),
    # and the thigh under them takes none of either.
    g["the cut: the forearm and hand over the knee keep theirs, the thigh under them takes none"] = (
        own["lower_arm_r"] >= 0.9 and own["hand_r"] >= 0.9
        and sh["lower_arm_r"].get("thigh_r", 0.0) <= 0.05 and sh["hand_r"].get("thigh_r", 0.0) <= 0.05)
    g["the cut: the torso takes none of the pelvis or the legs"] = (
        sum(sh[p].get("torso", 0.0) for p in ("pelvis", *LEG_SEGS)) <= 0.1)
    g["the cut: every visible pixel in exactly one part, nothing left out"] = (
        bool(((lab != R.BACKGROUND) == vis).all()) and not res["report"]["not_cut"])
    # The same character with its legs below the picture's edge (a waist-up shot of a full-body
    # template): the legs are not cut, everything else is.
    low = json.loads(json.dumps(track))
    for i in range(25, 33):
        low["pose"]["landmarks"][i][1] += 1.0
    try:
        res_low = R.cut(rgba, low, slots, sam=DrawnSam())
        not_cut = set(res_low["report"]["not_cut"])
    except Exception:  # noqa: BLE001
        not_cut = set()
    g["a leg below the picture's edge is not cut; the rest is"] = (
        set(LEG_SEGS) <= not_cut and "torso" not in not_cut and "upper_arm_r" not in not_cut)
    # The parts job on the cut: every part placed by a plain matrix (its centroid, one rig unit per
    # pixel), drawn in the cut's order back to front.
    cut = {"names": names, "props": []}
    try:
        order = names[::-1]
        mats = {}
        for k, n in enumerate(names):
            ys, xs = np.nonzero(lab == k)
            if xs.size:
                mats[n] = [1.0, 0.0, 0.0, 1.0, float(xs.mean() - W / 2), float(H / 2 - ys.mean())]
        made = P.make_parts(rgba, lab, cut, track, {"matrices": mats, "order": order, "scale": 1.0,
                                                   "origin": [W / 2, H / 2], "fill": "cpu"})
        rep = made["report"]
    except Exception as e:  # noqa: BLE001
        rep = {"error": str(e)}
    g["parts job: each leg drawn on along its bone (its profile)"] = all(
        rep.get(p, {}).get("outline") == "profile" for p in LEG_SEGS)
    thigh = rep.get("thigh_r", {})
    g["parts job: the thigh under the forearm is made whole across it"] = (
        thigh.get("occluded_px", 0) > 300 and thigh.get("whole_px", 0) >= int(DRAWN["thigh_r"].sum()))
    return g


# --- the guards --------------------------------------------------------------------------------------

check("the fixture's knees fold past 120° and its thighs point at the camera",
      (lambda w: all(
          np.degrees(np.arccos(np.dot(np.subtract(w[h], w[k]), np.subtract(w[a], w[k]))
                               / np.linalg.norm(np.subtract(w[h], w[k]))
                               / np.linalg.norm(np.subtract(w[a], w[k])))) < 60
          and w[k][2] < w[h][2] - 0.2
          for h, k, a in ((24, 26, 28), (23, 25, 27))))(track["pose"]["world"]))
check("the fixture's forearm and hand lie over the right thigh, the left elbow on its knee",
      bool((DRAWN["thigh_r"].sum() > 3000)
           and cv2.dilate(DRAWN["lower_arm_r"].astype(np.uint8), np.ones((5, 5), np.uint8)).astype(bool)[
               DRAWN["thigh_r"]].any()))
try:
    R.joints_of(track, W, H, False)
    half_reads = True
except ValueError:
    half_reads = False
_far = json.loads(json.dumps(track))
_far["pose"]["landmarks"][27][1] = 9.0
try:
    R.joints_of(_far, W, H, False)
    half_far = True
except ValueError:
    half_far = False
try:
    R.joints_of(_far, W, H, True)
    full_far = False
except ValueError:
    full_far = True
check("a template without legs reads none, a leg far below the picture does not refuse it",
      half_reads and half_far and "knee_l" not in R.joints_of(track, W, H, False))
check("a template with legs refuses a leg tracked far outside the picture", full_far)
for label, ok in guards().items():
    check(label, ok)


# --- the mutants: each guard proven live ---------------------------------------------------------


def mutant(label: str, mod, attr: str, fake, fails: str) -> None:
    real = getattr(mod, attr)
    setattr(mod, attr, fake)
    try:
        broken = [k for k, ok in guards().items() if not ok]
    finally:
        setattr(mod, attr, real)
    check(f"mutant: {label} fails '{fails}'", any(fails in k for k in broken), broken[:4])


_joints = R.joints_of
mutant("the legs never read", R, "joints_of", lambda f, w, h, legs=False: _joints(f, w, h, False),
       "joints: a template with legs reads")
mutant("the pelvis cut for a template without legs", R, "cut_parts",
       lambda s: [p for p in R.CUT_PARTS if p in s], "parts: Half body's pelvis stays")
mutant("no legs in the cut's parts", R, "CUT_PARTS",
       tuple(p for p in R.CUT_PARTS if p not in R.LEG_PARTS), "parts: Full body cuts the pelvis")
mutant("a leg's points not kept off the arm over it", R, "along_clear",
       lambda a, b, pieces, n=3: [np.asarray(a, float) + (np.asarray(b, float) - a) * t
                                  for t in (0.3, 0.55, 0.8)],
       "prompts: each leg segment's points lie on its own drawing")
mutant("no arm or hand over a leg as its negative", R, "crossing", lambda a, b, half, pieces: [],
       "prompts: the forearm and hand over the thigh are its negatives")
mutant("no leg under an arm as the arm's negative", R, "_seg_dist", lambda p, a, b: 0.0,
       "prompts: the forearm across the knee takes that leg as a negative")
mutant("the torso down to the hips over the pelvis", R, "WAIST", 1.3,
       "prompts: the torso stops at the waist")
# The thigh stays one piece round the hand's end here; the rule that keeps a limb's piece cut off
# by a part in front is gated on a thigh cut clean in two (test_rig_cut_partition.py).
mutant("the thigh's points on the forearm over it, its far side going with the arm", R, "along_clear",
       lambda a, b, pieces, n=3: [np.asarray(a, float) + (np.asarray(b, float) - a) * t
                                  for t in (0.3, 0.55, 0.8)],
       "the cut: the thigh is the thigh's on every side of the forearm")
mutant("a leg below the picture prompted all the same", R, "LEG_IN_PICTURE", 0.0,
       "a leg below the picture's edge is not cut")
mutant("the legs not drawn on as limbs by the parts job", P, "LIMBS",
       {k: v for k, v in P.LIMBS.items() if not k.startswith(("thigh", "shin", "foot"))},
       "parts job: each leg drawn on along its bone")
mutant("the parts job reading no legs", P, "R",
       type("NoLegs", (), {**{k: getattr(R, k) for k in dir(R) if not k.startswith("__")},
                           "has_legs": staticmethod(lambda names: False)}),
       "parts job: each leg drawn on along its bone")

print()
if FAILED:
    print(f"{len(FAILED)} failed")
    sys.exit(1)
print("all passed")
