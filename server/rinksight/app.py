"""The API behind the web app, which it also serves. Meant to run on one person's own computer."""

import json
import re
import shutil
from contextlib import asynccontextmanager
from datetime import date
from typing import Annotated
from urllib.parse import urlsplit

from fastapi import APIRouter, Depends, FastAPI, HTTPException, Request
from fastapi.concurrency import run_in_threadpool
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles
from pydantic import ValidationError
from sqlalchemy import select
from sqlalchemy.orm import Session as DbSession
from starlette.middleware.trustedhost import TrustedHostMiddleware

from . import video
from .config import SAMPLE_DIR, WEB_DIR, game_dir
from .models import Base, Game, Player, Session, Tag, TagChange, Team, dressed, engine
from .schemas import TAG_DATA, GameEdit, GameIn, PlayerIn, RosterText, TagEdit, TagIn, TeamIn
from .stats import PlayerInfo, TagInfo, build_report, read_tags

VIDEO_TYPES = {".mp4", ".mov", ".m4v", ".mkv", ".webm"}
LOCAL_HOSTS = ["localhost", "127.0.0.1", "testserver"]


@asynccontextmanager
async def lifespan(_app: FastAPI):
    Base.metadata.create_all(engine)
    with Session() as db:
        if not db.get(Team, 1):
            db.add(Team(id=1, name="My team"))
            db.commit()
        for game_id in db.scalars(select(Game.id).where(Game.video_status == "preparing")):
            video.prepare(game_id)  # the app was closed halfway through
    yield


app = FastAPI(title="RinkSight", lifespan=lifespan)
api = APIRouter(prefix="/api")


def get_db():
    with Session() as db:
        yield db


Db = Annotated[DbSession, Depends(get_db)]


@app.middleware("http")
async def only_from_this_app(request: Request, call_next):
    """There are no logins yet, so stop other websites from changing anything through the browser."""
    origin = request.headers.get("origin")
    if origin and request.method not in ("GET", "HEAD") and urlsplit(origin).hostname not in LOCAL_HOSTS:
        return JSONResponse({"detail": "Not allowed from another site."}, status_code=403)
    return await call_next(request)


app.add_middleware(TrustedHostMiddleware, allowed_hosts=LOCAL_HOSTS)


def find_game(db: DbSession, game_id: int) -> Game:
    game = db.get(Game, game_id)
    if not game:
        raise HTTPException(404, "That game doesn't exist.")
    return game


# --- Team and roster ---------------------------------------------------------


def player_json(p: Player) -> dict:
    return {"id": p.id, "number": p.number, "name": p.name, "position": p.position}


def team_json(db: DbSession, team: Team) -> dict:
    players = db.scalars(select(Player).where(Player.team_id == team.id).order_by(Player.number))
    return {"id": team.id, "name": team.name, "players": [player_json(p) for p in players]}


def number_is_free(db: DbSession, team_id: int, number: int, except_id: int | None = None) -> None:
    taken = db.scalar(select(Player).where(Player.team_id == team_id, Player.number == number, Player.id != (except_id or 0)))
    if taken:
        raise HTTPException(409, f"#{number} already belongs to {taken.name}.")


@api.get("/team")
def get_team(db: Db):
    return team_json(db, db.get(Team, 1))


@api.put("/team")
def rename_team(body: TeamIn, db: Db):
    team = db.get(Team, 1)
    team.name = body.name
    db.commit()
    return team_json(db, team)


@api.post("/players")
def add_player(body: PlayerIn, db: Db):
    number_is_free(db, 1, body.number)
    db.add(Player(team_id=1, **body.model_dump()))
    db.commit()
    return team_json(db, db.get(Team, 1))


@api.put("/players/{player_id}")
def edit_player(player_id: int, body: PlayerIn, db: Db):
    player = db.get(Player, player_id)
    if not player or player.team_id != 1:
        raise HTTPException(404, "That player doesn't exist.")
    number_is_free(db, 1, body.number, player_id)
    player.number, player.name, player.position = body.number, body.name, body.position
    db.commit()
    return team_json(db, db.get(Team, 1))


@api.delete("/players/{player_id}")
def remove_player(player_id: int, db: Db):
    player = db.get(Player, player_id)
    if not player or player.team_id != 1:
        raise HTTPException(404, "That player doesn't exist.")
    if db.scalar(select(dressed.c.game_id).where(dressed.c.player_id == player_id)):
        raise HTTPException(409, f"{player.name} played in a saved game, so they can't be removed.")
    db.delete(player)
    db.commit()
    return team_json(db, db.get(Team, 1))


def read_roster(text: str) -> list[PlayerIn]:
    """One player per line: number, name, position. Commas or tabs, so it can be pasted from a spreadsheet."""
    players = []
    for row, line in enumerate(text.splitlines(), 1):
        cells = [cell.strip().strip('"') for cell in re.split(r"[\t,;]", line)]
        if not any(cells):
            continue
        number = cells[0].lstrip("#")
        if row == 1 and not number.isdigit():
            continue  # a heading row
        try:
            position = (cells[2].upper()[:1] if len(cells) > 2 and cells[2] else "F")
            position = {"C": "F", "L": "F", "R": "F", "W": "F"}.get(position, position)
            players.append(PlayerIn(number=number, name=cells[1], position=position))
        except (IndexError, ValidationError):
            raise HTTPException(422, f'Line {row} doesn\'t look right: "{line.strip()[:60]}". Use number, name, then F, D or G.')
    if not players:
        raise HTTPException(422, "No players found. Put one player on each line.")
    return players


@api.post("/players/import")
def import_players(body: RosterText, db: Db):
    players = read_roster(body.text)
    for number in {p.number for p in players}:
        if sum(p.number == number for p in players) > 1:
            raise HTTPException(422, f"#{number} is on the list twice.")
        number_is_free(db, 1, number)
    db.add_all(Player(team_id=1, **p.model_dump()) for p in players)
    db.commit()
    return team_json(db, db.get(Team, 1))


# --- Games -------------------------------------------------------------------


def game_json(game: Game) -> dict:
    goals = [tag.data["team"] for tag in game.tags if tag.kind == "shot" and tag.data["result"] == "goal"]
    return {
        "id": game.id,
        "team_name": game.team.name,
        "opponent": game.opponent,
        "played_on": game.played_on.isoformat(),
        "is_sample": game.is_sample,
        "checked": game.checked,
        "video": {
            "status": game.video_status,
            "progress": video.progress(game.id),
            "error": game.video_error,
            "duration": game.duration,
            "fps": game.fps,
        },
        "players": [player_json(p) for p in game.players],
        "tag_count": len(game.tags),
        "score": {"us": goals.count("us"), "them": goals.count("them")},
    }


def pick_players(db: DbSession, team_id: int, ids: list[int]) -> list[Player]:
    players = list(db.scalars(select(Player).where(Player.team_id == team_id, Player.id.in_(ids))))
    if len(players) != len(set(ids)):
        raise HTTPException(422, "One of those players isn't on the team.")
    return players


@api.get("/games")
def list_games(db: Db):
    return [game_json(g) for g in db.scalars(select(Game).order_by(Game.played_on.desc(), Game.id.desc()))]


@api.post("/games")
def add_game(body: GameIn, db: Db):
    game = Game(team_id=1, opponent=body.opponent, played_on=body.played_on, players=pick_players(db, 1, body.player_ids))
    db.add(game)
    db.commit()
    return game_json(game)


@api.get("/games/{game_id}")
def get_game(game_id: int, db: Db):
    return game_json(find_game(db, game_id))


@api.patch("/games/{game_id}")
def edit_game(game_id: int, body: GameEdit, db: Db):
    game = find_game(db, game_id)
    if body.player_ids is not None:
        players = pick_players(db, game.team_id, body.player_ids)
        tagged = {pid for tag in game.tags for pid in tag_players(tag.kind, tag.data)}
        if missing := tagged - {p.id for p in players}:
            name = db.get(Player, missing.pop()).name
            raise HTTPException(409, f"{name} has tags in this game, so they can't be taken off it.")
        game.players = players
    for name in ("opponent", "played_on", "checked"):
        if (value := getattr(body, name)) is not None:
            setattr(game, name, value)
    db.commit()
    return game_json(game)


@api.delete("/games/{game_id}")
def delete_game(game_id: int, db: Db):
    db.delete(find_game(db, game_id))
    db.commit()
    video.delete_files(game_id)
    return {"ok": True}


@api.post("/games/{game_id}/video")
async def upload_video(game_id: int, filename: str, request: Request, db: Db):
    """The file is the whole request body, so it goes straight to disk however big it is."""
    game = await run_in_threadpool(find_game, db, game_id)
    ending = "." + filename.rsplit(".", 1)[-1].lower()
    if ending not in VIDEO_TYPES:
        raise HTTPException(422, "Choose an MP4 or MOV video.")
    if game.video_status == "preparing":
        raise HTTPException(409, "The last video is still being prepared.")
    if game.tags:
        raise HTTPException(409, "This game already has tags, so its video can't be replaced.")

    folder = game_dir(game_id)
    folder.mkdir(parents=True, exist_ok=True)
    source, partial = folder / f"original{ending}", folder / "upload.partial"
    expected, received = int(request.headers.get("content-length") or 0), 0
    if expected and expected > shutil.disk_usage(folder).free * 0.9:
        raise HTTPException(507, "There isn't enough free space on this computer for that video.")
    try:
        with partial.open("wb") as file:
            async for chunk in request.stream():
                received += len(chunk)
                await run_in_threadpool(file.write, chunk)
        if not received or (expected and received != expected):
            raise HTTPException(400, "The upload didn't finish. Please try again.")
        for old in folder.glob("original.*"):
            old.unlink()
        partial.replace(source)
    finally:
        partial.unlink(missing_ok=True)

    game.video_status, game.video_source, game.video_error = "preparing", source.name, None
    await run_in_threadpool(db.commit)
    video.prepare(game_id)
    return await run_in_threadpool(game_json, game)


@api.get("/games/{game_id}/video")
def play_video(game_id: int, db: Db):
    if find_game(db, game_id).video_status != "ready":
        raise HTTPException(404, "The video isn't ready.")
    return FileResponse(video.playback_path(game_id), media_type="video/mp4")


# --- Tags --------------------------------------------------------------------


def tag_data(tag: Tag) -> dict:
    """Fills in details that didn't exist yet when an older tag was saved."""
    return TAG_DATA[tag.kind].model_validate(tag.data).model_dump()


def tag_json(tag: Tag) -> dict:
    return {"id": tag.id, "kind": tag.kind, "t": tag.t, "data": tag_data(tag), "source": tag.source}


def tag_players(kind: str, data: dict) -> list[int]:
    checked = TAG_DATA[kind].model_validate(data)
    return checked.player_ids() if hasattr(checked, "player_ids") else []


def check_tag(game: Game, kind: str, t: float, data: dict) -> dict:
    try:
        clean = TAG_DATA[kind].model_validate(data).model_dump()
    except ValidationError as problem:
        raise HTTPException(422, problem.errors()[0]["msg"].removeprefix("Value error, "))
    if game.duration is None or t > game.duration:
        raise HTTPException(422, "That moment isn't in the video.")
    if set(tag_players(kind, clean)) - {p.id for p in game.players}:
        raise HTTPException(422, "That player didn't dress for this game.")
    return clean


def facts(game: Game) -> tuple[list[PlayerInfo], list[TagInfo], float]:
    return (
        [PlayerInfo(p.id, p.number, p.name, p.position) for p in game.players],
        [TagInfo(tag.id, tag.kind, tag.t, tag_data(tag)) for tag in game.tags],
        game.duration or 0.0,
    )


def save_change(db: DbSession, game: Game, tag_id: int, before: dict | None, after: dict | None) -> dict:
    db.add(TagChange(game_id=game.id, tag_id=tag_id, before=before, after=after))
    return finish_change(db, game, tag_id, after)


def finish_change(db: DbSession, game: Game, tag_id: int, tag: dict | None) -> dict:
    game.checked = False  # someone has to look at it again
    db.commit()
    db.refresh(game, ["tags"])
    return {"tag_id": tag_id, "tag": tag, "issues": read_tags(*facts(game)).issues}


@api.get("/games/{game_id}/tags")
def list_tags(game_id: int, db: Db):
    game = find_game(db, game_id)
    return {"tags": [tag_json(tag) for tag in game.tags], "issues": read_tags(*facts(game)).issues}


@api.post("/games/{game_id}/tags")
def add_tag(game_id: int, body: TagIn, db: Db):
    game = find_game(db, game_id)
    tag = Tag(game_id=game_id, kind=body.kind, t=round(body.t, 3), data=check_tag(game, body.kind, body.t, body.data), source="person")
    db.add(tag)
    db.flush()
    return save_change(db, game, tag.id, None, tag_json(tag))


def find_tag(db: DbSession, game_id: int, tag_id: int) -> Tag:
    tag = db.get(Tag, tag_id)
    if not tag or tag.game_id != game_id:
        raise HTTPException(404, "That tag was already removed.")
    return tag


@api.put("/games/{game_id}/tags/{tag_id}")
def edit_tag(game_id: int, tag_id: int, body: TagEdit, db: Db):
    game, tag = find_game(db, game_id), find_tag(db, game_id, tag_id)
    before = tag_json(tag)
    tag.data, tag.t = check_tag(game, tag.kind, body.t, body.data), round(body.t, 3)
    return save_change(db, game, tag_id, before, tag_json(tag))


@api.delete("/games/{game_id}/tags/{tag_id}")
def delete_tag(game_id: int, tag_id: int, db: Db):
    game, tag = find_game(db, game_id), find_tag(db, game_id, tag_id)
    before = tag_json(tag)
    db.delete(tag)
    return save_change(db, game, tag_id, before, None)


@api.post("/games/{game_id}/undo")
def undo(game_id: int, db: Db):
    game = find_game(db, game_id)
    last = db.scalar(
        select(TagChange).where(TagChange.game_id == game_id, TagChange.undone.is_(False)).order_by(TagChange.id.desc()).limit(1)
    )
    if not last:
        raise HTTPException(409, "There is nothing left to undo.")
    tag = db.get(Tag, last.tag_id)
    if last.before is None:
        db.delete(tag)
    elif tag:
        tag.t, tag.data = last.before["t"], last.before["data"]
    else:
        db.add(Tag(game_id=game_id, **last.before))
    last.undone = True
    return finish_change(db, game, last.tag_id, last.before)


@api.get("/games/{game_id}/report")
def report(game_id: int, db: Db):
    return build_report(*facts(find_game(db, game_id)))


@api.get("/games/{game_id}/players/{player_id}/games")
def player_games(game_id: int, player_id: int, db: Db):
    """The same player's numbers in every game they dressed for, newest first."""
    if player_id not in {p.id for p in find_game(db, game_id).players}:
        raise HTTPException(404, "That player didn't dress for this game.")
    games = db.scalars(
        select(Game).join(dressed).where(dressed.c.player_id == player_id, Game.video_status == "ready").order_by(Game.played_on.desc(), Game.id.desc())
    )
    out = []
    for game in games:
        row = next(row for row in build_report(*facts(game))["players"] if row["id"] == player_id)
        out.append(
            {
                "id": game.id, "opponent": game.opponent, "played_on": game.played_on.isoformat(), "checked": game.checked,
                "ice_time": row["ice_time"], "ice_time_estimated": row["ice_time_estimated"], "shifts": len(row["shifts"]),
                "puck_time": row["puck_time"], "on_goal": row["shots"]["on_goal"], "goals": row["shots"]["goals"],
                "assists": len(row["assists"]),
            }
        )  # fmt: skip
    return out


# --- Sample game -------------------------------------------------------------


@api.post("/sample")
def add_sample(db: Db):
    """An animated game on its own made-up team, already tagged, so the report can be tried straight away."""
    if existing := db.scalar(select(Game).where(Game.is_sample.is_(True))):
        return game_json(existing)
    sample = json.loads((SAMPLE_DIR / "sample-game.json").read_text())
    team = Team(name=sample["team"])
    db.add(team)
    db.flush()
    players = [Player(team_id=team.id, **p) for p in sample["players"]]
    game = Game(
        team_id=team.id, opponent=sample["opponent"], played_on=date.fromisoformat(sample["played_on"]), is_sample=True,
        players=players, video_status="ready", duration=sample["duration"], fps=sample["fps"],
    )  # fmt: skip
    db.add(game)
    db.flush()
    ids = {p.number: p.id for p in players}
    for tag in sample["tags"]:  # the file uses jersey numbers, because ids differ on every computer
        data = dict(tag["data"])
        for key in ("on", "off"):
            if key in data:
                data[key] = [ids[n] for n in data[key]]
        if "player" in data:
            data["player_id"] = ids[data.pop("player")]
        if "assists" in data:
            data["assists"] = [ids[n] for n in data["assists"]]
        db.add(Tag(game_id=game.id, kind=tag["kind"], t=tag["t"], data=check_tag(game, tag["kind"], tag["t"], data), source="person"))
    folder = game_dir(game.id)
    shutil.rmtree(folder, ignore_errors=True)
    folder.mkdir(parents=True)
    shutil.copyfile(SAMPLE_DIR / "sample-game.mp4", video.playback_path(game.id))
    db.commit()
    return game_json(game)


app.include_router(api)


# --- The web app itself ------------------------------------------------------

if WEB_DIR.exists():
    app.mount("/assets", StaticFiles(directory=WEB_DIR / "assets"), name="assets")

    @app.get("/{path:path}", include_in_schema=False)
    def web_app(path: str):
        if path.startswith("api/"):
            raise HTTPException(404)
        return FileResponse(WEB_DIR / "index.html", headers={"Cache-Control": "no-cache"})
