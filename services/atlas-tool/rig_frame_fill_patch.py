"""Frame to rig: the patch fill, a CPU fill of what a part hides that copies the part's own pixels.

🦴 Create rig's CPU fill (`rig_frame_parts.cpu_fill`, Telea) smears the part's colours into what it
hides: the outline is right, the inside soft. This fills that area with patches of the part's own
opaque pixels instead (OpenCV's shift-map, `cv2.xphoto.INPAINT_SHIFTMAP`, opencv-contrib, Apache-2.0):
crisp, the art's own colours and line work, no smear, though now and then a patch from the wrong
place (hair on a cheek). Measured on the F3 cases (docs/design/frame-to-rig.md §12 F3): a T6 head band
got 4.88 of the art's 4.98 fine detail where Telea kept 1.11; a fixture cut's 13 parts took 18 s.

It runs in a child process (`capped`) so a part that takes too long is stopped at its time cap: one
OpenCV call cannot be interrupted in a thread. The child is this file run as a script, the arrays
passed in and back as .npz files in a temporary folder: not pipes, which on Windows are written in the
caller's thread before its timeout starts counting.
"""
from __future__ import annotations

import os
import signal
import subprocess
import sys
import tempfile
from pathlib import Path

import numpy as np


class Failed(RuntimeError):
    """The patch fill did not finish: the part keeps its CPU fill."""


def patch_fill(rgb: np.ndarray, made: np.ndarray, opaque: np.ndarray) -> np.ndarray:
    """`rgb` (H×W×3 uint8) with its `made` pixels filled from its opaque pixels that are not made.
    Raises ValueError when there is nothing to copy from."""
    import cv2

    known = opaque & ~made
    if not known.any():
        raise ValueError("the part shows no pixels of its own to copy from")
    src = np.ascontiguousarray(cv2.cvtColor(np.ascontiguousarray(rgb), cv2.COLOR_RGB2BGR))
    dst = np.zeros_like(src)
    cv2.xphoto.inpaint(src, known.astype(np.uint8) * 255, dst, cv2.xphoto.INPAINT_SHIFTMAP)
    out = rgb.copy()
    out[made] = cv2.cvtColor(dst, cv2.COLOR_BGR2RGB)[made]
    return out


def _command() -> list[str]:
    """The child: this file run as a script, isolated from the caller's working directory."""
    return [sys.executable, "-I", str(Path(__file__).resolve())]


def capped(rgb: np.ndarray, made: np.ndarray, opaque: np.ndarray, timeout: float) -> np.ndarray:
    """`patch_fill` in a child process, stopped after `timeout` seconds. `Failed` saying why when it
    times out, fails or answers something that is not the filled canvas."""
    posix = os.name == "posix"
    with tempfile.TemporaryDirectory(prefix="rig-patch-") as tmp:
        src, dst = Path(tmp) / "in.npz", Path(tmp) / "out.npz"
        np.savez(src, rgb=rgb, made=made, opaque=opaque)
        proc = subprocess.Popen([*_command(), str(src), str(dst)], stdin=subprocess.DEVNULL,
                                stdout=subprocess.DEVNULL, stderr=subprocess.PIPE,
                                start_new_session=posix)
        try:
            _, stderr = proc.communicate(timeout=timeout)
        except subprocess.TimeoutExpired as e:
            _kill(proc, posix)
            raise Failed(f"the patch fill took longer than {int(timeout)} s") from e
        if proc.returncode != 0:
            tail = stderr.decode("utf-8", "replace").strip().splitlines()[-1:] or ["no reason given"]
            raise Failed(f"the patch fill failed ({tail[0][:200]})")
        try:
            with np.load(dst) as got:
                out = got["rgb"]
        except Exception as e:  # noqa: BLE001 — whatever the child wrote, it is not a picture
            raise Failed(f"the patch fill answered no picture ({e})") from e
    if out.shape != rgb.shape or out.dtype != np.uint8:
        raise Failed("the patch fill answered a picture of another size")
    return out


def _kill(proc: subprocess.Popen, posix: bool) -> None:
    """The child stopped at once with every process it started, so none holds its pipes open past the
    cap (a Windows venv's python.exe is a stub that starts the real interpreter): on POSIX the child
    leads its own session and the whole group goes; on Windows its process tree."""
    try:
        if posix:
            os.killpg(proc.pid, signal.SIGKILL)
        else:
            subprocess.run(["taskkill", "/F", "/T", "/PID", str(proc.pid)], capture_output=True,
                           timeout=10, check=False)
    except (ProcessLookupError, PermissionError, OSError, subprocess.TimeoutExpired):
        proc.kill()
    try:
        proc.communicate(timeout=5)
    except (subprocess.TimeoutExpired, ValueError, OSError):
        pass


def _main(src: str, dst: str) -> None:
    with np.load(src) as data:
        rgb, made, opaque = data["rgb"], data["made"].astype(bool), data["opaque"].astype(bool)
    np.savez(dst, rgb=patch_fill(rgb, made, opaque))


if __name__ == "__main__":
    _main(sys.argv[1], sys.argv[2])
