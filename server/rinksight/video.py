"""Makes a playback copy of each uploaded video that seeks quickly and plays in any browser."""

import re
import shutil
import subprocess
import threading
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import imageio_ffmpeg

from .config import game_dir
from .models import Game, Session

_queue = ThreadPoolExecutor(max_workers=1, thread_name_prefix="video")
_progress: dict[int, float] = {}
_running: dict[int, subprocess.Popen] = {}
_lock = threading.Lock()


class VideoError(Exception):
    pass


def ffmpeg() -> str:
    return shutil.which("ffmpeg") or imageio_ffmpeg.get_ffmpeg_exe()


def playback_path(game_id: int) -> Path:
    return game_dir(game_id) / "playback.mp4"


def inspect(path: Path) -> tuple[float, float]:
    """Length in seconds and frames per second."""
    text = subprocess.run([ffmpeg(), "-hide_banner", "-i", str(path)], capture_output=True, text=True, errors="replace").stderr
    length = re.search(r"Duration: (\d+):(\d+):([\d.]+)", text)
    if not length or not re.search(r"Stream #.*Video:", text):
        raise VideoError("This file doesn't look like a video we can read.")
    hours, minutes, seconds = length.groups()
    rate = re.search(r"Video:.*?([\d.]+) fps", text)
    fps = float(rate.group(1)) if rate else 30.0
    return int(hours) * 3600 + int(minutes) * 60 + float(seconds), min(fps, 60.0) or 30.0


def make_playback(game_id: int, source: Path) -> tuple[float, float]:
    seconds, fps = inspect(source)
    target = playback_path(game_id)
    partial = target.with_suffix(".partial.mp4")
    log = target.with_suffix(".log")
    command = [
        ffmpeg(), "-hide_banner", "-loglevel", "error", "-nostdin", "-y", "-i", str(source),
        "-map", "0:v:0", "-map", "0:a:0?", "-sn", "-dn",
        "-vf", "scale=-2:'2*trunc(min(1080,ih)/2)'", "-r", f"{fps:g}",
        "-c:v", "libx264", "-preset", "veryfast", "-crf", "21", "-pix_fmt", "yuv420p",
        "-g", str(max(1, round(fps / 2))),  # a full picture twice a second keeps seeking quick
        "-c:a", "aac", "-b:a", "128k", "-movflags", "+faststart",
        "-progress", "pipe:1", str(partial),
    ]  # fmt: skip
    with log.open("w") as errors, subprocess.Popen(command, stdout=subprocess.PIPE, stderr=errors, text=True) as process:
        with _lock:
            _running[game_id] = process
        try:
            for row in process.stdout:
                done = re.match(r"out_time_us=(\d+)", row)
                if done and seconds:
                    _progress[game_id] = min(0.99, int(done.group(1)) / 1e6 / seconds)
        finally:
            with _lock:
                _running.pop(game_id, None)
    if process.returncode:
        raise VideoError("The video couldn't be prepared: " + (log.read_text(errors="replace").strip()[-300:] or "unknown error"))
    result = inspect(partial)
    partial.replace(target)
    log.unlink(missing_ok=True)
    return result


def _prepare(game_id: int) -> None:
    with Session() as db:
        game = db.get(Game, game_id)
        if not game or not game.video_source:
            return
        source = game_dir(game_id) / game.video_source
    error, seconds, fps = None, None, None
    try:
        seconds, fps = make_playback(game_id, source)
    except (VideoError, OSError) as problem:
        error = str(problem)
    with Session() as db:
        game = db.get(Game, game_id)
        if not game:  # deleted while we were working
            shutil.rmtree(game_dir(game_id), ignore_errors=True)
            return
        game.video_status = "failed" if error else "ready"
        game.video_error, game.duration, game.fps = error, seconds, fps
        db.commit()
    _progress.pop(game_id, None)


def prepare(game_id: int) -> None:
    _progress[game_id] = 0.0
    _queue.submit(_prepare, game_id)


def progress(game_id: int) -> float:
    return _progress.get(game_id, 0.0)


def delete_files(game_id: int) -> None:
    with _lock:
        if process := _running.get(game_id):
            process.terminate()
    shutil.rmtree(game_dir(game_id), ignore_errors=True)
