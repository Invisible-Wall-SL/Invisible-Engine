"""The frame to rig browser gates' atlas-tool: the SHIPPED `rig_frame_fill.check` (the parts as a redraw
would be made on them now) and the parts job's canvases (`rig_frame_parts.build` + `take_redraws`, what
🦴 Create rig's sheet packs), run on a fake R2 the gate hands over on stdin as JSON —
`{mode: "check" | "parts", prefix, payload, objects: {key: base64}}` — and answered as JSON on stdout.
`parts` answers each part's report with its canvas's print (`canvas`) and the redraws taken (`gpu`).
Run by tools/rigger-spike/frame-rig-stale-browser.mjs (F2R_PYTHON: the Python with atlas-tool's
requirements, e.g. `py -3.9`)."""
from __future__ import annotations

import base64
import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
sys.path[:0] = [str(ROOT / "services" / "atlas-tool"), str(ROOT / "services" / "_shared")]

import rig_frame_fill as F  # noqa: E402
import rig_frame_parts as P  # noqa: E402


def main() -> None:
    req = json.load(sys.stdin)
    objects = {k: base64.b64decode(v) for k, v in req["objects"].items()}
    prefix, payload = req["prefix"], req["payload"]
    if req["mode"] == "check":
        F.storage.get = objects.get
        out = F.check(payload, prefix=prefix)
    else:
        v = P.validate(payload, sheet=False)
        made, _ = P.build(v, project_prefix=prefix, get=objects.get)
        taken = P.take_redraws(made, v, f"{prefix}/rig-from-frame/{v['job']}", objects.get)
        out = {"gpu": taken, "parts": {
            n: {**made["report"][n], "canvas": F.canvas_print(im, made["known"][n])}
            for n, im in made["images"].items()}}
    sys.stdout.write(json.dumps(out))


main()
