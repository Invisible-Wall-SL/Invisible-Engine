"""The squatting gate fixture of frame to rig (services/atlas-tool/fixtures/rig_from_frame_squat/).

A whole character drawn here (no licence question), squatting as the owner's NellyRigtest does: the
knees deeply bent and spread, the feet flat, the picture-left hand at the chin with its elbow on the
knee, the picture-right forearm laid across the knee with the hand hanging. It is built as a 3D pose
(metres, y down, z toward the viewer negative, as MediaPipe's world points are) projected to the
picture, so the 2D track and its 3D world points agree: the thighs point at the camera and draw
short, the knee folds about 140°. Each part is drawn on its own, so every pixel's part is known.

    python make_squat_fixture.py --out services/atlas-tool/fixtures/rig_from_frame_squat

Writes `frame.png` (RGBA), `track.json` (🎥 Motion's shape: pose with `world`, both hands, the face),
`drawn.png` (8-bit, each visible pixel the index of the part it was drawn as in `drawn.json`'s
`names`, 255 = not the character) and `drawn.json` (the names, and each joint's 3D place). Needs
numpy, opencv-python-headless and pillow.
"""

from __future__ import annotations

import argparse
import json
import math
from itertools import pairwise
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw

W = H = 512
# Rig-free projection: picture = centre + SCALE × (x, y) metres.
SCALE = 360.0
CENTRE = (256.0, 370.0)
LINE = (30, 24, 28, 255)
SKIN = (214, 156, 118, 255)
SHIRT = (40, 40, 46, 255)
SHIRT_FOLD = (64, 64, 72, 255)
PANTS = (30, 32, 60, 255)
PANTS_FOLD = (52, 56, 96, 255)
SHOE = (236, 236, 232, 255)
SOLE = (90, 90, 90, 255)
HAIR = (34, 22, 16, 255)
EYE = (250, 250, 250, 255)
PUPIL = (40, 28, 20, 255)

# The pose in metres (x right in the picture, y down, z toward the viewer negative), the hips'
# middle at the origin. `l` is the picture's left (the performer's right: MediaPipe's even points).
J3 = {
    "hip_l": (-0.12, 0.0, 0.0), "hip_r": (0.12, 0.0, 0.0),
    "knee_l": (-0.30, -0.15, -0.30), "knee_r": (0.30, -0.15, -0.30),
    "ankle_l": (-0.20, 0.25, -0.15), "ankle_r": (0.20, 0.25, -0.15),
    "heel_l": (-0.19, 0.29, -0.10), "heel_r": (0.19, 0.29, -0.10),
    "toe_l": (-0.34, 0.31, -0.24), "toe_r": (0.34, 0.31, -0.24),
    "shoulder_l": (-0.20, -0.50, -0.10), "shoulder_r": (0.20, -0.50, -0.10),
    # The picture-left arm: the elbow on its knee, the forearm up, the fist at the chin.
    "elbow_l": (-0.25, -0.25, -0.33), "wrist_l": (-0.12, -0.51, -0.32),
    "knuckle_l": (-0.07, -0.61, -0.30),
    # The picture-right arm: the forearm laid across its knee, the hand hanging inside it.
    "elbow_r": (0.36, -0.20, -0.30), "wrist_r": (0.16, -0.10, -0.42),
    "knuckle_r": (0.14, -0.02, -0.46),
    "nose": (0.0, -0.76, -0.24),
    "ear_l": (-0.105, -0.78, -0.12), "ear_r": (0.105, -0.78, -0.12),
    "eye_l": (-0.035, -0.80, -0.21), "eye_r": (0.035, -0.80, -0.21),
    "mouth_l": (-0.03, -0.71, -0.21), "mouth_r": (0.03, -0.71, -0.21),
}
# MediaPipe's 33 pose points from the joints above (`l` the picture's left = the even points).
POSE_OF = {
    0: "nose", 2: "eye_r", 5: "eye_l", 7: "ear_r", 8: "ear_l", 9: "mouth_r", 10: "mouth_l",
    11: "shoulder_r", 12: "shoulder_l", 13: "elbow_r", 14: "elbow_l", 15: "wrist_r", 16: "wrist_l",
    23: "hip_r", 24: "hip_l", 25: "knee_r", 26: "knee_l", 27: "ankle_r", 28: "ankle_l",
    29: "heel_r", 30: "heel_l", 31: "toe_r", 32: "toe_l",
}
FACE_C = (256.0, 96.0)
FACE_R = (36.0, 44.0)
# The face mesh is the half-body fixture's (centred at 256, 122, 50 × 62), scaled onto this face.
SRC_C = (256.0, 122.0)
FACE_K = 0.71

NAMES = ["torso", "pelvis", "neck", "head", "upper_arm_l", "lower_arm_l", "hand_l", "upper_arm_r",
         "lower_arm_r", "hand_r", "thigh_l", "shin_l", "foot_l", "thigh_r", "shin_r", "foot_r"]


def px(name: str) -> tuple[float, float]:
    x, y, _ = J3[name]
    return CENTRE[0] + SCALE * x, CENTRE[1] + SCALE * y


def face_pt(p) -> tuple[float, float]:
    return FACE_C[0] + (p[0] - SRC_C[0]) * FACE_K, FACE_C[1] + (p[1] - SRC_C[1]) * FACE_K


def face_points() -> np.ndarray:
    """478 points over the face's oval, the ones the cut and the face rig read on the drawn features
    (the half-body fixture's layout, scaled)."""
    cx, cy = SRC_C
    rx, ry = 50.0, 62.0
    pts = []
    for k, n in [(1.0, 120), (0.8, 110), (0.6, 100), (0.4, 80), (0.2, 50), (0.0, 18)]:
        for i in range(n):
            a = 2 * math.pi * i / n
            pts.append((cx + max(k, 0.05) * rx * math.cos(a), cy + max(k, 0.05) * ry * math.sin(a)))
    pts = np.array(pts[:478])
    eyes = {"r": (234.0, 112.0), "l": (278.0, 112.0)}
    marks = {
        1: (256, 134), 168: (256, 104), 10: (256, 92), 152: (256, 182),
        33: (eyes["r"][0] - 12, eyes["r"][1]), 133: (eyes["r"][0] + 10, eyes["r"][1]),
        159: (eyes["r"][0], eyes["r"][1] - 6), 145: (eyes["r"][0], eyes["r"][1] + 6),
        263: (eyes["l"][0] + 12, eyes["l"][1]), 362: (eyes["l"][0] - 10, eyes["l"][1]),
        386: (eyes["l"][0], eyes["l"][1] - 6), 374: (eyes["l"][0], eyes["l"][1] + 6),
        61: (240, 156), 291: (272, 156), 172: (227, 173), 397: (285, 173),
        11: (256, 160.5), 12: (256, 162.5), 13: (256, 164), 14: (256, 166), 15: (256, 168),
        16: (256, 170), 17: (256, 172),
    }
    for side, x0 in (("r", 216.0), ("l", 296.0)):
        k = 1 if side == "r" else -1
        upper = [70, 63, 105, 66, 107] if side == "r" else [300, 293, 334, 296, 336]
        lower = [46, 53, 52, 65, 55] if side == "r" else [276, 283, 282, 295, 285]
        for n, (iu, il) in enumerate(zip(upper, lower)):
            x = x0 + k * 8 * n
            marks[iu] = (x, (95, 93, 92, 92.5, 94)[n])
            marks[il] = (x, (98, 96.5, 96, 96, 97)[n])
    for c, (ex, ey) in ((468, eyes["r"]), (473, eyes["l"])):
        marks[c] = (ex, ey)
        for n, (dx, dy) in enumerate(((4.5, 0), (0, -4.5), (-4.5, 0), (0, 4.5))):
            marks[c + 1 + n] = (ex + dx, ey + dy)
    for i, p in marks.items():
        pts[i] = p
    return np.array([face_pt(p) for p in pts])


def hand_points(wrist, knuckle, thumb_side: float) -> np.ndarray:
    """21 MediaPipe hand points, laid from the wrist toward the middle knuckle, the thumb on
    `thumb_side` (+1 / −1): a loose fist (each finger folds back toward the palm)."""
    w = np.array(wrist)
    d = np.subtract(knuckle, wrist)
    size = float(np.linalg.norm(d)) / 0.62
    d = d / np.linalg.norm(d)
    p = np.array([-d[1], d[0]]) * thumb_side
    pts = [w]
    base = w + p * 0.32 * size + d * 0.18 * size
    for k in range(4):
        pts.append(base + (p * 0.5 + d * 0.6) * 0.16 * size * (k + 1))
    for spread in (0.24, 0.08, -0.08, -0.24):
        k0 = w + d * 0.62 * size + p * spread * size
        pts.append(k0)
        pts.append(k0 + d * 0.16 * size)
        pts.append(k0 + d * 0.2 * size - p * 0.04 * size * np.sign(spread or 1))
        pts.append(k0 + d * 0.12 * size)
    return np.array(pts)


class Canvas:
    """The picture and one mask per part; a part drawn later covers what is under it."""

    def __init__(self):
        self.img = Image.new("RGBA", (W, H), (0, 0, 0, 0))
        self.d = ImageDraw.Draw(self.img)
        self.label = np.full((H, W), 255, np.uint8)

    def part(self, name: str, draw) -> None:
        m = Image.new("L", (W, H), 0)
        md = ImageDraw.Draw(m)
        draw(self.d, md)
        self.label[np.array(m) > 0] = NAMES.index(name)


def capsule(d, md, a, b, r: float, fill) -> None:
    d.line([a, b], fill=LINE, width=int(2 * r + 4))
    md.line([a, b], fill=255, width=int(2 * r + 4))
    for q in (a, b):
        d.ellipse([q[0] - r - 2, q[1] - r - 2, q[0] + r + 2, q[1] + r + 2], fill=LINE)
        md.ellipse([q[0] - r - 2, q[1] - r - 2, q[0] + r + 2, q[1] + r + 2], fill=255)
    d.line([a, b], fill=fill, width=int(2 * r))
    for q in (a, b):
        d.ellipse([q[0] - r, q[1] - r, q[0] + r, q[1] + r], fill=fill)


def draw_hand(d, md, pts: np.ndarray, r: float) -> None:
    palm = [tuple(pts[i]) for i in (0, 1, 5, 9, 13, 17)]
    for f in ((1, 2, 3, 4), (5, 6, 7, 8), (9, 10, 11, 12), (13, 14, 15, 16), (17, 18, 19, 20)):
        chain = [pts[0 if f[0] == 1 else f[0]], *(pts[i] for i in f)]
        for a, b in pairwise(chain):
            capsule(d, md, tuple(a), tuple(b), r, SKIN)
    d.polygon(palm, fill=SKIN, outline=LINE)
    md.polygon(palm, fill=255, outline=255)


def draw(hands: dict) -> Canvas:
    c = Canvas()
    sl, sr, hl, hr = px("shoulder_l"), px("shoulder_r"), px("hip_l"), px("hip_r")
    waist_y = sl[1] + (hl[1] - sl[1]) * 0.72

    def torso(d, md):
        poly = [(sl[0] - 8, sl[1] - 6), (sr[0] + 8, sr[1] - 6), (sr[0] - 2, waist_y), (sl[0] + 2, waist_y)]
        for dd, col in ((d, SHIRT), (md, 255)):
            dd.polygon(poly, fill=col, outline=LINE if dd is d else 255)
        for k in range(3):
            y = sl[1] + 30 + 22 * k
            d.line([(sl[0] + 14 + 4 * k, y), (sr[0] - 18 - 3 * k, y + 8)], fill=SHIRT_FOLD, width=3)

    def pelvis(d, md):
        poly = [(sl[0] + 2, waist_y), (sr[0] - 2, waist_y), (hr[0] + 14, hr[1] + 8),
                (256, hr[1] + 22), (hl[0] - 14, hl[1] + 8)]
        for dd, col in ((d, PANTS), (md, 255)):
            dd.polygon(poly, fill=col, outline=LINE if dd is d else 255)

    def neck(d, md):
        box = [FACE_C[0] - 13, FACE_C[1] + 30, FACE_C[0] + 13, sl[1] + 4]
        for dd, col in ((d, SKIN), (md, 255)):
            dd.rectangle(box, fill=col, outline=LINE if dd is d else 255)

    def head(d, md):
        cx, cy = FACE_C
        rx, ry = FACE_R
        for s in "lr":
            ex, ey = px(f"ear_{s}")
            for dd, col in ((d, SKIN), (md, 255)):
                dd.ellipse([ex - 6, ey - 10, ex + 6, ey + 10], fill=col, outline=LINE if dd is d else 255)
        for dd, col in ((d, SKIN), (md, 255)):
            dd.ellipse([cx - rx, cy - ry, cx + rx, cy + ry], fill=col, outline=LINE if dd is d else 255)
        for dd, col in ((d, HAIR), (md, 255)):
            dd.chord([cx - rx - 3, cy - ry - 8, cx + rx + 3, cy + 6], 180, 360, fill=col)
        f = face_points()
        for i, j in ((33, 133), (362, 263)):
            ex, ey = (f[i] + f[j]) / 2
            d.ellipse([ex - 6, ey - 3.5, ex + 6, ey + 3.5], fill=EYE, outline=LINE)
            d.ellipse([ex - 2, ey - 2, ex + 2, ey + 2], fill=PUPIL)
        for ids in ((70, 63, 105, 66, 107), (300, 293, 334, 296, 336)):
            d.line([tuple(f[i]) for i in ids], fill=HAIR, width=3)
        d.line([tuple(f[168]), tuple(f[1]), (f[1][0] + 5, f[1][1] + 1)], fill=LINE, width=2)
        d.arc([f[61][0], f[13][1] - 6, f[291][0], f[13][1] + 4], 20, 160, fill=LINE, width=2)

    def leg(s, piece):
        hip, knee, ankle, heel, toe = (px(f"{n}_{s}") for n in ("hip", "knee", "ankle", "heel", "toe"))

        def thigh(d, md):
            capsule(d, md, hip, knee, 30, PANTS)
            mid = ((hip[0] + knee[0]) / 2, (hip[1] + knee[1]) / 2)
            d.line([(mid[0] - 10, mid[1] - 8), (mid[0] + 8, mid[1] + 10)], fill=PANTS_FOLD, width=3)

        def shin(d, md):
            capsule(d, md, knee, ankle, 22, PANTS)
            d.line([(knee[0] - 6, knee[1] + 40), (knee[0] + 8, knee[1] + 52)], fill=PANTS_FOLD, width=3)

        def foot(d, md):
            out = 1 if s == "r" else -1
            poly = [(ankle[0] - 16, ankle[1] - 4), (ankle[0] + 16, ankle[1] - 4),
                    (heel[0] - 18 * out, heel[1] + 12),
                    (toe[0], toe[1] + 12), (toe[0] - 14 * out, toe[1] - 4)]
            for dd, col in ((d, SHOE), (md, 255)):
                dd.polygon(poly, fill=col, outline=LINE if dd is d else 255)
            d.line([poly[2], poly[3]], fill=SOLE, width=4)

        return {"thigh": thigh, "shin": shin, "foot": foot}[piece]

    def arm(s, piece):
        sh, el = px(f"shoulder_{s}"), px(f"elbow_{s}")
        wr = tuple(hands[s][0])

        def upper(d, md):
            capsule(d, md, sh, el, 17, SHIRT)

        def lower(d, md):
            capsule(d, md, el, wr, 13, SKIN)

        def hand(d, md):
            draw_hand(d, md, hands[s], 5)

        return {"upper": upper, "lower": lower, "hand": hand}[piece]

    # Back to front, as the body is: the torso and pelvis, neck and head, the shins and feet, the
    # thighs toward the camera (each knee in front of its shin's top), then the arms on the knees.
    c.part("torso", torso)
    c.part("pelvis", pelvis)
    c.part("neck", neck)
    c.part("head", head)
    for s in "lr":
        c.part(f"shin_{s}", leg(s, "shin"))
        c.part(f"foot_{s}", leg(s, "foot"))
    for s in "lr":
        c.part(f"thigh_{s}", leg(s, "thigh"))
    for s in "rl":
        c.part(f"upper_arm_{s}", arm(s, "upper"))
        c.part(f"lower_arm_{s}", arm(s, "lower"))
        c.part(f"hand_{s}", arm(s, "hand"))
    return c


def track(hands: dict) -> dict:
    pose = [[0.5, 0.2, 0.99] for _ in range(33)]
    world = [[0.0, -0.76, -0.24] for _ in range(33)]
    for i, name in POSE_OF.items():
        x, y = px(name)
        pose[i] = [x / W, y / H, 0.99]
        world[i] = list(J3[name])
    # The other face points of the pose, and the hands' outer knuckles, near their named neighbours.
    for i, near in ((1, 2), (3, 2), (4, 5), (6, 5)):
        pose[i] = list(pose[near])
        world[i] = list(world[near])
    for s, ids in (("l", (18, 20, 22)), ("r", (17, 19, 21))):
        for i, k in zip(ids, (17, 5, 2)):
            x, y = hands[s][k]
            pose[i] = [float(x) / W, float(y) / H, 0.9]
            world[i] = list(J3[f"knuckle_{s}"])
    return {
        "t": 0,
        "pose": {"landmarks": pose, "world": world},
        "hands": [{"label": "Left" if s == "l" else "Right",
                   "landmarks": [[float(x) / W, float(y) / H] for x, y in hands[s]]} for s in "rl"],
        "face": {"landmarks": [[float(x) / W, float(y) / H] for x, y in face_points()], "blend": {}},
    }


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--out", required=True)
    a = ap.parse_args()
    out = Path(a.out)
    out.mkdir(parents=True, exist_ok=True)
    hands = {
        "l": hand_points(px("wrist_l"), px("knuckle_l"), 1),
        "r": hand_points(px("wrist_r"), px("knuckle_r"), -1),
    }
    c = draw(hands)
    c.img.save(out / "frame.png", optimize=True)
    Image.fromarray(c.label).save(out / "drawn.png", optimize=True)
    (out / "track.json").write_bytes(json.dumps(track(hands)).encode("utf8"))
    (out / "drawn.json").write_bytes(
        json.dumps({"names": NAMES, "joints3d": J3}, indent=1).encode("utf8"))
    px_count = {n: int((c.label == i).sum()) for i, n in enumerate(NAMES)}
    print(json.dumps(px_count, indent=1))


if __name__ == "__main__":
    main()
