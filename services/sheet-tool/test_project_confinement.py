"""Offline guard: behind the launch gate the Sheet Maker loads nothing from outside
the caller's project (docs/reports/2026-12-21-python-tools-authorization.md, T4).

    py test_project_confinement.py     (from services/sheet-tool, PYTHONPATH=../_shared:.)

What must hold, with a signing secret set:

  1. `/api/load` with the absolute path of another project's manifest answers
     "File not found" and slices nothing into the caller's uploads; the same
     for a file of the container's own; a manifest of the caller's own project
     loads as before;
  2. a manifest whose page image, or a region's `output_override`, names a file
     outside the project (absolute, or climbing with `..`) does not get it: the
     other project's art never reaches the caller's uploads;
  3. with no gate (local dev) a path still means the artist's own disk.

ASCII only in the labels (cp1252 console).
"""
from __future__ import annotations

import json
import os
import tempfile
from pathlib import Path

os.environ["SHEET_STAGING"] = tempfile.mkdtemp(prefix="sheet-confinement-")
os.environ["SHEET_CLIENT"] = "acme"
os.environ["SHEET_PROJECT"] = "slots_one"

from PIL import Image  # noqa: E402

import cloud_paths as project_paths  # noqa: E402
import sheet_server as s  # noqa: E402
import storage  # noqa: E402
from iw_common.testkit import Suite  # noqa: E402

t = Suite()
SIGNING = "test-signing-secret-0123456789"
OUTSIDE = Path(tempfile.mkdtemp(prefix="outside-"))
(OUTSIDE / "environ.json").write_text('{"R2_SECRET_ACCESS_KEY": "do-not-serve-this"}',
                                      encoding="utf-8")


class _NoR2:
    """Every read misses and every write is dropped: staging is all there is."""

    NAMES = ("get", "get_strict", "get_with_etag", "put", "push_file", "pull_prefix",
             "list_keys")

    def __enter__(self):
        self.real = {k: getattr(storage, k) for k in self.NAMES if hasattr(storage, k)}
        for k in self.real:
            setattr(storage, k, (lambda *a, **kw: []) if k == "list_keys"
                    else (lambda *a, **kw: None))
        return self

    def __exit__(self, *exc):
        for k, v in self.real.items():
            setattr(storage, k, v)


class _Signed:
    def __enter__(self):
        self.was = os.environ.get("SHEET_TOOL_SIGNING_SECRET")
        os.environ["SHEET_TOOL_SIGNING_SECRET"] = SIGNING
        return self

    def __exit__(self, *exc):
        if self.was is None:
            os.environ.pop("SHEET_TOOL_SIGNING_SECRET", None)
        else:
            os.environ["SHEET_TOOL_SIGNING_SECRET"] = self.was


def _sheet(project: str, name: str, color: tuple, image_ref: str | None = None) -> Path:
    """A packed sheet in `project`: an 8x8 page with one region, and its manifest."""
    project_paths.set_context("acme", project)
    pp = project_paths.resolve()
    man_dir = Path(pp["manifest_dir"])
    man_dir.mkdir(parents=True, exist_ok=True)
    page = man_dir / f"{name}.png"
    Image.new("RGBA", (8, 8), color).save(page)
    mp = man_dir / f"atlas_manifest_{name}.json"
    mp.write_text(json.dumps({
        "atlas": {"source_image": image_ref if image_ref is not None else page.name,
                  "width": 8, "height": 8},
        "regions": [{"name": "H1", "x": 0, "y": 0, "w": 8, "h": 8}],
    }), encoding="utf-8")
    return mp


def _uploads(sheet: str) -> list[str]:
    return sorted(p.name for p in s.uploads_dir(sheet).glob("*.png"))


def _pixel(sheet: str, name: str = "H1.png") -> tuple:
    with Image.open(s.uploads_dir(sheet) / name) as im:
        return im.convert("RGBA").getpixel((0, 0))


def test_load_takes_only_the_projects_own_paths() -> None:
    theirs = _sheet("other", "Theirs", (255, 0, 0, 255))
    mine = _sheet("slots_one", "Mine", (0, 255, 0, 255))
    with _NoR2(), _Signed():
        project_paths.set_context("acme", "slots_one")
        got = s.api_load({"sheet": "probe1", "path": str(theirs)})
        t.check("another project's manifest by absolute path is not found",
                (str(got.get("error", ""))[:14], _uploads("probe1")), ("File not found", []))
        up = os.path.relpath(theirs, Path(project_paths.resolve()["staging_root"]))
        got = s.api_load({"sheet": "probe2", "path": up})
        t.check("...nor by a relative path that climbs",
                (str(got.get("error", ""))[:14], _uploads("probe2")), ("File not found", []))
        got = s.api_load({"sheet": "probe3", "path": str(OUTSIDE / "environ.json")})
        t.check("a file of the container's own is not found, and not quoted",
                (str(got.get("error", ""))[:14], "do-not-serve" in json.dumps(got)),
                ("File not found", False))
        got = s.api_load({"sheet": "own", "path": str(mine)})
        t.check("the project's own manifest loads as before",
                (got.get("error"), got.get("count"), _pixel("own")),
                (None, 1, (0, 255, 0, 255)))


def test_a_manifest_cannot_point_outside() -> None:
    theirs = _sheet("other", "Theirs", (255, 0, 0, 255))
    their_page = theirs.with_name("Theirs.png")
    with _NoR2(), _Signed():
        mine = _sheet("slots_one", "Borrow", (0, 255, 0, 255), image_ref=str(their_page))
        project_paths.set_context("acme", "slots_one")
        got = s.api_load({"sheet": "borrow", "path": str(mine)})
        t.check("a page image named by absolute path outside is not sliced",
                (got.get("error") is None and _pixel("borrow") == (255, 0, 0, 255)), False)
        input_dir = Path(project_paths.resolve()["input_dir"])
        for label, ref in (("absolute", str(their_page)),
                           ("..", os.path.relpath(their_page, input_dir))):
            t.check(f"output_override ({label}) outside resolves to nothing",
                    s._override_image_path({"output_override": ref}, input_dir), None)
        own = input_dir / "refs" / "useroutput_H1.png"
        own.parent.mkdir(parents=True, exist_ok=True)
        Image.new("RGBA", (4, 4), (0, 0, 255, 255)).save(own)
        t.check("output_override inside the project still resolves",
                s._override_image_path({"output_override": "refs/useroutput_H1.png"},
                                       input_dir), own)


def test_open_mode_is_unchanged() -> None:
    theirs = _sheet("other", "Theirs", (255, 0, 0, 255))
    was = {k: os.environ.pop(k, None) for k in
           ("SHEET_TOOL_SIGNING_SECRET", "RAILWAY_ENVIRONMENT", "RAILWAY_ENVIRONMENT_NAME",
            "RAILWAY_PROJECT_ID")}
    try:
        with _NoR2():
            project_paths.set_context("acme", "slots_one")
            t.check("with no gate a path is the artist's own file",
                    s._in_project(theirs), theirs)
            os.environ["RAILWAY_ENVIRONMENT"] = "production"
            t.check("on Railway it is confined even with no secret",
                    s._in_project(theirs), None)
    finally:
        os.environ.pop("RAILWAY_ENVIRONMENT", None)
        for k, v in was.items():
            if v is not None:
                os.environ[k] = v


if __name__ == "__main__":
    t.run(test_load_takes_only_the_projects_own_paths, test_a_manifest_cannot_point_outside,
          test_open_mode_is_unchanged)
    t.exit("test_project_confinement")
