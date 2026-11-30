"""Bounded subprocess supervision, independent of the API and its credentials."""
import json
import math
import os
import queue
import signal
import subprocess
import sys
import threading
import time
from pathlib import Path
from radio_limits import LIMITS


def child_environment(source):
    # 白名单 Allowlist, rather than trying to predict every future secret variable.
    allowed = {"PATH", "SYSTEMROOT", "WINDIR", "LANG", "LC_ALL", "TZ",
               "OPENBLAS_NUM_THREADS", "OMP_NUM_THREADS", "PROJ_NETWORK",
               "PYTHONDONTWRITEBYTECODE", "PYTHONUNBUFFERED"}
    result = {key: value for key, value in source.items() if key in allowed}
    if os.name == "posix":
        result.update(HOME="/tmp", MPLCONFIGDIR="/tmp/matplotlib", XDG_CACHE_HOME="/tmp/cache")
    return result


def compute_input(job):
    snapshot = job["snapshot"]
    return {"kind": job["kind"], "options": job["options"], "snapshot": {
        key: snapshot[key] for key in ("id", "version", "content_sha256", "document")}}


def supervise(folder, heartbeat, *, command=None, timeout=180, heartbeat_interval=3):
    """Return terminal state, result and error; propagate API/lease loss after cleanup."""
    folder = Path(folder)
    command = command or [sys.executable, str(Path(__file__).with_name("child.py")), str(folder)]
    #Popen()：启动一个新的操作系统进程，并返回一个用于管理该进程的对象
    process = subprocess.Popen(command, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL,
                               text=True, encoding="utf-8", errors="replace",
                               env=child_environment(os.environ), start_new_session=os.name == "posix")
    #线程安全
    events = queue.Queue(maxsize=1000)
    #readline()可能阻塞，等待子进程输出一行内容，如果主线程卡在这里，就不能按时发心跳，所以需要单独的读取线程
    def read_events():
        while True:
            # A buggy engine cannot force the parent to allocate an unlimited log line.
            line = process.stdout.readline(4097)
            if not line:
                break
            if len(line) > 4096 or not line.endswith("\n"):
                while line and not line.endswith("\n"):
                    line = process.stdout.readline(4097)
                continue
            try:
                event = json.loads(line)
                if isinstance(event, dict):
                    events.put_nowait(event)
            except (ValueError, queue.Full):
                pass

    reader = threading.Thread(target=read_events, daemon=True)
    reader.start()
    start = time.monotonic()
    last_heartbeat = start - heartbeat_interval
    progress, error = 0, "Compute process failed"

    def drain():
        #nonlocal:修改外层supervise（）中的progress和error
        nonlocal progress, error
        while True:
            try:
                event = events.get_nowait()
            except queue.Empty:
                break
            value = event.get("progress")
            if isinstance(value, (int, float)) and not isinstance(value, bool) and math.isfinite(value):
                progress = max(progress, min(99, max(0, int(value))))
            if isinstance(event.get("error"), str):
                error = event["error"][:900]

    try:
        while True:
            drain()
            now = time.monotonic()
            if now - last_heartbeat >= heartbeat_interval:
                if heartbeat(progress).get("cancelRequested"):
                    return "CANCELLED", None, None
                last_heartbeat = time.monotonic()
            if time.monotonic() - start > timeout:
                return "FAILED", None, f"Compute task exceeded {timeout:g} second timeout"
            #子进程已经结束，返回值是退出码
            if process.poll() is not None:
                reader.join(timeout=1)
                drain()
                if process.returncode != 0:
                    if error == "Compute process failed":
                        error = f"Compute process exited with code {process.returncode}"
                    return "FAILED", None, error
                result_path = folder / "result.json"
                try:
                    #rb：r读取，b二进制模式
                    with result_path.open("rb") as stream:
                        raw = stream.read(LIMITS["maxResultBytes"]+1)
                    if len(raw) > LIMITS["maxResultBytes"]:
                        raise ValueError("oversized result")
                    result = json.loads(raw, parse_constant=lambda value: (_ for _ in ()).throw(ValueError(value)))
                    if not isinstance(result, dict):
                        raise ValueError("result must be an object")
                    return "SUCCEEDED", result, None
                except (OSError, ValueError, UnicodeError, RecursionError):
                    return "FAILED", None, "Compute process returned missing, invalid or oversized JSON result"
            time.sleep(0.05)
    finally:
        # Kill descendants as well, including those left behind after the direct child exits.
        if os.name == "posix":
            try:
                os.killpg(process.pid, signal.SIGKILL)
            except ProcessLookupError:
                pass
        elif process.poll() is None:
            process.kill()
        process.wait(timeout=10)
        reader.join(timeout=2)
        process.stdout.close()
