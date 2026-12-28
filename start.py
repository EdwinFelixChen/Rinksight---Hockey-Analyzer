"""Starts RinkSight and opens it in your browser:  python3 start.py

The first run installs what the app needs into this folder, which takes a minute or two.
"""

import os
import shutil
import socket
import subprocess
import sys
import threading
import time
import venv
import webbrowser
from pathlib import Path

ROOT = Path(__file__).resolve().parent
WEB, SERVER, VENV = ROOT / "web", ROOT / "server", ROOT / ".venv"
PYTHON = VENV / ("Scripts/python.exe" if os.name == "nt" else "bin/python")
PORT = 8000


def newest(*paths: Path) -> float:
    files = [f for path in paths for f in (path.rglob("*") if path.is_dir() else [path]) if f.is_file()]
    return max((f.stat().st_mtime for f in files), default=0)


def run(*command, cwd: Path = ROOT) -> None:
    if subprocess.run([str(part) for part in command], cwd=cwd).returncode:
        sys.exit("\nThat step didn't work. The message above says why.")


def install() -> None:
    needed, stamp = SERVER / "requirements.txt", VENV / "installed"
    if not stamp.exists() or stamp.stat().st_mtime < needed.stat().st_mtime:
        print("Installing the Python parts...")
        if not PYTHON.exists():
            venv.create(VENV, with_pip=True)
        run(PYTHON, "-m", "pip", "install", "--quiet", "--disable-pip-version-check", "-r", needed)
        stamp.touch()

    built = WEB / "dist" / "index.html"
    sources = newest(WEB / "src", WEB / "index.html", WEB / "package-lock.json", WEB / "vite.config.ts")
    if not built.exists() or built.stat().st_mtime < sources:
        npm = shutil.which("npm")
        if not npm:
            sys.exit("Please install Node.js from https://nodejs.org, then run this again.")
        print("Building the web app...")
        run(npm, "ci", "--no-audit", "--no-fund", cwd=WEB)
        run(npm, "run", "build", cwd=WEB)


def is_running() -> bool:
    with socket.socket() as s:
        s.settimeout(0.5)
        return s.connect_ex(("127.0.0.1", PORT)) == 0


def open_when_ready() -> None:
    for _ in range(100):
        if is_running():
            webbrowser.open(f"http://localhost:{PORT}")
            return
        time.sleep(0.2)


if __name__ == "__main__":
    if sys.version_info < (3, 11):
        sys.exit("Please install Python 3.11 or newer from https://python.org, then run this again.")
    if is_running():
        sys.exit(f"Something is already running at http://localhost:{PORT}. If that is RinkSight, just open that page.")
    install()
    print(f"\nRinkSight is at http://localhost:{PORT}. Press Ctrl+C here to stop it.\n")
    threading.Thread(target=open_when_ready, daemon=True).start()
    try:
        subprocess.run([str(PYTHON), "-m", "uvicorn", "rinksight.app:app", "--port", str(PORT), "--log-level", "warning"], cwd=SERVER)
    except KeyboardInterrupt:
        print("\nStopped. Everything is saved.")
