import { describe as group, expect, test } from "vitest";
import type { Tag } from "../types";
import { inOrder, livePlay, momentAt, togglePlayer } from "./state";

const tags = inOrder([
  { id: 5, kind: "puck", t: 12, data: { holder: "player", player_id: 1 } },
  { id: 2, kind: "play_start", t: 10, data: {} },
  { id: 1, kind: "change", t: 10, data: { on: [1, 2], off: [], seen: true } },
  { id: 3, kind: "play_stop", t: 20, data: {} },
  { id: 4, kind: "change", t: 20, data: { on: [3], off: [1], seen: true } },
] as Tag[]);

group("momentAt", () => {
  test("before anything, during play, and after the whistle", () => {
    expect(momentAt(tags, 5)).toMatchObject({ live: false, onIce: new Set(), puck: null, period: 1, attack: "right" });
    expect(momentAt(tags, 15)).toMatchObject({ live: true, onIce: new Set([1, 2]), puck: { holder: "player", player_id: 1 } });
    expect(momentAt(tags, 20)).toMatchObject({ live: false, onIce: new Set([2, 3]), puck: null });
  });
  test("leaves out the tag being edited", () => {
    expect(momentAt(tags, 20, 4).onIce).toEqual(new Set([1, 2]));
  });
});

test("a new period clears the ice and can change direction", () => {
  const periods = inOrder([
    { id: 1, kind: "change", t: 0, data: { on: [1], off: [], seen: true } },
    { id: 2, kind: "period", t: 1, data: { attack: "left" } },
    { id: 3, kind: "period", t: 50, data: { attack: "right" } },
  ]);
  expect(momentAt(periods, 0)).toMatchObject({ period: 1, attack: "left", onIce: new Set([1]) });
  expect(momentAt(periods, 5)).toMatchObject({ period: 1, attack: "left", onIce: new Set([1]) });
  expect(momentAt(periods, 50)).toMatchObject({ period: 2, attack: "right", onIce: new Set() });
});

test("choosing a player in a line change moves them, and choosing again takes it back", () => {
  const start = { on: [], off: [], seen: true };
  const off = togglePlayer(start, 1, new Set([1]));
  expect(off).toEqual({ on: [], off: [1], seen: true });
  expect(togglePlayer(off, 2, new Set([1]))).toEqual({ on: [2], off: [1], seen: true });
  expect(togglePlayer(off, 1, new Set([1]))).toEqual(start);
});

test("play that never stops runs to the end of the video", () => {
  expect(livePlay(tags, 60)).toEqual([[10, 20]]);
  expect(livePlay(tags.slice(0, 3), 60)).toEqual([[10, 60]]);
});
