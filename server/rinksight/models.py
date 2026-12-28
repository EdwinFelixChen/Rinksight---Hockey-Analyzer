"""Database tables.

Stats are never stored. They are calculated from the tags in stats.py, so fixing
one tag fixes every number that depends on it.
"""

from datetime import date, datetime, timezone

from sqlalchemy import JSON, Column, ForeignKey, String, Table, create_engine, event
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column, relationship, sessionmaker

from .config import DATA_DIR


class Base(DeclarativeBase):
    pass


def now() -> datetime:
    return datetime.now(timezone.utc)


dressed = Table(
    "dressed",
    Base.metadata,
    Column("game_id", ForeignKey("game.id", ondelete="CASCADE"), primary_key=True),
    Column("player_id", ForeignKey("player.id"), primary_key=True),
)


class Team(Base):
    __tablename__ = "team"
    id: Mapped[int] = mapped_column(primary_key=True)
    name: Mapped[str] = mapped_column(String(80))


class Player(Base):
    __tablename__ = "player"
    id: Mapped[int] = mapped_column(primary_key=True)
    team_id: Mapped[int] = mapped_column(ForeignKey("team.id"))
    number: Mapped[int]
    name: Mapped[str] = mapped_column(String(80))
    position: Mapped[str] = mapped_column(String(1))  # F, D or G


class Game(Base):
    __tablename__ = "game"
    __table_args__ = {"sqlite_autoincrement": True}  # never reuse a deleted game's number, or its video folder
    id: Mapped[int] = mapped_column(primary_key=True)
    team_id: Mapped[int] = mapped_column(ForeignKey("team.id"))
    opponent: Mapped[str] = mapped_column(String(80))
    played_on: Mapped[date]
    is_sample: Mapped[bool] = mapped_column(default=False)
    checked: Mapped[bool] = mapped_column(default=False)

    video_status: Mapped[str] = mapped_column(String(12), default="none")  # none, preparing, ready, failed
    video_source: Mapped[str | None] = mapped_column(String(40), default=None)
    video_error: Mapped[str | None] = mapped_column(default=None)
    duration: Mapped[float | None] = mapped_column(default=None)
    fps: Mapped[float | None] = mapped_column(default=None)

    team: Mapped[Team] = relationship()
    players: Mapped[list[Player]] = relationship(secondary=dressed, order_by=Player.number)
    tags: Mapped[list["Tag"]] = relationship(cascade="all, delete-orphan")
    changes: Mapped[list["TagChange"]] = relationship(cascade="all, delete-orphan")


class Tag(Base):
    """One thing that happened in the video. `data` depends on `kind`: see schemas.py."""

    __tablename__ = "tag"
    id: Mapped[int] = mapped_column(primary_key=True)
    game_id: Mapped[int] = mapped_column(ForeignKey("game.id", ondelete="CASCADE"), index=True)
    kind: Mapped[str] = mapped_column(String(20))
    t: Mapped[float]
    data: Mapped[dict] = mapped_column(JSON)
    source: Mapped[str] = mapped_column(String(10), default="person")  # "software" once tags are suggested


class TagChange(Base):
    """Every edit to a tag, with the tag before and after, so nothing is lost and undo survives a restart."""

    __tablename__ = "tag_change"
    id: Mapped[int] = mapped_column(primary_key=True)
    game_id: Mapped[int] = mapped_column(ForeignKey("game.id", ondelete="CASCADE"), index=True)
    tag_id: Mapped[int]
    before: Mapped[dict | None] = mapped_column(JSON(none_as_null=True))
    after: Mapped[dict | None] = mapped_column(JSON(none_as_null=True))
    undone: Mapped[bool] = mapped_column(default=False)
    at: Mapped[datetime] = mapped_column(default=now)


DATA_DIR.mkdir(parents=True, exist_ok=True)
engine = create_engine(f"sqlite:///{DATA_DIR / 'rinksight.db'}", connect_args={"check_same_thread": False})


@event.listens_for(engine, "connect")
def _sqlite_settings(connection, _record):
    connection.execute("PRAGMA foreign_keys = ON")
    connection.execute("PRAGMA journal_mode = WAL")


Session = sessionmaker(engine, expire_on_commit=False)
