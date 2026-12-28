"""Where things live on disk. Set RINKSIGHT_DATA to keep game data somewhere else."""

import os
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
DATA_DIR = Path(os.environ.get("RINKSIGHT_DATA", ROOT / "data")).resolve()
WEB_DIR = ROOT / "web" / "dist"
SAMPLE_DIR = ROOT / "sample"


def game_dir(game_id: int) -> Path:
    return DATA_DIR / "games" / str(game_id)
