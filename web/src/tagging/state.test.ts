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
    expect(momentAt(tags, 5)).toEqual({ live: false, onIce: new Set(), puck: null });
    expect(momentAt(tags, 15)).toEqual({ live: true, onIce: new Set([1, 2]), puck: { holder: "player", player_id: 1 } });
    expect(momentAt(tags, 20)).toEqual({ live: false, onIce: new Set([2, 3]), puck: null });
  });
  test("leaves out the tag being edited", () => {
    expect(momentAt(tags, 20, 4).onIce).toEqual(new Set([1, 2]));
  });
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
