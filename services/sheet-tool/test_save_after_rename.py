"""Offline checks: Save under a name other than the folder the sprites were
uploaded to (no R2, no network).

    PYTHONPATH=".:../_shared" python3 test_save_after_rename.py   (from services/sheet-tool)

Needs Pillow (installed from requirements.txt in CI), like the other fixtures.

The bug: sprites are uploaded into `sheet_src/<name typed at upload>/` (the name
box starts as "newsheet"), the user then types the real name and Saves — and the
save looked in `sheet_src/<new name>/`, found it empty and reported every sprite
as missing. Save As of a loaded sheet failed the same way. The page now sends
the folder the sprites are in (`src_sheet`) and Save copies the canvas's sprites
into the new name's own folder (each sheet owns its copies). A REFUSED save must
leave nothing behind: no copies pushed to R2, none left in staging.
"""
from __future__ import annotations

import io
import os
import sys
import tempfile
import threading
from pathlib import Path

_STAGING = tempfile.mkdtemp(prefix="sheet-rename-save-")
os.environ["SHEET_STAGING"] = _STAGING
os.environ["SHEET_CLIENT"] = "invisible_wall"
os.environ["SHEET_PROJECT"] = "testproj"
# Versioning on (as in production) so refusals go through the real CAS path.
os.environ["R2_BUCKET"] = "fake-bucket"
os.environ.pop("SHEET_TOOL_SIGNING_SECRET", None)

from PIL import Image  # noqa: E402

import sheet_server  # noqa: E402
import storage  # noqa: E402

FAILED: list[str] = []
PREFIX = "invisible_wall/testproj"
ROOT = Path(_STAGING) / "invisible_wall" / "testproj"


def check(label: str, got, want) -> None:
    ok = got == want
    print(f"{'ok  ' if ok else 'FAIL'} {label}")
    if not ok:
        print(f"       got  {got!r}\n       want {want!r}")
        FAILED.append(label)


class FakeR2:
    """R2 as a dict with ETags and conditional puts; records every write."""

    def __init__(self) -> None:
        self.objs: dict[str, tuple[bytes, str]] = {}
        self.lock = threading.Lock()
        self.n = 0
        self.before_put = None          # hook(fake, key, if_match, if_none_match)

    def put(self, key, body, content_type=None, *, if_match=None, if_none_match=None):
        hook = self.before_put
        if hook:
            hook(self, key, if_match, if_none_match)
        with self.lock:
            cur = self.objs.get(key)
            if if_match and (cur is None or cur[1] != if_match):
                raise storage.Conflict(key)
            if if_none_match == "*" and cur is not None:
                raise storage.Conflict(key)
            self.n += 1
            etag = f'"etag{self.n}"'
            self.objs[key] = (bytes(body), etag)
            return etag

    def push_file(self, p, key) -> bool:
        if not Path(p).exists():
            return False
        self.put(key, Path(p).read_bytes())
        return True

    def get_with_etag(self, key):
        o = self.objs.get(key)
        return None if o is None else (o[0], o[1])

    def get(self, key):
        o = self.objs.get(key)
        return o[0] if o else None

    def get_strict(self, key):
        return self.get(key)

    def head(self, key):
        o = self.objs.get(key)
        return {"size": len(o[0]), "etag": o[1].strip('"'), "mtime": 0.0} if o else None

    def exists(self, key) -> bool:
        return key in self.objs

    def delete(self, key) -> None:
        self.objs.pop(key, None)

    def list_keys(self, prefix, complete=True):
        return [{"key": k, "size": len(v[0]), "mtime": 0.0}
                for k, v in sorted(self.objs.items()) if k.startswith(prefix)]

    def list_prefixes(self, prefix, complete=True):
        return []

    def pull_prefix(self, *a, **kw) -> int:
        return 0


FAKE = FakeR2()
for _name in ("get_with_etag", "put", "push_file", "get", "get_strict", "head", "exists",
              "delete", "list_keys", "list_prefixes", "pull_prefix"):
    setattr(storage, _name, getattr(FAKE, _name))


def png(w: int, h: int) -> bytes:
    buf = io.BytesIO()
    Image.new("RGBA", (w, h), (255, 0, 0, 255)).save(buf, format="PNG")
    return buf.getvalue()


def upload(sheet: str, names: list[str]) -> dict:
    return sheet_server.api_upload(
        {"sheet": sheet}, [{"filename": n, "data": png(16, 16)} for n in names])


def save(sheet: str, src_sheet: str, srcs: list[str], base: str = "") -> dict:
    """What the page's runExport posts: the typed name + the sprites' folder."""
    return sheet_server.api_export({
        "sheet": sheet, "src_sheet": src_sheet, "base_etag": base,
        "canvas_w": 64, "canvas_h": 64, "formats": {"manifest": True},
        "regions": [{"src": s, "name": Path(s).stem, "x": 16 * i, "y": 0, "w": 16, "h": 16}
                    for i, s in enumerate(srcs)],
    })


def pile(sheet: str) -> list[str]:
    d = ROOT / "sheet_src" / sheet
    return sorted(p.name for p in d.glob("*")) if d.is_dir() else []


def r2_keys(part: str) -> list[str]:
    return sorted(k for k in FAKE.objs if f"/{part}/" in k)


def man_key(s: str) -> str:
    return f"{PREFIX}/manifests/atlas_manifest_{s}.json"


def test_upload_then_rename_then_save() -> None:
    up = upload("newsheet", ["a.png", "b.png"])
    check("the upload lands in the name typed at upload time",
          ("error" in up, pile("newsheet")), (False, ["a.png", "b.png"]))

    res = save("renamed", "newsheet", ["a.png", "b.png"])
    check("Save under the new name succeeds", res.get("error") or res.get("conflict"), None)
    check("...the sprites are now in the new name's own folder",
          pile("renamed"), ["a.png", "b.png"])
    check("...and mirrored to R2 under it", r2_keys("sheet_src/renamed"),
          [f"{PREFIX}/sheet_src/renamed/a.png", f"{PREFIX}/sheet_src/renamed/b.png"])
    check("...the manifest landed", man_key("renamed") in FAKE.objs, True)
    check("...the upload folder is left as it was", pile("newsheet"), ["a.png", "b.png"])

    res = sheet_server.api_export({
        "sheet": "nosrc", "base_etag": "", "canvas_w": 64, "canvas_h": 64,
        "formats": {"manifest": True},
        "regions": [{"src": "a.png", "name": "a", "x": 0, "y": 0, "w": 16, "h": 16}]})
    check("a save that does not say where the sprites are still names them missing",
          "missing" in str(res.get("error")), True)


def test_refused_save_pushes_nothing() -> None:
    upload("pile2", ["c.png"])

    # 1. The new name is already taken -> EXISTS conflict before anything is composed.
    sheet_server.api_export({   # someone else's sheet, with its own (different) sprite
        "sheet": "taken", "base_etag": "", "canvas_w": 64, "canvas_h": 64,
        "formats": {"manifest": True}, "src_sheet": "pile2",
        "regions": [{"src": "c.png", "name": "c", "x": 0, "y": 0, "w": 16, "h": 16}]})
    upload("pile2", ["d.png"])      # on the canvas, not yet in "taken"'s folder
    before_keys, before_pile = sorted(FAKE.objs), pile("taken")
    res = save("taken", "pile2", ["c.png", "d.png"])
    check("a Save As onto a taken name is refused", res.get("reason"), "exists")
    check("...nothing was written to R2", sorted(FAKE.objs), before_keys)
    check("...and the copy was rolled back in staging", pile("taken"), before_pile)

    # 2. Refused at the manifest write (another container got there first): the
    #    page was composed, but nothing may reach R2.
    def other_container(fake, key, if_match, if_none_match):
        if key == man_key("raced") and if_none_match == "*":
            fake.before_put = None
            fake.put(key, b"{}")
    FAKE.before_put = other_container
    before_keys = sorted(FAKE.objs)
    res = save("raced", "pile2", ["c.png", "d.png"])
    FAKE.before_put = None
    new = sorted(set(FAKE.objs) - set(before_keys))
    check("a save refused at the manifest write is a conflict", res.get("conflict"), True)
    check("...no sprite or page of it reached R2", new, [man_key("raced")])
    check("...and the copies were rolled back in staging", pile("raced"), [])

    # 3. A sprite missing from the pile too: refused, nothing copied stays behind.
    before_keys = sorted(FAKE.objs)
    res = save("partial", "pile2", ["c.png", "gone.png"])
    check("a sprite missing from both folders is still reported",
          "gone.png" in str(res.get("error")), True)
    check("...nothing was written to R2", sorted(FAKE.objs), before_keys)
    check("...and the copy of the present one was rolled back", pile("partial"), [])


def test_save_as_of_loaded_sheet() -> None:
    got = sheet_server.api_load_sheet({"sheet": "renamed"})
    srcs = [r["src"] for r in got.get("regions") or []]
    check("the saved sheet loads with its sprites", sorted(srcs), ["a.png", "b.png"])
    res = save("copied", "renamed", srcs)
    check("Save As of the loaded sheet succeeds", res.get("error") or res.get("conflict"),
          None)
    check("...with its own copies of the sprites", pile("copied"), ["a.png", "b.png"])
    check("...the original keeps its own", pile("renamed"), ["a.png", "b.png"])

    res = save("copied", "../renamed", ["../a.png"], base=res.get("etag") or "")
    check("a path in src_sheet / src cannot reach outside the pile",
          "missing" in str(res.get("error")), True)


def test_canvas_sprite_wins_and_is_restored() -> None:
    """A same-named file already in the new name's folder (a leftover pile, or
    "Overwrite with mine") gives way to the canvas's sprite, and comes back if
    the save is refused."""
    upload("pile3", ["e.png"])
    canvas = (ROOT / "sheet_src" / "pile3" / "e.png").read_bytes()
    stale = png(8, 8)
    for s in ("left1", "left2"):
        (ROOT / "sheet_src" / s).mkdir(parents=True, exist_ok=True)
        (ROOT / "sheet_src" / s / "e.png").write_bytes(stale)

    def other_container(fake, key, if_match, if_none_match):
        if key == man_key("left1") and if_none_match == "*":
            fake.before_put = None
            fake.put(key, b"{}")
    FAKE.before_put = other_container
    res = save("left1", "pile3", ["e.png"])
    FAKE.before_put = None
    check("a refused save over a leftover sprite is a conflict", res.get("conflict"), True)
    check("...and puts the leftover back in staging",
          (ROOT / "sheet_src" / "left1" / "e.png").read_bytes(), stale)

    res = save("left2", "pile3", ["e.png"])
    check("a save over a leftover sprite succeeds", res.get("error") or res.get("conflict"),
          None)
    check("...with the canvas's sprite in staging",
          (ROOT / "sheet_src" / "left2" / "e.png").read_bytes(), canvas)
    check("...and in R2", FAKE.get(f"{PREFIX}/sheet_src/left2/e.png"), canvas)


def test_copy_failing_halfway_leaves_nothing() -> None:
    upload("pile4", ["f.png", "g.png"])
    before_keys = sorted(FAKE.objs)
    write = Path.write_bytes

    def flaky(self, data):
        if self.name == "g.png" and self.parent.name == "broken":
            raise OSError("disk full")
        return write(self, data)
    Path.write_bytes = flaky
    try:
        sheet_server.api_export({
            "sheet": "broken", "src_sheet": "pile4", "base_etag": "",
            "canvas_w": 64, "canvas_h": 64, "formats": {"manifest": True},
            "regions": [{"src": s, "name": Path(s).stem, "x": 16 * i, "y": 0,
                         "w": 16, "h": 16} for i, s in enumerate(["f.png", "g.png"])]})
        raised = False
    except OSError:
        raised = True
    finally:
        Path.write_bytes = write
    check("a copy that fails halfway fails the save", raised, True)
    check("...leaves no copy in staging", pile("broken"), [])
    check("...and writes nothing to R2", sorted(FAKE.objs), before_keys)


def main() -> int:
    test_upload_then_rename_then_save()
    test_refused_save_pushes_nothing()
    test_save_as_of_loaded_sheet()
    test_canvas_sprite_wins_and_is_restored()
    test_copy_failing_halfway_leaves_nothing()
    print()
    if FAILED:
        print(f"{len(FAILED)} FAILED: " + ", ".join(FAILED))
        return 1
    print("all save-after-rename fixtures pass")
    return 0


if __name__ == "__main__":
    sys.exit(main())
