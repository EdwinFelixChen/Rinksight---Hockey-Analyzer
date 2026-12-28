"""Small games worked out by hand."""

import pytest

from rinksight.stats import PlayerInfo, TagInfo, build_report

GOALIE, BELL, REID = PlayerInfo(1, 31, "Okafor", "G"), PlayerInfo(2, 17, "Bell", "F"), PlayerInfo(3, 5, "Reid", "D")
PLAYERS = [GOALIE, BELL, REID]


def game(*tags, duration=300.0):
    made = [TagInfo(i, kind, t, data) for i, (kind, t, data) in enumerate(tags, 1)]
    report = build_report(PLAYERS, made, duration)
    return report, {row["number"]: row for row in report["players"]}


def change(t, on=(), off=(), seen=True):
    return ("change", t, {"on": list(on), "off": list(off), "seen": seen})


def puck(t, player=None, holder=None):
    return ("puck", t, {"holder": holder or "player", "player_id": player})


def shot(t, player=None, team="us", result="saved"):
    return ("shot", t, {"team": team, "result": result, "player_id": player, "opponent_number": None})


def start(t):
    return ("play_start", t, {})


def stop(t):
    return ("play_stop", t, {})


def texts(report):
    return " ".join(issue["text"] for issue in report["issues"])


def test_ice_time_only_counts_live_play_and_a_whistle_does_not_end_a_shift():
    report, rows = game(change(0, on=[2]), start(10), stop(30), start(50), change(65, on=[3], off=[2]), stop(80))
    bell = rows[17]
    assert bell["ice_time"] == 20 + 15
    assert len(bell["shifts"]) == 1
    assert (bell["shifts"][0]["start"], bell["shifts"][0]["end"]) == (10, 65)
    assert rows[5]["ice_time"] == 15
    assert report["live_time"] == 50


def test_average_shift_and_two_shifts():
    _, rows = game(change(0, on=[2]), start(0), change(20, off=[2]), change(40, on=[2]), change(50, off=[2]), stop(60))
    assert rows[17]["ice_time"] == 30
    assert rows[17]["average_shift"] == 15
    assert [s["seconds"] for s in rows[17]["shifts"]] == [20, 10]


def test_a_shift_with_no_live_play_is_not_a_shift():
    _, rows = game(change(0, on=[2]), change(5, off=[2]), start(10), stop(20))
    assert rows[17]["shifts"] == []


def test_puck_time_ends_with_the_next_puck_tag_or_the_whistle():
    _, rows = game(
        change(0, on=[2, 3]), start(0), puck(5, 2), puck(8, holder="loose"), puck(9, 3), puck(11, 2), stop(15), puck(18, 2), start(20), stop(30)
    )
    # 5-8 and 11-15, then the puck picked up during the stoppage counts once play is live again
    assert rows[17]["puck_time"] == 3 + 4 + 10
    assert rows[5]["puck_time"] == 2


def test_opponent_and_unknown_end_our_puck_time():
    report, rows = game(change(0, on=[2]), start(0), puck(5, 2), puck(6, holder="opponent"), puck(10, 2), puck(12, holder="unknown"), stop(20))
    assert rows[17]["puck_time"] == 3
    assert "don't know who" in texts(report)


def test_unseen_change_makes_ice_time_an_estimate():
    _, rows = game(change(0, on=[2, 3]), start(0), change(20, off=[2], seen=False), stop(30))
    assert rows[17]["ice_time_estimated"] is True
    assert rows[5]["ice_time_estimated"] is False


def test_shots_are_counted_by_result_and_each_has_a_clip():
    report, rows = game(
        change(0, on=[2]), start(0), shot(3, 2, result="goal"), shot(20, 2), shot(30, 2, result="missed"),
        shot(40, 2, result="blocked"), shot(50, team="them", result="goal"), stop(60), duration=60,
    )  # fmt: skip
    shots = rows[17]["shots"]
    assert (shots["goals"], shots["on_goal"], shots["missed"], shots["blocked"]) == (1, 2, 1, 1)
    assert (report["us"]["goals"], report["them"]["goals"]) == (1, 1)
    assert shots["clips"][0]["start"] == 0  # never before the video begins
    assert (shots["clips"][1]["start"], shots["clips"][1]["end"]) == (15, 23)


def test_play_still_running_at_the_end_of_the_video():
    _, rows = game(change(0, on=[2]), start(10), puck(20, 2), duration=40)
    assert rows[17]["ice_time"] == 30
    assert rows[17]["puck_time"] == 20


@pytest.mark.parametrize(
    "tags, expected",
    [
        ([start(0), puck(5, 2)], "#17 has the puck but isn't on the ice"),
        ([start(0), shot(5, 2)], "#17 takes a shot but isn't on the ice"),
        ([start(0), shot(5)], "we don't know who"),
        ([change(0, on=[2]), start(1), change(5, on=[2])], "already on the ice"),
        ([start(0), change(5, off=[2])], "wasn't on the ice"),
        ([change(0, on=[2])], "No faceoff is marked"),
        ([start(0), start(5)], "starts twice"),
        ([start(0), stop(5), stop(6)], "play wasn't running"),
        ([change(0, on=[2]), start(1)], "very long shift"),
    ],
)
def test_things_that_look_wrong_are_listed(tags, expected):
    report, _ = game(*tags)
    assert expected in texts(report)


def test_seven_players_on_the_ice_is_flagged_and_goalies_may_stay_on():
    crowd = [PlayerInfo(i, i, f"P{i}", "F") for i in range(1, 8)]
    tags = [TagInfo(1, "change", 0, {"on": list(range(1, 8)), "off": [], "seen": True}), TagInfo(2, "play_start", 0, {})]
    assert "7 of our players" in texts(build_report(crowd, tags, 60))
    report, _ = game(change(0, on=[1]), start(0))
    assert report["issues"] == []
