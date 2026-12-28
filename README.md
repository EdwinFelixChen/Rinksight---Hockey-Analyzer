# RinkSight

Turns a recorded hockey game into ice time, puck time and shots, with the video behind every number.

You upload a game, tag what happens while it plays, and the app does the counting. It runs on your own computer: videos, rosters and tags stay in the `data` folder and are never uploaded anywhere.

## Start it

You need [Python 3.11 or newer](https://www.python.org/downloads/) and [Node.js 22 or newer](https://nodejs.org).

```
python3 start.py
```

On Windows, use `py start.py`. The first start takes a minute or two, then RinkSight opens in your browser. Choose **Open the sample game** to look around.

## How tagging works

Go through the video once for each step.

| Step | What to do |
| --- | --- |
| 1. Line changes | `F` for a faceoff and `W` for a whistle. When players change, type each number that comes on or goes off, then `Enter`. |
| 2. Puck | Type the number of whoever gets the puck. `O` is the opponent and `L` is a loose puck. |
| 3. Shots | `S` for our shot or `A` for theirs, then the number, then `G` goal, `V` saved, `M` missed or `B` blocked. |

`Space` plays and pauses, the arrow keys jump, `,` and `.` move one frame, `[` and `]` change the speed, and `Ctrl Z` undoes. Everything also works with the mouse.

## What the numbers mean

- **Ice time** is time on the ice while play is live, from faceoff to whistle.
- **A shift** runs from coming on to going off. A whistle doesn't end it.
- **Puck time** runs from getting the puck to losing it, while play is live.
- **A shot on goal** is a goal or a saved shot.

## What isn't here yet

This is the first small version. Still to come: periods, shot locations and scoring chances, assists, faceoff wins, player pages, resuming an interrupted upload, logins, and heatmaps. There are no logins, so only run it on your own computer.

## How it's organized

| Folder | What's in it |
| --- | --- |
| `server/rinksight` | The API (`app.py`), the stats rules (`stats.py`), tag types (`schemas.py`), the database (`models.py`) and video preparation (`video.py`) |
| `web/src` | The web app: `pages`, the tagging screen in `tagging`, and the report and clips in `components` |
| `sample` | The animated sample game, and the script that draws it |

Stats are never stored. They are worked out from the tags each time, so fixing a tag fixes every number.

## Working on the code

```
cd server && ../.venv/bin/pip install -r requirements-dev.txt && ../.venv/bin/python -m pytest
cd web && npm test && npm run build
cd web && npm run e2e     # tags the sample game from start to finish in a real browser
```

For live reloading, run `npm run dev` in `web` next to `../.venv/bin/python -m uvicorn rinksight.app:app` in `server`.
