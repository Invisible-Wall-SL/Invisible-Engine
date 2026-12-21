"""Offline guard: behind the launch gate, nothing a signed-in author types resolves
outside their own project (docs/reports/2026-12-21-python-tools-authorization.md,
T1-T3).

Run:  PYTHONPATH=".;../_shared" py test_project_confinement.py   (from services/atlas-tool)

What must hold, with a signing secret set:

  1. a region's `style_ref` / `shape_ref` naming an absolute path (the process's
     own files) or climbing out with `..` (another client's staged art) is not
     served by `/fullref` or `/ref`, in either the plain or the `sheets/` form;
     a ref inside the project, relative or absolute, is served as before;
  2. the engine's resolvers agree: `output_override`, `atlas.atlas_file`,
     `atlas.source_image` and a LoadImage ref outside the project resolve to
     nothing, so a render or a compose cannot read them either;
  3. a ref-mutating route refuses a region name with a `..` segment before it
     writes a file; a rig-style name with a `/` is still a name;
  4. a live video session is reachable only from its own project: another
     project's caller cannot read, stop, re-run or drop it by id;
  5. with no gate (local dev) an absolute path still means the artist's disk.

ASCII only in the labels (cp1252 console).
"""
from __future__ import annotations

import base64
import http.client
import io
import json
import os
import tempfile
import threading
import time
from http.server import ThreadingHTTPServer
from pathlib import Path

os.environ["ATLAS_STAGING"] = tempfile.mkdtemp(prefix="confinement-")

from PIL import Image  # noqa: E402

import batch_atlas  # noqa: E402
import cloud_paths as project_paths  # noqa: E402
import storage  # noqa: E402
import ui_server as u  # noqa: E402
import video_runner  # noqa: E402
from iw_common import launch  # noqa: E402
from iw_common.testkit import Suite  # noqa: E402

t = Suite()
SIGNING = "test-signing-secret-0123456789"
MAIN = "atlas_manifest_main.json"
OUTSIDE = Path(tempfile.mkdtemp(prefix="outside-"))
SECRET = OUTSIDE / "environ"
SECRET.write_bytes(b"R2_SECRET_ACCESS_KEY=do-not-serve-this")


def _png(color: tuple) -> bytes:
    buf = io.BytesIO()
    Image.new("RGBA", (8, 8), color).save(buf, "PNG")
    return buf.getvalue()


class _Bucket:
    """storage over a dict, as much of it as these routes touch."""

    NAMES = ("put", "get", "get_strict", "get_with_etag", "push_file", "list_keys", "delete")

    def __init__(self) -> None:
        self.objects: dict[str, bytes] = {}
        self.etags: dict[str, str] = {}
        self.real = {k: getattr(storage, k) for k in self.NAMES}

    def put(self, key, body, content_type=None, *, if_match=None, if_none_match=None):
        if if_none_match == "*" and key in self.objects:
            raise storage.Conflict(key)
        if if_match and self.etags.get(key) != if_match:
            raise storage.Conflict(key)
        self.objects[key] = bytes(body)
        self.etags[key] = f'"{len(self.etags) + 1}"'
        return self.etags[key]

    def get(self, key):
        return self.objects.get(key)

    def get_strict(self, key):
        return self.objects.get(key)

    def get_with_etag(self, key):
        return (self.objects[key], self.etags[key]) if key in self.objects else None

    def push_file(self, path, key):
        self.put(key, Path(path).read_bytes())
        return True

    def list_keys(self, prefix):
        return [{"key": k} for k in sorted(self.objects) if k.startswith(prefix)]

    def delete(self, key):
        self.objects.pop(key, None)
        return True

    def __enter__(self):
        for k in self.NAMES:
            setattr(storage, k, getattr(self, k))
        return self

    def __exit__(self, *exc):
        for k, v in self.real.items():
            setattr(storage, k, v)


class _Signed:
    """The tool behind its gate, and one author's api token per project."""

    def __enter__(self):
        self.was = os.environ.get("ATLAS_TOOL_SIGNING_SECRET")
        os.environ["ATLAS_TOOL_SIGNING_SECRET"] = SIGNING
        self.srv = ThreadingHTTPServer(("127.0.0.1", 0), u.Handler)
        threading.Thread(target=self.srv.serve_forever, daemon=True).start()
        self.port = self.srv.server_address[1]
        return self

    def __exit__(self, *exc):
        self.srv.shutdown()
        if self.was is None:
            os.environ.pop("ATLAS_TOOL_SIGNING_SECRET", None)
        else:
            os.environ["ATLAS_TOOL_SIGNING_SECRET"] = self.was

    def token(self, project: str = "slots_one") -> dict:
        now = int(time.time())
        return {launch.LAUNCH_HEADER: launch.sign(SIGNING, {
            "v": 1, "typ": "api", "aud": "atlas", "sub": "u_alice", "uid": "u-1",
            "name": "Alice", "role": "artist", "client": "acme", "project": project,
            "caps": [], "iat": now, "exp": now + 120})}

    def req(self, method: str, path: str, body: dict | None = None,
            project: str = "slots_one") -> tuple[int, bytes]:
        c = http.client.HTTPConnection("127.0.0.1", self.port, timeout=30)
        c.request(method, path, headers=self.token(project),
                  body=json.dumps(body).encode() if body is not None else None)
        r = c.getresponse()
        out = (r.status, r.read())
        c.close()
        return out


def _seed() -> Path:
    """acme/slots_one with one region and one ref of its own; acme/other, a
    second project on the same container, with art the first must never see.
    Returns that other project's image."""
    project_paths.set_context("acme", "other")
    theirs = Path(str(u.INPUT_DIR)) / "refs" / "theirs.png"
    theirs.parent.mkdir(parents=True, exist_ok=True)
    theirs.write_bytes(_png((255, 0, 0, 255)))
    project_paths.set_context("acme", "slots_one")
    u.MANIFEST_DIR.mkdir(parents=True, exist_ok=True)
    (u.MANIFEST_DIR / MAIN).write_text(json.dumps({
        "atlas": {"layout": "pack"}, "regions": [{"name": "H1", "prompt": "a crown"}],
    }), encoding="utf-8")
    u.CONFIG_PATH.write_text(json.dumps({"manifest_path": MAIN, "pipeline": "sdxl"}),
                             encoding="utf-8")
    mine = Path(str(u.INPUT_DIR)) / "refs" / "mine.png"
    mine.parent.mkdir(parents=True, exist_ok=True)
    mine.write_bytes(_png((0, 255, 0, 255)))
    return theirs


def _set_ref(s: _Signed, field: str, value: str) -> None:
    st, _ = s.req("POST", "/saveadv", {"name": "H1", "fields": {field: value}})
    assert st == 200, st


def _served(s: _Signed, route: str = "/fullref/H1") -> tuple[str, bytes]:
    c = http.client.HTTPConnection("127.0.0.1", s.port, timeout=30)
    c.request("GET", route, headers=s.token())
    r = c.getresponse()
    out = (r.getheader("Content-Type") or "", r.read())
    c.close()
    return out


# --- 1. the card's ref routes ----------------------------------------------------

def test_ref_routes_stay_in_the_project() -> None:
    theirs = _seed()
    staging = Path(str(u.STAGING_ROOT)).resolve()
    up = os.path.relpath(theirs, Path(str(u.INPUT_DIR)))
    with _Bucket(), _Signed() as s:
        for label, ref in (
                ("an absolute path outside the project", str(SECRET)),
                ("another project's art by absolute path", str(theirs)),
                ("another project's art by ..", up),
                ("a sheets/ ref that climbs out",
                 "sheets/" + os.path.relpath(SECRET, staging / "sheets"))):
            for field in ("style_ref", "shape_ref"):
                _set_ref(s, "style_ref", "")
                _set_ref(s, "shape_ref", "")
                _set_ref(s, field, ref)
                ctype, body = _served(s)
                t.check(f"{field} = {label}: /fullref serves no file",
                        (ctype, b"do-not-serve" in body, body == theirs.read_bytes()),
                        ("image/svg+xml", False, False))
                ctype, _ = _served(s, "/ref/H1")
                t.check("...nor does /ref", ctype, "image/svg+xml")
        _set_ref(s, "shape_ref", "")
        mine = Path(str(u.INPUT_DIR)) / "refs" / "mine.png"
        for label, ref in (("relative", "refs/mine.png"), ("absolute", str(mine))):
            _set_ref(s, "style_ref", ref)
            t.check(f"a ref inside the project ({label}) is served as before",
                    _served(s), ("image/png", mine.read_bytes()))


# --- 2. the engine's resolvers ---------------------------------------------------

def test_engine_resolvers_stay_in_the_project() -> None:
    theirs = _seed()
    up = os.path.relpath(theirs, Path(str(u.INPUT_DIR)))
    mp = Path(str(u.MANIFEST_DIR)) / MAIN
    with _Bucket(), _Signed():
        project_paths.set_context("acme", "slots_one")
        for label, ref in (("absolute", str(theirs)), ("..", up)):
            t.check(f"output_override ({label}) outside resolves to nothing",
                    batch_atlas.override_image_path({"output_override": ref}), None)
            t.check(f"a LoadImage ref ({label}) outside resolves to nothing",
                    batch_atlas._locate_ref_in_staging(ref), None)
            t.check(f"the GPT reference ({label}) outside is not used",
                    batch_atlas.gpt_reference_image({"style_ref": ref}), None)
            cands = batch_atlas.source_image_candidates(
                {"atlas": {"source_image": ref}}, None, "")
            t.check(f"atlas.source_image ({label}) outside is no candidate",
                    [c for c in cands if c.exists() and c.resolve() == theirs.resolve()], [])
        got = batch_atlas.atlas_file_path({"atlas": {"atlas_file": str(SECRET)}}, mp)
        t.check("atlas.atlas_file outside is not the bound .atlas",
                got is not None and got.resolve() == SECRET.resolve(), False)
        t.check("a write-through hydrate cannot land outside the project",
                batch_atlas.in_project(Path(str(u.STAGING_ROOT)) / "sheets" / ".." / ".." / "x"),
                None)
        mine = Path(str(u.INPUT_DIR)) / "refs" / "mine.png"
        t.check("output_override inside the project still resolves",
                batch_atlas.override_image_path({"output_override": "refs/mine.png"}), mine)
        t.check("a LoadImage ref inside the project still resolves",
                batch_atlas._locate_ref_in_staging("refs/mine.png"), mine)


# --- 3. region names that climb ----------------------------------------------------

def test_region_name_cannot_climb() -> None:
    _seed()
    data = base64.b64encode(_png((0, 0, 255, 255))).decode()
    with _Bucket() as b, _Signed() as s:
        for route in ("/setref", "/setoutput"):
            for name in ("../../../other/input/refs/theirs", "x/../../y", "..\\..\\y"):
                st, body = s.req("POST", route, {"name": name, "data": data})
                t.check(f"{route} refuses the name {name!r}", st, 400)
        t.check("...and nothing was stored", sorted(b.objects), [])
        st, body = s.req("POST", "/setoutput", {"name": "H1", "data": data})
        t.check("a plain region name is still accepted", (st, "Using your image" in body.decode()),
                (200, True))
        t.check("a rig-style name with a slash is still a name",
                (u._climbs("symbols/h1"), u._climbs("H1"), u._climbs("a..b")),
                (False, False, False))


# --- 4. live video sessions --------------------------------------------------------

def test_live_video_session_is_per_project() -> None:
    _seed()
    sid = "20261221_101500_ab12"
    theirs = {"id": sid, "client": "acme", "project": "other", "status": "running",
              "prompt": "their unreleased character", "cancel": False, "variations": [],
              "_blueprint": {}}
    with _Bucket(), _Signed() as s:
        with video_runner._LOCK:
            video_runner._SESSIONS[sid] = theirs
        try:
            st, body = s.req("GET", f"/video/status?session={sid}")
            t.check("another project's live session cannot be read by id",
                    (st, b"unreleased" in body), (404, False))
            st, body = s.req("POST", "/video/cancel", {"session": sid})
            t.check("...nor stopped", (theirs["cancel"], b"No such session" in body),
                    (False, True))
            st, body = s.req("POST", "/video/add", {"session": sid, "count": 1})
            t.check("...nor re-run", b"No such session" in body, True)
            theirs["status"] = "done"
            s.req("POST", "/video/delete", {"session": sid})
            with video_runner._LOCK:
                t.check("...nor dropped from memory", video_runner._SESSIONS.get(sid) is theirs,
                        True)
            st, body = s.req("GET", f"/video/status?session={sid}", project="other")
            t.check("its own project still reads it",
                    (st, json.loads(body).get("prompt")), (200, "their unreleased character"))
        finally:
            with video_runner._LOCK:
                video_runner._SESSIONS.pop(sid, None)


# --- 5. local dev ------------------------------------------------------------------

def test_open_mode_is_unchanged() -> None:
    theirs = _seed()
    was = {k: os.environ.pop(k, None) for k in
           ("ATLAS_TOOL_SIGNING_SECRET", "RAILWAY_ENVIRONMENT", "RAILWAY_ENVIRONMENT_NAME",
            "RAILWAY_PROJECT_ID")}
    try:
        t.check("with no gate, paths are not confined", batch_atlas.paths_confined(), False)
        t.check("...so an absolute ref is the artist's own file",
                u._resolve_region_ref(str(theirs)), theirs)
        os.environ["RAILWAY_ENVIRONMENT"] = "production"
        t.check("on Railway they are confined even with no secret",
                (batch_atlas.paths_confined(), u._resolve_region_ref(str(theirs))),
                (True, None))
    finally:
        os.environ.pop("RAILWAY_ENVIRONMENT", None)
        for k, v in was.items():
            if v is not None:
                os.environ[k] = v


if __name__ == "__main__":
    t.run(test_ref_routes_stay_in_the_project, test_engine_resolvers_stay_in_the_project,
          test_region_name_cannot_climb, test_live_video_session_is_per_project,
          test_open_mode_is_unchanged)
    t.exit("test_project_confinement")
