"""Draws the sample game and writes the tags that match it.

The video is an animation made here from scratch, so there is nothing to license and
nobody real in it. Because the script decides who has the puck and when, it also knows
the correct answers, which makes the sample a fair test of the stats.

Only needed to change the sample:  pip install pillow numpy  and have ffmpeg installed.
"""

import json
import math
import random
import subprocess
import sys
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFont

HERE = Path(__file__).parent
FPS, LENGTH = 30, 87.0
W, H, SCALE = 1280, 720, 24  # pixels, and pixels per metre
HALF_L, HALF_W = 30.5, 13.0  # half the rink, in metres
TOP = 64  # pixels above the ice, for the clock

US = {31: "G", 4: "D", 7: "D", 9: "F", 17: "F", 22: "F", 5: "D", 27: "D", 11: "F", 14: "F", 19: "F"}
NAMES = {31: "Okafor", 4: "Lindgren", 7: "Marsh", 9: "Tremblay", 17: "Bell", 22: "Novak",
         5: "Reid", 27: "Castillo", 11: "Hayes", 14: "Dubois", 19: "Kerr"}
THEM = {30: "G", 3: "D", 6: "D", 8: "F", 10: "F", 21: "F"}
FIRST, SECOND = [4, 7, 9, 17, 22], [5, 27, 11, 14, 19]

# (from, to, number, start x, start y, end x, end y). We attack to the right.
TOUCHES = [
    (3.6, 6.4, 17, -1, 1, 8, 3), (7.0, 10.2, 9, 12, -7, 20, -8), (10.8, 13.0, 22, 19, 5, 20.5, 2),
    (14.4, 18.0, -8, 22, -6, 8, -8), (18.6, 22.5, -21, 3, 6, -14, 7), (23.2, 26.5, 7, -20, 6, -17, -3),
    (27.2, 29.0, 4, -15, 7, -6, 7), (31.0, 35.0, -3, 22, 8, 8, 5), (35.6, 38.0, -10, 0, -5, -16, -3),
    (40.0, 43.5, 5, -25, -6, -14, -9), (44.1, 48.2, 14, -6, -4, 10, -6), (48.7, 50.4, 11, 15, 3, 20, 2),
    (57.5, 60.5, -8, -2, -1, -15, -4), (61.6, 64.0, 4, -19, 1, -14, 6), (64.6, 69.0, 22, -7, 8, 12, 9),
    (69.5, 72.5, 9, 14, -2, 19, -5), (74.0, 78.0, -6, 27, 6, 14, 9), (78.8, 82.0, 17, 12, 5, 21, -1),
]  # fmt: skip
# (time, team, number, result, where the puck ends up, when it gets there)
SHOTS = [
    (13.0, "us", 22, "saved", (26.4, 0), 13.4), (38.0, "them", 10, "saved", (-26.4, 0), 38.5),
    (50.4, "us", 11, "goal", (27.8, 0.4), 50.8), (60.5, "them", 8, "blocked", (-19, -2), 60.8),
    (72.5, "us", 9, "missed", (29.5, 3), 73.1), (82.0, "us", 17, "saved", (26.4, 0.3), 82.4),
]  # fmt: skip
PLAY = [(3.0, 51.5), (57.0, 82.6)]
CHANGES = [(0.5, [31] + FIRST, []), (30.0, SECOND, FIRST), (54.0, FIRST, SECOND)]


ASSISTS = {50.4: [14, 5]}  # by the time of the goal


def tags() -> list[dict]:
    out = [{"kind": "period", "t": 0, "data": {"attack": "right"}}]
    out += [{"kind": k, "t": t, "data": {}} for a, b in PLAY for k, t in (("play_start", a), ("play_stop", b))]
    out += [{"kind": "change", "t": t, "data": {"on": on, "off": off}} for t, on, off in CHANGES]
    for start, end, who, *_ in TOUCHES:
        data = {"holder": "player", "player": who} if who > 0 else {"holder": "opponent"}
        out += [{"kind": "puck", "t": start, "data": data}, {"kind": "puck", "t": end, "data": {"holder": "loose"}}]
    for t, team, who, result, *_ in SHOTS:
        shooter = {"player": who} if team == "us" else {"opponent_number": who}
        x, y = puck_at(t)
        extra = {"assists": ASSISTS[t]} if t in ASSISTS else {}
        out.append({"kind": "shot", "t": t, "data": {"team": team, "result": result, **shooter, "x": round(x, 1), "y": round(y, 1), **extra}})
    return sorted(out, key=lambda tag: tag["t"])


def is_live(t: float) -> bool:
    return any(a <= t < b for a, b in PLAY)


def puck_at(t: float) -> tuple[float, float]:
    """With the carrier during a touch, and in a straight line between touches and shots."""
    if t >= 82.4:
        return (26.4, 0.3)
    if 52.5 <= t < 57.0:
        return (0, 0)
    points = [(0, 0, 0), (3.0, 0, 0)]
    for a, b, _, x0, y0, x1, y1 in TOUCHES:
        points += [(a, x0, y0), (b, x1, y1)]
    points += [(when, *spot) for *_, spot, when in SHOTS] + [(52.4, 27.8, 0.4), (57.0, 0, 0)]
    points.sort()
    for (t0, x0, y0), (t1, x1, y1) in zip(points, points[1:]):
        if t0 <= t <= t1:
            k = (t - t0) / (t1 - t0) if t1 > t0 else 1
            return (x0 + (x1 - x0) * k, y0 + (y1 - y0) * k)
    return points[-1][1:]


def on_ice_at(t: float) -> set[int]:
    now: set[int] = set()
    for when, on, off in [(0, CHANGES[0][1], []), *CHANGES[1:]]:
        if t >= when:
            now = (now - set(off)) | set(on)
    return now


class Skater:
    def __init__(self, number: int, ours: bool, slot: int, bench: tuple[float, float]):
        self.number, self.ours, self.slot, self.bench = number, ours, slot, bench
        self.x, self.y = bench
        self.phase = random.uniform(0, 6)

    def target(self, t: float, puck: tuple[float, float], playing: bool) -> tuple[float, float]:
        way = 1 if self.ours else -1
        if not playing:
            return self.bench
        if self.slot == 5:  # goalie
            return (-way * 26.6, max(-0.8, min(0.8, puck[1] * 0.12)))
        if not is_live(t) and t < 57:  # lining up for the faceoff
            spots = [(-7, -4), (-7, 4), (-1.2, -7), (-1.1, 0), (-1.2, 7)]
            return (spots[self.slot][0] * way, spots[self.slot][1])
        gaps = [(-9, -5), (-9, 5), (2, -8), (-3, 1.5), (2, 8)]
        gx, gy = gaps[self.slot]
        gx += 0 if self.ours else 1.5
        x = puck[0] + gx * way + 1.6 * math.sin(t * 0.7 + self.phase)
        y = puck[1] * 0.45 + gy + 1.3 * math.cos(t * 0.9 + self.phase)
        return (max(-27, min(27, x)), max(-11.8, min(11.8, y)))

    def move(self, t: float, dt: float, puck: tuple[float, float], playing: bool) -> None:
        who = self.number if self.ours else -self.number
        for a, b, holder, x0, y0, *_ in TOUCHES:
            if holder == who and a <= t <= b:
                dx = 0.75 if self.ours else -0.75
                self.x, self.y = puck[0] - dx, puck[1]
                return
            if holder == who and a - 2.2 <= t < a:  # skate to where the pass will arrive
                k = min(1, dt / (a - t))
                dx = 0.75 if self.ours else -0.75
                self.x += (x0 - dx - self.x) * k
                self.y += (y0 - self.y) * k
                return
        tx, ty = self.target(t, puck, playing)
        dx, dy = tx - self.x, ty - self.y
        far = math.hypot(dx, dy)
        step = min(far * 2.2 * dt, 9 * dt)
        if far > 0.01:
            self.x += dx / far * step
            self.y += dy / far * step


def font(size: int) -> ImageFont.FreeTypeFont:
    return ImageFont.truetype("DejaVuSans-Bold.ttf", size)


def disc(number: int, fill: str, ink: str) -> Image.Image:
    big = Image.new("RGBA", (168, 168))
    draw = ImageDraw.Draw(big)
    draw.ellipse((6, 6, 162, 162), fill=fill, outline="#14202b", width=8)
    draw.text((84, 82), str(number), font=font(84), fill=ink, anchor="mm")
    return big.resize((42, 42), Image.LANCZOS)


def rink() -> Image.Image:
    """The whole ice surface, drawn once at double size."""
    s, pad = SCALE * 2, 12.0  # metres of surround on each side
    width, height = int((HALF_L * 2 + pad * 2) * s), H * 2
    image = Image.new("RGB", (width, height), "#26323c")
    draw = ImageDraw.Draw(image)
    px = lambda x: (x + HALF_L + pad) * s  # noqa: E731
    py = lambda y: TOP * 2 + (y + HALF_W) * s  # noqa: E731
    box = (px(-HALF_L), py(-HALF_W), px(HALF_L), py(HALF_W))
    draw.rounded_rectangle(box, radius=8.5 * s, fill="#f4f8fa")
    ice = Image.new("L", image.size)
    ImageDraw.Draw(ice).rounded_rectangle(box, radius=8.5 * s, fill=255)
    lines = image.copy()
    draw = ImageDraw.Draw(lines)
    for x, colour, thick in [(-27.1, "#c8102e", 4), (27.1, "#c8102e", 4), (0, "#c8102e", 14), (-7.6, "#173fb5", 14), (7.6, "#173fb5", 14)]:
        draw.line((px(x), py(-HALF_W), px(x), py(HALF_W)), fill=colour, width=thick)
    circles = [(0, 0, "#173fb5")] + [(x, y, "#c8102e") for x in (-21, 21) for y in (-6.7, 6.7)]
    for x, y, colour in circles:
        draw.ellipse((px(x - 4.5), py(y - 4.5), px(x + 4.5), py(y + 4.5)), outline=colour, width=4)
        draw.ellipse((px(x - 0.3), py(y - 0.3), px(x + 0.3), py(y + 0.3)), fill=colour)
    for side in (-1, 1):
        a, b = sorted((27.1 * side, 25.3 * side))
        draw.rectangle((px(a), py(-1.2), px(b), py(1.2)), fill="#bcd8f2", outline="#c8102e", width=4)
        a, b = sorted((27.1 * side, 28.2 * side))
        draw.rectangle((px(a), py(-0.92), px(b), py(0.92)), outline="#c8102e", width=8)
    image.paste(lines, mask=ice)
    ImageDraw.Draw(image).rounded_rectangle(box, radius=8.5 * s, outline="#f2c230", width=10)
    return image.resize((width // 2, H), Image.LANCZOS)


def film(path: Path) -> None:
    random.seed(7)
    surface, pad = rink(), 12.0
    pictures = {n: disc(n, "#173fb5", "#ffffff") for n in US} | {-n: disc(n, "#ffffff", "#a3131f") for n in THEM}
    skaters = []
    for i, (n, position) in enumerate(US.items()):
        slot = 5 if position == "G" else (FIRST if n in FIRST else SECOND).index(n)
        skaters.append(Skater(n, True, slot, (-12 + i * 2.0, 14.0)))
    skaters += [Skater(n, False, 5 if p == "G" else i - 1, (4 + i * 2.0, 14.0)) for i, (n, p) in enumerate(THEM.items())]
    dt = 1 / FPS
    for step in range(240):  # let everyone settle before the video starts
        for s in skaters:
            s.move(0, dt, (0, 0), not s.ours or s.number in on_ice_at(0))

    command = ["ffmpeg", "-y", "-loglevel", "error", "-f", "rawvideo", "-pix_fmt", "rgb24", "-s", f"{W}x{H}", "-r", str(FPS), "-i", "-",
               "-c:v", "libx264", "-preset", "slow", "-tune", "animation", "-crf", "31", "-pix_fmt", "yuv420p", "-g", str(FPS // 2), "-movflags", "+faststart", str(path)]  # fmt: skip
    encoder = subprocess.Popen(command, stdin=subprocess.PIPE)
    camera, score, title, small = 0.0, 0, font(26), font(17)
    for frame in range(int(LENGTH * FPS)):
        t = frame / FPS
        puck = puck_at(t)
        playing = on_ice_at(t)
        camera += (max(-10, min(10, puck[0] * 0.75)) - camera) * 1.6 * dt  # the camera follows the play
        left = (camera + HALF_L + pad) * SCALE - W / 2
        image = surface.crop((round(left), 0, round(left) + W, H))
        spot = lambda x, y: (round((x - camera) * SCALE + W / 2), round(TOP + (y + HALF_W) * SCALE))  # noqa: E731
        for s in skaters:
            s.move(t, dt, puck, not s.ours or s.number in playing)
            picture = pictures[s.number if s.ours else -s.number]
            x, y = spot(s.x, s.y)
            image.paste(picture, (x - 21, y - 21), picture)
        draw = ImageDraw.Draw(image)
        x, y = spot(*puck)
        draw.ellipse((x - 7, y - 7, x + 7, y + 7), fill="#14202b", outline="#f2c230", width=2)
        score = 1 if t >= 50.8 else score
        played = sum(max(0, min(t, b) - a) for a, b in PLAY)
        clock = 1200 - played
        draw.rectangle((0, 0, W, 44), fill="#14202b")
        draw.text((20, 22), f"HAWKS {score}   WOLVES 0", font=title, fill="#ffffff", anchor="lm")
        draw.text((W / 2, 22), f"{int(clock // 60)}:{int(clock % 60):02d}", font=title, fill="#f2c230", anchor="mm")
        note = "PLAY" if is_live(t) else "STOPPED"
        draw.text((W - 20, 22), f"{note}   Sample animation, not a real game", font=small, fill="#c4ced6", anchor="rm")
        encoder.stdin.write(np.asarray(image).tobytes())
    encoder.stdin.close()
    if encoder.wait():
        raise SystemExit("ffmpeg failed")


if __name__ == "__main__":
    if "--tags-only" not in sys.argv:
        film(HERE / "sample-game.mp4")
    (HERE / "sample-game.json").write_text(
        json.dumps(
            {
                "team": "Hawks (sample)", "opponent": "Wolves", "played_on": "2026-12-20", "duration": LENGTH, "fps": FPS,
                "players": [{"number": n, "name": NAMES[n], "position": p} for n, p in US.items()],
                "tags": tags(),
            },
            indent=1,
        )
        + "\n"
    )  # fmt: skip
