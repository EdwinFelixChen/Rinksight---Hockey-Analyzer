"""Turns tags into stats, the clips behind them, and a list of things that look wrong.

Nothing here touches the database or the video. The rules follow section 7 of the
Product Specification:

  Ice time   time on the ice while play is live, from faceoff to whistle
  Shift      from coming on to going off; a whistle doesn't end it
  Puck time  from getting the puck to losing it, while play is live
  On goal    a goal or a saved shot
  Chance     any goal, or a shot on goal or missed shot from the slot
"""

from dataclasses import dataclass, field

# At the same instant, a whistle ends the period, then players change, then the puck drops.
ORDER = {"play_stop": 0, "period": 1, "change": 2, "play_start": 3, "puck": 4, "shot": 5}

LONG_SHIFT = 180.0  # seconds of live play; longer probably means a missed line change

# In front of the net, from the tops of the circles to the goal line, between the faceoff dots. In metres.
SLOT_START, SLOT_END, SLOT_HALF_WIDTH = 16.5, 27.1, 6.7

RESULTS = {"goal": "Goal", "saved": "Saved", "missed": "Missed", "blocked": "Blocked"}


@dataclass
class PlayerInfo:
    id: int
    number: int
    name: str
    position: str


@dataclass
class TagInfo:
    id: int
    kind: str
    t: float
    data: dict


@dataclass
class Span:
    """A stretch of video, and the tag that began it."""

    start: float
    end: float
    tag_id: int
    estimated: bool = False
    live: float = 0.0


@dataclass
class Timeline:
    live: list[tuple[float, float]] = field(default_factory=list)
    shifts: dict[int, list[Span]] = field(default_factory=dict)
    puck: dict[int, list[Span]] = field(default_factory=dict)
    periods: list[float] = field(default_factory=list)  # when each one starts
    issues: list[dict] = field(default_factory=list)


def in_order(tags: list[TagInfo]) -> list[TagInfo]:
    return sorted(tags, key=lambda tag: (tag.t, ORDER[tag.kind], tag.id))


def overlap(start: float, end: float, live: list[tuple[float, float]]) -> list[tuple[float, float]]:
    pieces = [(max(start, a), min(end, b)) for a, b in live]
    return [(a, b) for a, b in pieces if b > a]


def read_tags(players: list[PlayerInfo], tags: list[TagInfo], duration: float) -> Timeline:
    """Walk through the tags once, in order, keeping track of who is on and who has the puck."""
    line = Timeline(shifts={p.id: [] for p in players}, puck={p.id: [] for p in players})
    number = {p.id: f"#{p.number}" for p in players}
    goalies = {p.id for p in players if p.position == "G"}
    on_ice: dict[int, Span] = {}
    play_since: float | None = None
    holding: tuple[int, Span] | None = None

    def flag(tag: TagInfo, text: str) -> None:
        line.issues.append({"t": tag.t, "tag_id": tag.id, "text": text})

    def let_go(t: float) -> None:
        nonlocal holding
        if holding:
            player_id, span = holding
            span.end = t
            line.puck[player_id].append(span)
            holding = None

    ordered = in_order(tags)
    if ordered and not any(tag.kind == "play_start" for tag in ordered):
        flag(ordered[0], "No faceoff is marked yet, so ice time and puck time stay at zero.")

    for tag in ordered:
        data = tag.data
        if tag.kind == "play_start":
            if play_since is not None:
                flag(tag, "Play starts twice without a whistle in between.")
            else:
                play_since = tag.t

        elif tag.kind == "play_stop":
            if play_since is None:
                flag(tag, "There is a whistle here, but play wasn't running.")
            else:
                line.live.append((play_since, tag.t))
                play_since = None
            let_go(tag.t)

        elif tag.kind == "period":
            if play_since is not None:
                flag(tag, "A new period starts, but there was no whistle to end the last one.")
                line.live.append((play_since, tag.t))
                play_since = None
            let_go(tag.t)
            if line.periods:  # everyone's shift ends with the period, but the first lineup may be tagged early
                for pid, span in on_ice.items():
                    span.end = tag.t
                    line.shifts[pid].append(span)
                on_ice.clear()
            line.periods.append(tag.t)

        elif tag.kind == "change":
            for pid in data["off"]:
                if pid not in on_ice:
                    flag(tag, f"{number[pid]} goes off but wasn't on the ice.")
                    continue
                span = on_ice.pop(pid)
                span.end = tag.t
                span.estimated |= not data["seen"]
                line.shifts[pid].append(span)
            for pid in data["on"]:
                if pid in on_ice:
                    flag(tag, f"{number[pid]} comes on but was already on the ice.")
                    continue
                on_ice[pid] = Span(tag.t, tag.t, tag.id, estimated=not data["seen"])
            if len(on_ice) > 6 and data["on"]:
                flag(tag, f"{len(on_ice)} of our players are on the ice. The most allowed is six.")

        elif tag.kind == "puck":
            let_go(tag.t)
            if play_since is None and data["holder"] != "loose":
                flag(tag, "Someone gets the puck while play is stopped. Is a faceoff missing?")
            if data["holder"] == "unknown":
                flag(tag, "One of our players has the puck, but we don't know who.")
            if data["holder"] == "player":
                pid = data["player_id"]
                if pid not in on_ice:
                    flag(tag, f"{number[pid]} has the puck but isn't on the ice.")
                holding = (pid, Span(tag.t, tag.t, tag.id))

        elif tag.kind == "shot":
            if data["x"] is None:
                flag(tag, "This shot has no location, so it isn't on the shot map.")
            pid = data["player_id"]
            if data["team"] == "us" and pid is None:
                flag(tag, "We took a shot, but we don't know who.")
            elif pid is not None and pid not in on_ice:
                flag(tag, f"{number[pid]} takes a shot but isn't on the ice.")
            for helper in data["assists"]:
                if helper not in on_ice:
                    flag(tag, f"{number[helper]} gets an assist but isn't on the ice.")

    # The end of the video ends whatever is still going on.
    let_go(duration)
    if play_since is not None:
        line.live.append((play_since, duration))
    for pid, span in on_ice.items():
        span.end = duration
        line.shifts[pid].append(span)

    for spans in (line.shifts, line.puck):
        for pid, items in spans.items():
            for span in items:
                pieces = overlap(span.start, span.end, line.live)
                span.live = sum(b - a for a, b in pieces)
                if pieces:  # skip the waiting around before and after live play
                    span.start, span.end = pieces[0][0], pieces[-1][1]
            spans[pid] = [span for span in items if span.live > 0]

    for pid, items in line.shifts.items():
        for span in items:
            if span.live > LONG_SHIFT and pid not in goalies:
                line.issues.append(
                    {"t": span.start, "tag_id": span.tag_id, "text": f"{number[pid]} has a very long shift. Is a line change missing?"}
                )
    line.issues.sort(key=lambda issue: issue["t"])
    return line


def clip(start: float, end: float, before: float, after: float, duration: float, **rest) -> dict:
    return {"start": round(max(0.0, start - before), 3), "end": round(min(duration, end + after), 3), "t": start, **rest}


def is_chance(shot: dict) -> bool:
    """Expects a location already turned so that we attack right and they attack left."""
    if shot["result"] == "goal":
        return True
    if shot["result"] == "blocked" or shot["x"] is None:
        return False
    x = shot["x"] if shot["team"] == "us" else -shot["x"]
    return SLOT_START <= x <= SLOT_END and abs(shot["y"]) <= SLOT_HALF_WIDTH


def shot_summary(shots: list[dict]) -> dict:
    results = [shot["result"] for shot in shots]
    return {
        "goals": results.count("goal"),
        "on_goal": results.count("goal") + results.count("saved"),
        "missed": results.count("missed"),
        "blocked": results.count("blocked"),
        "chances": sum(shot["chance"] for shot in shots),
        "clips": shots,
    }


def build_report(players: list[PlayerInfo], tags: list[TagInfo], duration: float) -> dict:
    line = read_tags(players, tags, duration)
    by_id = {p.id: p for p in players}

    starts = line.periods[1:]  # anything before the second period belongs to the first
    shots: dict[str, list[dict]] = {"us": [], "them": []}
    ordered = in_order(tags)
    attack = next((tag.data["attack"] for tag in ordered if tag.kind == "period"), "right")
    for tag in ordered:
        if tag.kind == "period":
            attack = tag.data["attack"]
        if tag.kind != "shot":
            continue
        data = dict(tag.data)
        if attack == "left" and data["x"] is not None:
            data["x"], data["y"] = -data["x"], -data["y"]
        if data["team"] == "us":
            shooter = by_id.get(data["player_id"])
            who = f"#{shooter.number} {shooter.name}" if shooter else "Unknown player"
        else:
            who = "Opponent" if data["opponent_number"] is None else f"Opponent #{data['opponent_number']}"
        helpers = ", ".join(f"#{by_id[pid].number}" for pid in data["assists"])
        shots[data["team"]].append(
            clip(
                tag.t, tag.t, 5, 3, duration,
                tag_id=tag.id, player_id=data["player_id"], result=data["result"], assists=data["assists"],
                x=data["x"], y=data["y"], chance=is_chance(data), period=1 + sum(tag.t >= start for start in starts),
                label=f"{RESULTS[data['result']]}: {who}" + (f", assisted by {helpers}" if helpers else ""),
            )
        )  # fmt: skip

    rows = []
    for p in players:
        shifts, puck = line.shifts[p.id], line.puck[p.id]
        ice_time = sum(s.live for s in shifts)
        rows.append(
            {
                "id": p.id, "number": p.number, "name": p.name, "position": p.position,
                "ice_time": round(ice_time, 2),
                "ice_time_estimated": any(s.estimated for s in shifts),
                "average_shift": round(ice_time / len(shifts), 2) if shifts else 0,
                "puck_time": round(sum(s.live for s in puck), 2),
                "shifts": [
                    clip(s.start, s.end, 0, 0, duration, tag_id=s.tag_id, seconds=round(s.live, 2),
                         estimated=s.estimated, label=f"Shift {i}")
                    for i, s in enumerate(shifts, 1)
                ],
                "puck": [
                    clip(s.start, s.end, 2, 1, duration, tag_id=s.tag_id, seconds=round(s.live, 2), label=f"With the puck {i}")
                    for i, s in enumerate(puck, 1)
                ],
                "shots": shot_summary([s for s in shots["us"] if s["player_id"] == p.id]),
                "assists": [s for s in shots["us"] if p.id in s["assists"]],
            }
        )  # fmt: skip

    return {
        "live_time": round(sum(b - a for a, b in line.live), 2),
        "periods": line.periods or [0.0],
        "us": shot_summary(shots["us"]),
        "them": shot_summary(shots["them"]),
        "players": rows,
        "issues": line.issues,
    }
