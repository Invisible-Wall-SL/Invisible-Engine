"""Offline guard for the Concept Board's reference folder (no R2, no ComfyUI).

Run:  PYTHONPATH=".;../_shared" py test_board_refs.py   (from services/atlas-tool)

Invisible Concept Board (the launcher, docs/design/invisible-concept-board.md) copies a
picture to `<client>/<project>/input/refs/board/<name>` when its author sends it here.
A region then takes it as its style_ref or shape_ref like any other reference. Checked:

  * the launcher writes to the folder this tool names;
  * the R2 picker refreshes that folder before it lists it, for the two reference
    fields and not for the others, so a picture sent a minute ago is there to pick;
  * a failed refresh still lets the picker open.

A render needs nothing new: a reference missing from staging is already fetched by its
key (`batch_atlas._locate_ref_in_staging`).

ASCII only in the labels (cp1252 consoles).
"""
from __future__ import annotations

import os
import sys
import tempfile
from pathlib import Path

os.environ["ATLAS_STAGING"] = tempfile.mkdtemp(prefix="board-refs-")

import batch_atlas as ba  # noqa: E402
import ui_server  # noqa: E402

FAILED: list[str] = []
PASSED: list[str] = []


def check(label: str, got, want) -> None:
    if got == want:
        PASSED.append(label)
    else:
        FAILED.append(label)
        print(f"FAIL {label}\n     got  {got!r}\n     want {want!r}")


def test_the_launcher_and_this_tool_name_one_folder() -> None:
    launcher = (Path(__file__).resolve().parents[2] / "apps" / "launcher-api" / "src"
                / "lib" / "board" / "boardDoc.ts").read_text(encoding="utf-8")
    check("the launcher sends board pictures to the folder this tool reads",
          f"export const BOARD_REF_FOLDER = '{ba.BOARD_REF_FOLDER}';" in launcher, True)


def test_the_picker_refreshes_the_board_folder() -> None:
    pulled: list[tuple[str, str]] = []
    real_resolve = ui_server.project_paths.resolve
    real_pull = ui_server.storage.pull_prefix
    real_lazy = ui_server.project_paths.ensure_lazy
    ui_server.project_paths.resolve = (
        lambda: {**real_resolve(), "r2_project_prefix": "acme/game"})
    ui_server.project_paths.ensure_lazy = lambda *_a, **_k: None
    ui_server.storage.pull_prefix = (
        lambda prefix, dest, root: pulled.append((prefix, root)) or 0)
    try:
        handler = object.__new__(ui_server.Handler)
        for key in ("style_ref", "shape_ref"):
            pulled.clear()
            handler._fsbrowse("", key)
            check(f"picking a {key} pulls the board folder first", pulled,
                  [(f"acme/game/input/{ba.BOARD_REF_FOLDER}/", "acme/game/")])
        pulled.clear()
        handler._fsbrowse("", "pose_ref")
        check("picking a pose pulls the pose folder, not the board's", pulled,
              [(f"acme/game/input/{ba.POSE_REF_FOLDER}/", "acme/game/")])
        pulled.clear()
        handler._fsbrowse("", "atlas_file")
        check("another field pulls neither", pulled, [])

        def broken(*_a, **_k):
            raise RuntimeError("R2 is down")
        ui_server.storage.pull_prefix = broken
        out = handler._fsbrowse("", "style_ref")
        check("a failed refresh still opens the picker", isinstance(out, bytes), True)
    finally:
        ui_server.project_paths.resolve = real_resolve
        ui_server.project_paths.ensure_lazy = real_lazy
        ui_server.storage.pull_prefix = real_pull


if __name__ == "__main__":
    for name, fn in sorted(globals().items()):
        if name.startswith("test_") and callable(fn):
            fn()
    print(f"{len(PASSED)} passed, {len(FAILED)} failed")
    sys.exit(1 if FAILED else 0)
