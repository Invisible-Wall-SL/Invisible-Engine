"""Every node our own graphs use is one the RunPod worker has (offline).

ComfyUI refuses a graph at its FIRST unknown node and the serverless worker can't be asked what it
has, so a missing pack shows up one failed render at a time. `fixtures/worker_nodes.json` says which
pack each node is from; here each graph is held to it, and each pack to nodes.json's `prod` list.

Run:  PYTHONPATH=".:../_shared" python3 test_worker_nodes.py   (from services/atlas-tool)
"""
from __future__ import annotations

import json
import re
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
NODES = json.loads((HERE / "fixtures" / "worker_nodes.json").read_text(encoding="utf-8"))["nodes"]
PACKS = {n["name"] for n in json.loads(
    (HERE.parent / "atlas-comfy-pod" / "nodes.json").read_text(encoding="utf-8"))["nodes"]
    if n.get("prod")}
# The modules whose Python states a graph.
BUILDERS = ("batch_atlas.py", "rig_frame_fill.py", "rig_frame_matte.py")


def used() -> dict[str, set[str]]:
    out: dict[str, set[str]] = {}
    for f in sorted((HERE / "blueprints_src").glob("*/workflow.json")):
        for node in json.loads(f.read_text(encoding="utf-8")).values():
            out.setdefault(node["class_type"], set()).add(f"blueprint {f.parent.name}")
    for name in BUILDERS:
        for cls in re.findall(r'"class_type":\s*"([^"]+)"', (HERE / name).read_text(encoding="utf-8")):
            out.setdefault(cls, set()).add(name)
    return out


if __name__ == "__main__":
    failed = 0
    graphs = used()
    for cls, where in sorted(graphs.items()):
        pack = NODES.get(cls)
        if pack is None:
            failed += 1
            print(f"FAIL '{cls}' ({', '.join(sorted(where))}) is not in fixtures/worker_nodes.json")
        elif pack != "core" and pack not in PACKS:
            failed += 1
            print(f"FAIL '{cls}' ({', '.join(sorted(where))}) needs {pack}, which nodes.json does "
                  "not give the worker")
    print(f"\n{len(graphs)} node types checked, {failed} failed")
    sys.exit(1 if failed else 0)
