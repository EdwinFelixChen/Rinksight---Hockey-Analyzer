import shutil
import subprocess
import time

import pytest

from rinksight.config import SAMPLE_DIR, game_dir
from rinksight.models import Session, Tag
from rinksight.video import ffmpeg


def add_roster(client):
    team = client.post("/api/players/import", json={"text": "Number,Name,Position\n31,Okafor,G\n17,Bell,C\n5\tReid\tD\n"}).json()
    return {p["number"]: p["id"] for p in team["players"]}


@pytest.fixture
def game(client, tmp_path):
    """A game with a ten-second video, prepared the way a real upload is."""
    ids = add_roster(client)
    made = client.post("/api/games", json={"opponent": "Wolves", "played_on": "2026-12-20", "player_ids": list(ids.values())}).json()
    clip = tmp_path / "clip.mov"
    subprocess.run([ffmpeg(), "-loglevel", "error", "-f", "lavfi", "-i", "testsrc=d=10:s=321x241:r=25", str(clip)], check=True)
    response = client.post(f"/api/games/{made['id']}/video?filename=Clip.MOV", content=clip.read_bytes())
    assert response.status_code == 200, response.text
    for _ in range(100):
        made = client.get(f"/api/games/{made['id']}").json()
        if made["video"]["status"] != "preparing":
            break
        time.sleep(0.1)
    return made | {"ids": ids, "url": f"/api/games/{made['id']}"}


def test_roster_import_reads_commas_tabs_and_headings(client):
    add_roster(client)
    players = client.get("/api/team").json()["players"]
    assert [(p["number"], p["position"]) for p in players] == [(5, "D"), (17, "F"), (31, "G")]


def test_roster_problems_are_explained_and_nothing_is_half_saved(client):
    add_roster(client)
    assert client.post("/api/players", json={"number": 17, "name": "Else", "position": "F"}).status_code == 409
    bad = client.post("/api/players/import", json={"text": "8,Good,F\n9\n"})
    assert bad.status_code == 422 and "Line 2" in bad.json()["detail"]
    assert client.post("/api/players/import", json={"text": "8,One,F\n8,Two,F\n"}).status_code == 422
    assert len(client.get("/api/team").json()["players"]) == 3


def test_upload_prepares_a_playable_video(client, game):
    assert game["video"]["status"] == "ready", game["video"]
    assert game["video"]["duration"] == pytest.approx(10, abs=0.1)
    assert game["video"]["fps"] == 25
    part = client.get(game["url"] + "/video", headers={"Range": "bytes=0-99"})
    assert part.status_code == 206 and len(part.content) == 100


def test_a_file_that_is_not_a_video_fails_clearly(client):
    ids = add_roster(client)
    made = client.post("/api/games", json={"opponent": "W", "played_on": "2026-12-20", "player_ids": list(ids.values())}).json()
    url = f"/api/games/{made['id']}"
    assert client.post(url + "/video?filename=notes.txt", content=b"hi").status_code == 422
    client.post(url + "/video?filename=notes.mp4", content=b"not a video")
    for _ in range(50):
        status = client.get(url).json()["video"]
        if status["status"] == "failed":
            break
        time.sleep(0.1)
    assert "doesn't look like a video" in status["error"]


def test_tag_edit_delete_and_undo_all_the_way_back(client, game):
    url, bell = game["url"], game["ids"][17]
    client.post(url + "/tags", json={"kind": "play_start", "t": 1})
    puck = client.post(url + "/tags", json={"kind": "puck", "t": 2, "data": {"holder": "player", "player_id": bell}}).json()
    client.put(f"{url}/tags/{puck['tag_id']}", json={"t": 3, "data": {"holder": "loose"}})
    client.delete(f"{url}/tags/{puck['tag_id']}")
    assert len(client.get(url + "/tags").json()["tags"]) == 1

    back = client.post(url + "/undo").json()
    assert back["tag"]["id"] == puck["tag_id"] and back["tag"]["data"]["holder"] == "loose"
    assert client.post(url + "/undo").json()["tag"]["data"]["player_id"] == bell
    assert client.post(url + "/undo").json()["tag"] is None
    assert client.post(url + "/undo").json()["tag"] is None
    assert client.get(url + "/tags").json()["tags"] == []
    assert client.post(url + "/undo").status_code == 409


@pytest.mark.parametrize(
    "tag",
    [
        {"kind": "puck", "t": 1, "data": {"holder": "player"}},
        {"kind": "puck", "t": 1, "data": {"holder": "player", "player_id": 999}},
        {"kind": "puck", "t": 11, "data": {"holder": "loose"}},
        {"kind": "puck", "t": -1, "data": {"holder": "loose"}},
        {"kind": "change", "t": 1, "data": {"on": [], "off": []}},
        {"kind": "shot", "t": 1, "data": {"team": "them", "result": "saved", "player_id": 1}},
        {"kind": "shot", "t": 1, "data": {"team": "us", "result": "nice"}},
        {"kind": "shot", "t": 1, "data": {"team": "us", "result": "saved", "x": 5}},
        {"kind": "shot", "t": 1, "data": {"team": "us", "result": "saved", "x": 50, "y": 0}},
        {"kind": "shot", "t": 1, "data": {"team": "them", "result": "goal", "assists": [1]}},
        {"kind": "period", "t": 1, "data": {"attack": "up"}},
        {"kind": "dance", "t": 1, "data": {}},
    ],
)
def test_tags_that_make_no_sense_are_refused(client, game, tag):
    assert client.post(game["url"] + "/tags", json=tag).status_code == 422
    assert client.get(game["url"] + "/tags").json()["tags"] == []


def test_changing_a_tag_means_the_game_needs_checking_again(client, game):
    client.patch(game["url"], json={"checked": True})
    assert client.get(game["url"]).json()["checked"] is True
    client.post(game["url"] + "/tags", json={"kind": "play_start", "t": 1})
    assert client.get(game["url"]).json()["checked"] is False


def test_a_player_with_tags_stays_on_the_game(client, game):
    ids = game["ids"]
    client.post(game["url"] + "/tags", json={"kind": "change", "t": 1, "data": {"on": [ids[17]]}})
    assert client.patch(game["url"], json={"player_ids": [ids[5]]}).status_code == 409
    assert client.patch(game["url"], json={"player_ids": [ids[5], ids[17]]}).status_code == 200
    assert client.delete(f"/api/players/{ids[17]}").status_code == 409


def test_shots_saved_before_locations_existed_still_open(client, game):
    with Session() as db:
        db.add(Tag(game_id=game["id"], kind="shot", t=2, data={"team": "us", "result": "saved", "player_id": game["ids"][17], "opponent_number": None}))
        db.commit()
    tag = client.get(game["url"] + "/tags").json()["tags"][0]
    assert tag["data"]["x"] is None and tag["data"]["assists"] == []
    assert client.get(game["url"] + "/report").json()["us"]["on_goal"] == 1
    assert client.post(game["url"] + "/tags", json={"kind": "play_start", "t": 1}).status_code == 200


def test_a_player_can_be_compared_across_games(client, game):
    bell = game["ids"][17]
    client.post(game["url"] + "/tags", json={"kind": "change", "t": 0, "data": {"on": [bell]}})
    client.post(game["url"] + "/tags", json={"kind": "play_start", "t": 1})
    client.post(game["url"] + "/tags", json={"kind": "play_stop", "t": 6})
    games = client.get(f"{game['url']}/players/{bell}/games").json()
    assert [(g["opponent"], g["ice_time"], g["shifts"]) for g in games] == [("Wolves", 5, 1)]
    assert client.get(f"{game['url']}/players/999/games").status_code == 404


def test_deleting_a_game_removes_its_video_and_tags(client, game):
    client.post(game["url"] + "/tags", json={"kind": "play_start", "t": 1})
    assert game_dir(game["id"]).exists()
    assert client.delete(game["url"]).status_code == 200
    assert not game_dir(game["id"]).exists()
    assert client.get(game["url"]).status_code == 404


def test_other_websites_cannot_change_anything(client):
    assert client.post("/api/sample", headers={"Origin": "https://example.com"}).status_code == 403
    assert client.get("/api/games", headers={"Host": "example.com"}).status_code == 400


def test_sample_game_matches_the_animation(client):
    """The animation's script says who had the puck and when. These are its totals, added up by hand."""
    if not shutil.which("ffmpeg") and not (SAMPLE_DIR / "sample-game.mp4").exists():
        pytest.skip("no sample")
    game = client.post("/api/sample").json()
    assert client.post("/api/sample").json()["id"] == game["id"]  # only one copy
    assert game["score"] == {"us": 1, "them": 0}
    report = client.get(f"/api/games/{game['id']}/report").json()
    rows = {r["number"]: r for r in report["players"]}
    assert report["issues"] == []
    assert report["live_time"] == pytest.approx(74.1)
    assert {n: r["ice_time"] for n, r in rows.items()} == pytest.approx(
        {31: 74.1} | dict.fromkeys([4, 7, 9, 17, 22], 52.6) | dict.fromkeys([5, 27, 11, 14, 19], 21.5)
    )
    assert {n: r["puck_time"] for n, r in rows.items()} == pytest.approx(
        {31: 0, 4: 4.2, 7: 3.3, 9: 6.2, 17: 6.0, 22: 6.6, 5: 3.5, 27: 0, 11: 1.7, 14: 4.1, 19: 0}
    )
    assert (report["us"]["on_goal"], report["us"]["missed"]) == (3, 1)
    assert (report["them"]["on_goal"], report["them"]["blocked"]) == (1, 1)
    assert (report["us"]["chances"], report["them"]["chances"]) == (4, 0)
    assert {n for n, r in rows.items() if r["assists"]} == {5, 14}
