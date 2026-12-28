"""What the web app may send. The `data` of each kind of tag is described here."""

from datetime import date
from typing import Annotated, Literal

from pydantic import BaseModel, ConfigDict, Field, StringConstraints, model_validator

Name = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=80)]
Number = Annotated[int, Field(ge=0, le=99)]


class Strict(BaseModel):
    model_config = ConfigDict(extra="forbid")


class TeamIn(Strict):
    name: Name


class PlayerIn(Strict):
    number: Number
    name: Name
    position: Literal["F", "D", "G"]


class RosterText(Strict):
    text: Annotated[str, Field(max_length=20_000)]


class GameIn(Strict):
    opponent: Name
    played_on: date
    player_ids: Annotated[list[int], Field(min_length=1)]


class GameEdit(Strict):
    opponent: Name | None = None
    played_on: date | None = None
    player_ids: Annotated[list[int], Field(min_length=1)] | None = None
    checked: bool | None = None


class PlayData(Strict):
    """play_start and play_stop: the faceoff and the whistle."""


class PeriodData(Strict):
    """The start of a period, and which way our team attacks in the video."""

    attack: Literal["left", "right"]


class ChangeData(Strict):
    on: list[int] = []
    off: list[int] = []
    seen: bool = True  # False when it happened off camera, so the time is a guess

    @model_validator(mode="after")
    def someone_changed(self):
        if not self.on and not self.off:
            raise ValueError("A line change needs at least one player.")
        everyone = self.on + self.off
        if len(set(everyone)) != len(everyone):
            raise ValueError("A player can only be listed once in a line change.")
        return self

    def player_ids(self) -> list[int]:
        return self.on + self.off


class PuckData(Strict):
    """Who has the puck from this moment until the next puck tag or whistle."""

    holder: Literal["player", "unknown", "opponent", "loose"]
    player_id: int | None = None

    @model_validator(mode="after")
    def player_matches_holder(self):
        if (self.holder == "player") != (self.player_id is not None):
            raise ValueError("Choose a player only when one of ours has the puck.")
        return self

    def player_ids(self) -> list[int]:
        return [] if self.player_id is None else [self.player_id]


class ShotData(Strict):
    team: Literal["us", "them"]
    result: Literal["goal", "saved", "missed", "blocked"]
    player_id: int | None = None  # None for one of ours means "unknown player"
    opponent_number: Number | None = None
    # Metres from centre ice as seen in the video: x to the right, y towards the camera. stats.py turns
    # them so we always attack right, which means correcting a period's direction corrects its shots too.
    x: Annotated[float, Field(ge=-30.5, le=30.5, allow_inf_nan=False)] | None = None
    y: Annotated[float, Field(ge=-13, le=13, allow_inf_nan=False)] | None = None
    assists: Annotated[list[int], Field(max_length=2)] = []

    @model_validator(mode="after")
    def shooter_matches_team(self):
        if self.team == "us" and self.opponent_number is not None:
            raise ValueError("Our shot can't have an opponent's number.")
        if self.team == "them" and self.player_id is not None:
            raise ValueError("The other team's shot can't belong to our player.")
        if (self.x is None) != (self.y is None):
            raise ValueError("A location needs both x and y.")
        if self.assists and (self.team != "us" or self.result != "goal"):
            raise ValueError("Only our goals can have assists.")
        if len(set(self.assists)) != len(self.assists) or self.player_id in self.assists:
            raise ValueError("The scorer and the assists have to be different players.")
        return self

    def player_ids(self) -> list[int]:
        return ([] if self.player_id is None else [self.player_id]) + self.assists


TAG_DATA = {
    "play_start": PlayData,
    "play_stop": PlayData,
    "period": PeriodData,
    "change": ChangeData,
    "puck": PuckData,
    "shot": ShotData,
}


class TagIn(Strict):
    kind: Literal["play_start", "play_stop", "period", "change", "puck", "shot"]
    t: Annotated[float, Field(ge=0, allow_inf_nan=False)]
    data: dict = {}


class TagEdit(Strict):
    t: Annotated[float, Field(ge=0, allow_inf_nan=False)]
    data: dict
