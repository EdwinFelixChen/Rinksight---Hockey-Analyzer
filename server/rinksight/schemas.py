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

    @model_validator(mode="after")
    def shooter_matches_team(self):
        if self.team == "us" and self.opponent_number is not None:
            raise ValueError("Our shot can't have an opponent's number.")
        if self.team == "them" and self.player_id is not None:
            raise ValueError("The other team's shot can't belong to our player.")
        return self

    def player_ids(self) -> list[int]:
        return [] if self.player_id is None else [self.player_id]


TAG_DATA = {
    "play_start": PlayData,
    "play_stop": PlayData,
    "change": ChangeData,
    "puck": PuckData,
    "shot": ShotData,
}


class TagIn(Strict):
    kind: Literal["play_start", "play_stop", "change", "puck", "shot"]
    t: Annotated[float, Field(ge=0, allow_inf_nan=False)]
    data: dict = {}


class TagEdit(Strict):
    t: Annotated[float, Field(ge=0, allow_inf_nan=False)]
    data: dict
