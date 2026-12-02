"""Score the frame-to-rig cut (atlas-tool `rig_from_frame.cut`) on real frames with the real SAM 2.1.

Dev-time only: the gate tests stand SAM in; this runs the shipped graphs (onnxruntime) on frames an
artist would cut, so a change to the cut is measured before it is trusted.

    RIG_FROM_FRAME_MODELS=<folder> python eval_cut.py --cases <folder> --out <folder>
        [--impl <atlas-tool folder>] [--tag after] [--compare before]

`<folder>` of the models holds `sam2.1-hiera-small.{encoder,decoder}.onnx`
(`export_models.py sam`). Each case is a sub-folder of `--cases`:

- `frame.png`: the frame with its alpha (a frame drawn on an opaque background: the matte's result);
- `track.json`: 🎥 Motion's track of it (`track.py`);
- `case.json`: `{"template": "half-body" | "full-body-face", "picture": "white" | "grey",
  "gt": "drawn.png", "gt_names": [...], "accessories": "accessories.png"}`. `picture` is what SAM
  sees (an opaque frame is seen as drawn: on white); `gt` a label map of the drawn parts, when known;
  `accessories` the segmenter's answer stood in (its model is not needed then: the props step runs).

`--impl` imports another copy of atlas-tool (say `git show origin/main:` of its `rig_*.py`), so the
same cases score the shipped cut and a change, `--tag` names the run and `--compare` draws a
side-by-side of two runs with their numbers. Per part it reports:

- `own`: the share of its bone's samples (or its hand's landmarks) the part has; `behind`: the share
  a part drawn BEHIND it has there (bleed into it: what is in front cannot be behind);
- `islands`: its pieces beyond the biggest of at least SPECK px;
- `iou`: against the drawn parts, when the case has them.

Per frame: `face` (the share of the face's oval, less any hand over it, that is the head's or a prop
it wears), `hair` (above the brow line, within the face's width), `specks` (pieces of any part under
SPECK px: islands and holes), `jag` (seam length over the seam's after a 2 px smoothing: 1 is smooth,
a staircase or ragged seam is more), `edge` (the image gradient on the seams over the character's
mean: a seam on a clothing edge is above 1) and the seconds the cut took.
"""

from __future__ import annotations

import argparse
import importlib
import json
import os
import sys
import time
from pathlib import Path

import cv2
import numpy as np
from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parents[2]
ATLAS = ROOT / "services" / "atlas-tool"
SPECK = 64
SAMPLES = np.linspace(0.2, 0.8, 13)


def template_slots(name: str, atlas: Path) -> list[str]:
    half = json.loads((ATLAS / "fixtures" / "rig_from_frame" / "slots.json").read_text("utf8"))
    if name == "half-body":
        return half
    if name == "full-body-face":
        legs = [f"{k}_{s}" for s in "lr" for k in ("thigh", "shin", "foot")]
        return [half[0], *legs, *half[1:]]
    raise SystemExit(f"unknown template {name}")


def load_impl(impl: Path):
    sys.path.insert(0, str(impl))
    sys.path.insert(1, str(ROOT / "services" / "_shared"))
    for m in ("rig_frame_matte", "rig_from_frame"):
        sys.modules.pop(m, None)
    return importlib.import_module("rig_from_frame")


def bone_of(R, part: str, j: dict, names: list[str]):
    """A part's bone in the frame, base → tip, or None (a hand or the head: points instead)."""
    sh_mid = (j["shoulder_l"] + j["shoulder_r"]) / 2
    hip_mid = (j["hip_l"] + j["hip_r"]) / 2
    waist = sh_mid + (hip_mid - sh_mid) * R.WAIST
    limbs = {f"upper_arm_{s}": (j[f"shoulder_{s}"], j[f"elbow_{s}"]) for s in "lr"}
    limbs |= {f"lower_arm_{s}": (j[f"elbow_{s}"], R.wrist(j, s)) for s in "lr"}
    if "knee_l" in j:
        for s in "lr":
            limbs[f"thigh_{s}"] = (j[f"hip_{s}"], j[f"knee_{s}"])
            limbs[f"shin_{s}"] = (j[f"knee_{s}"], j[f"ankle_{s}"])
            limbs[f"foot_{s}"] = (j[f"ankle_{s}"], j[f"toe_{s}"])
    if part in limbs:
        return limbs[part]
    if part == "torso":
        return (waist if "pelvis" in names else hip_mid), sh_mid
    if part == "pelvis":
        return waist, hip_mid
    if part == "neck":
        top, base, _ = R.neck_axis(j)
        return base, top
    return None


def hull_mask(shape, pts, grow: float = 0.0) -> np.ndarray:
    m = np.zeros(shape, np.uint8)
    cv2.fillPoly(m, [cv2.convexHull(np.asarray(pts, np.float32)).astype(np.int32)], 1)
    if grow > 0:
        k = max(1, round(grow))
        m = cv2.dilate(m, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (2 * k + 1, 2 * k + 1)))
    return m.astype(bool)


def smooth_labels(labels: np.ndarray, vis: np.ndarray, n: int) -> np.ndarray:
    best = np.full(labels.shape, -1.0, np.float32)
    out = labels.copy()
    for i in range(n):
        s = cv2.GaussianBlur((labels == i).astype(np.float32), (0, 0), 2.0)
        take = s > best
        best[take] = s[take]
        out[take] = i
    out[~vis] = labels[~vis]
    return out


def seams(labels: np.ndarray, vis: np.ndarray) -> np.ndarray:
    lab = np.where(vis, labels.astype(np.int32), -1)
    s = np.zeros(labels.shape, bool)
    for dy, dx in ((0, 1), (1, 0)):
        a = lab[: lab.shape[0] - dy, : lab.shape[1] - dx]
        b = lab[dy:, dx:]
        d = (a != b) & (a >= 0) & (b >= 0)
        s[: lab.shape[0] - dy, : lab.shape[1] - dx] |= d
    return s


def score(R, labels: np.ndarray, names: list[str], props: dict, j: dict, alpha: np.ndarray,
          rgb: np.ndarray, order: list[str], gt: np.ndarray | None, gt_names: list[str] | None) -> dict:
    h, w = labels.shape
    vis = alpha > 127
    rank = {n: i for i, n in enumerate(order)}  # front to back
    sh_w = float(np.linalg.norm(j["shoulder_l"] - j["shoulder_r"]))
    parts = {}
    for i, n in enumerate(names):
        if n in props:
            continue
        m = labels == i
        rec: dict = {"px": int(m.sum())}
        _, _, st, _ = cv2.connectedComponentsWithStats(m.astype(np.uint8), connectivity=8)
        areas = sorted(st[1:, cv2.CC_STAT_AREA], reverse=True)
        rec["islands"] = int(sum(1 for a in areas[1:] if a >= SPECK))
        bone = bone_of(R, n, j, names)
        if bone is not None:
            a, b = (np.asarray(p, float) for p in bone)
            pts = a + (b - a) * SAMPLES[:, None]
        elif n.startswith("hand_") and n[-1] in j["hands"]:
            pts = j["hands"][n[-1]]["pts"]
        else:
            pts = None
        if pts is not None:
            own = behind = seen = 0
            for x, y in pts:
                xi, yi = round(x), round(y)
                if not (0 <= xi < w and 0 <= yi < h) or not vis[yi, xi]:
                    continue
                seen += 1
                at = names[int(labels[yi, xi])] if labels[yi, xi] != R.BACKGROUND else None
                at = props.get(at, at)
                if at == n:
                    own += 1
                elif at in rank and n in rank and rank[at] > rank[n]:
                    behind += 1
            if seen:
                rec["own"] = round(own / seen, 3)
                rec["behind"] = round(behind / seen, 3)
        if gt is not None and gt_names is not None and n in gt_names:
            g = gt == gt_names.index(n)
            u = int((g | m).sum())
            rec["iou"] = round(int((g & m).sum()) / u, 3) if u else None
        parts[n] = rec
    frame: dict = {}
    # The face: its oval less the hands over it, the head's or a prop it wears.
    head_like = np.zeros((h, w), bool)
    for i, n in enumerate(names):
        if n == "head" or props.get(n) == "head":
            head_like |= labels == i
    if j.get("face_tracked", True):
        F = j["face"]
        oval = hull_mask((h, w), F)
        oval = cv2.erode(oval.astype(np.uint8), np.ones((5, 5), np.uint8)).astype(bool)
        hands = np.zeros((h, w), bool)
        for hd in j["hands"].values():
            hands |= hull_mask((h, w), hd["pts"], 0.03 * sh_w)
        face = oval & ~hands & vis
        frame["face"] = round(float(head_like[face].mean()), 3) if face.any() else None
        # The hair: above the brow line (mesh 10 the forehead's top), within the oval's width.
        x0, x1 = F[:, 0].min(), F[:, 0].max()
        top = F[10]
        yy, xx = np.mgrid[0:h, 0:w]
        hair = vis & (yy < top[1]) & (xx >= x0) & (xx <= x1) & (yy > top[1] - 0.6 * (F[152][1] - top[1]))
        frame["hair"] = round(float(head_like[hair].mean()), 3) if hair.any() else None
    # Pieces of one label under SPECK px (islands, and holes in another label).
    specks = speck_px = 0
    for i in range(len(names)):
        m = (labels == i) & vis
        _, _, s2, _ = cv2.connectedComponentsWithStats(m.astype(np.uint8), connectivity=8)
        small = s2[1:, cv2.CC_STAT_AREA][s2[1:, cv2.CC_STAT_AREA] < SPECK]
        specks += int(small.size)
        speck_px += int(small.sum())
    frame["specks"] = specks
    frame["speck_px"] = speck_px
    raw = seams(labels, vis)
    sm = seams(smooth_labels(labels, vis, len(names)), vis)
    frame["jag"] = round(float(raw.sum()) / max(1, int(sm.sum())), 3)
    grey = cv2.cvtColor(rgb, cv2.COLOR_RGB2GRAY).astype(np.float32)
    g = np.hypot(cv2.Sobel(grey, cv2.CV_32F, 1, 0), cv2.Sobel(grey, cv2.CV_32F, 0, 1))
    g = cv2.GaussianBlur(g, (0, 0), 1.0)
    frame["edge"] = round(float(g[raw].mean() / max(1e-6, g[vis].mean())), 3) if raw.any() else None
    owns = [p["own"] for p in parts.values() if "own" in p]
    behinds = [p["behind"] for p in parts.values() if "behind" in p]
    frame["own_mean"] = round(float(np.mean(owns)), 3) if owns else None
    frame["own_min"] = round(float(np.min(owns)), 3) if owns else None
    frame["behind_mean"] = round(float(np.mean(behinds)), 3) if behinds else None
    ious = [p["iou"] for p in parts.values() if p.get("iou") is not None]
    if ious:
        frame["iou_mean"] = round(float(np.mean(ious)), 3)
        frame["iou_min"] = round(float(np.min(ious)), 3)
    frame["islands"] = int(sum(p["islands"] for p in parts.values()))
    return {"frame": frame, "parts": parts}


def draw(R, rgb: np.ndarray, alpha: np.ndarray, labels: np.ndarray, names: list[str], j: dict,
         title: str) -> Image.Image:
    """The cut as the Rigger shows it: each part tinted at 120/255, a prop at 210/255, white seams."""
    out = rgb.astype(np.float32).copy()
    out[alpha <= 127] = 255 * 0.6 + out[alpha <= 127] * 0.4
    for i, n in enumerate(names):
        m = labels == i
        c = np.array(R.COLOURS.get(n, R.PROP_COLOUR), np.float32)
        a = 120 / 255 if n in R.COLOURS else 210 / 255
        out[m] = (1 - a) * out[m] + a * c
    s = seams(labels, alpha > 127) | (
        (labels != R.BACKGROUND) & (cv2.dilate((labels == R.BACKGROUND).astype(np.uint8),
                                               np.ones((3, 3), np.uint8)) > 0))
    out[s] = 255
    im = Image.fromarray(np.clip(out, 0, 255).astype(np.uint8))
    d = ImageDraw.Draw(im)
    chains = [[j[f"shoulder_{s}"], j[f"elbow_{s}"], R.wrist(j, s)] for s in "lr"]
    if "knee_l" in j:
        chains += [[j[f"{n}_{s}"] for n in ("hip", "knee", "ankle", "toe")] for s in "lr"]
    for chain in chains:
        pts = [tuple(float(v) for v in p) for p in chain]
        d.line(pts, fill=(255, 230, 0), width=1)
        for p in pts:
            d.ellipse([p[0] - 3, p[1] - 3, p[0] + 3, p[1] + 3], outline=(255, 230, 0))
    d.rectangle([0, 0, 8 + 7 * len(title), 16], fill=(0, 0, 0))
    d.text((4, 2), title, fill=(255, 255, 255))
    return im


def run_case(R, case: Path, out: Path, tag: str) -> dict:
    spec = json.loads((case / "case.json").read_text("utf8"))
    rgba = np.array(Image.open(case / "frame.png").convert("RGBA"))
    track = json.loads((case / "track.json").read_text("utf8"))
    slots = template_slots(spec["template"], ATLAS)
    alpha = rgba[..., 3]
    a = alpha[..., None] / 255.0
    bg = 255 if spec.get("picture", "grey") == "white" else 128
    picture = (rgba[..., :3] * a + bg * (1 - a)).astype(np.uint8)
    seg = None
    if spec.get("accessories"):
        acc = np.array(Image.open(case / spec["accessories"]).convert("L")).astype(np.float32) / 255
        R.accessories = lambda rgb, _seg, acc=acc: acc
        seg = object()
    sam = R.default_sam()
    sam.embed(picture)
    t0 = time.perf_counter()
    res = R.cut(rgba, track, slots, sam=sam, seg=seg, picture=picture)
    secs = time.perf_counter() - t0
    names = res["names"]
    props = {p["name"]: p["host"] for p in res["report"]["props"]}
    order = [n for n in R.front_to_back(slots, R.cut_parts(slots))]
    gt = gt_names = None
    if spec.get("gt"):
        gt = np.array(Image.open(case / spec["gt"]))
        gt_names = spec["gt_names"]
    sc = score(R, res["labels"], names, props, res["joints"], alpha, picture, order, gt, gt_names)
    sc["frame"]["seconds"] = round(secs, 2)
    sc["frame"]["timings"] = res["report"]["timings"]
    dest = out / tag / case.name
    dest.mkdir(parents=True, exist_ok=True)
    Image.fromarray(res["labels"]).save(dest / "labels.png")
    (dest / "names.json").write_text(json.dumps(names))
    draw(R, picture, alpha, res["labels"], names, res["joints"], f"{case.name} · {tag}").save(
        dest / "overlay.png")
    (dest / "score.json").write_text(json.dumps(sc, indent=1))
    return sc


def table(runs: dict[str, dict[str, dict]]) -> str:
    keys = ["face", "hair", "own_mean", "own_min", "behind_mean", "iou_mean", "iou_min", "islands",
            "specks", "speck_px", "jag", "edge", "seconds"]
    lines = []
    cases = sorted({c for r in runs.values() for c in r})
    for c in cases:
        lines.append(f"\n**{c}**\n")
        lines.append("| metric | " + " | ".join(runs) + " |")
        lines.append("|---|" + "---|" * len(runs))
        for k in keys:
            vals = [runs[t].get(c, {}).get("frame", {}).get(k) for t in runs]
            if all(v is None for v in vals):
                continue
            lines.append(f"| {k} | " + " | ".join("–" if v is None else str(v) for v in vals) + " |")
    return "\n".join(lines)


def part_table(runs: dict[str, dict[str, dict]], case: str) -> str:
    tags = list(runs)
    parts = sorted({p for t in tags for p in runs[t].get(case, {}).get("parts", {})})
    lines = ["| part | " + " | ".join(f"own/behind/isl/iou {t}" for t in tags) + " |",
             "|---|" + "---|" * len(tags)]
    for p in parts:
        cells = []
        for t in tags:
            r = runs[t].get(case, {}).get("parts", {}).get(p, {})
            cells.append("/".join(str(r.get(k, "–")) for k in ("own", "behind", "islands", "iou")))
        lines.append(f"| {p} | " + " | ".join(cells) + " |")
    return "\n".join(lines)


def compare(out: Path, tags: list[str]) -> None:
    runs = {}
    for t in tags:
        runs[t] = {}
        for sc in sorted((out / t).glob("*/score.json")):
            runs[t][sc.parent.name] = json.loads(sc.read_text())
    md = table(runs)
    for c in sorted(runs[tags[0]]):
        md += f"\n\n{c} per part\n\n" + part_table(runs, c)
        ims = [Image.open(out / t / c / "overlay.png").convert("RGB") for t in tags]
        hh = max(i.height for i in ims)
        side = Image.new("RGB", (sum(i.width for i in ims), hh), (40, 40, 40))
        x = 0
        for i in ims:
            side.paste(i, (x, 0))
            x += i.width
        side.save(out / f"{c}.{'-'.join(tags)}.png")
    (out / f"compare.{'-'.join(tags)}.md").write_text(md, encoding="utf8")
    print(md)


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--cases", type=Path)
    ap.add_argument("--out", type=Path, required=True)
    ap.add_argument("--impl", type=Path, default=ATLAS)
    ap.add_argument("--tag", default="after")
    ap.add_argument("--only", default="")
    ap.add_argument("--compare", nargs="*", default=None)
    a = ap.parse_args()
    if a.compare:
        compare(a.out, a.compare)
        return
    if not os.environ.get("RIG_FROM_FRAME_MODELS"):
        raise SystemExit("Set RIG_FROM_FRAME_MODELS to the folder holding the SAM graphs.")
    R = load_impl(a.impl.resolve())
    for case in sorted(p for p in a.cases.iterdir() if (p / "case.json").is_file()):
        if a.only and case.name not in a.only.split(","):
            continue
        sc = run_case(R, case, a.out, a.tag)
        print(case.name, json.dumps(sc["frame"]))


if __name__ == "__main__":
    main()
