import type { ChangeData, Player, PuckData, ShotData, Side, Tag } from "../types";

/** Same rule as ORDER in server/rinksight/stats.py. */
const ORDER = { play_stop: 0, period: 1, change: 2, play_start: 3, puck: 4, shot: 5 };

export function inOrder(tags: Tag[]): Tag[] {
  return [...tags].sort((a, b) => a.t - b.t || ORDER[a.kind] - ORDER[b.kind] || a.id - b.id);
}

/** `periodTag` is the tag that started this period, if there is one. */
export type Moment = { live: boolean; onIce: Set<number>; puck: PuckData | null; period: number; attack: Side; periodTag?: Extract<Tag, { kind: "period" }> };

/** What is going on at time t, from tags already in order. `skip` leaves out the tag being edited. */
export function momentAt(ordered: Tag[], t: number, skip?: number): Moment {
  // Anything before the first period tag belongs to the first period.
  const first = ordered.find((tag) => tag.kind === "period" && tag.id !== skip);
  const now: Moment = { live: false, onIce: new Set(), puck: null, period: 1, attack: first?.kind === "period" ? first.data.attack : "right" };
  for (const tag of ordered) {
    if (tag.t > t) break;
    if (tag.id === skip) continue;
    if (tag.kind === "play_start") now.live = true;
    else if (tag.kind === "play_stop") {
      now.live = false;
      now.puck = null;
    } else if (tag.kind === "period") {
      if (now.periodTag) {
        now.period++;
        now.onIce.clear();
      }
      now.periodTag = tag;
      now.attack = tag.data.attack;
      now.live = false;
      now.puck = null;
    } else if (tag.kind === "change") {
      tag.data.off.forEach((id) => now.onIce.delete(id));
      tag.data.on.forEach((id) => now.onIce.add(id));
    } else if (tag.kind === "puck") now.puck = tag.data;
  }
  return now;
}

/** Choosing a player during a line change moves them on or off; choosing them again takes that back. */
export function togglePlayer(change: ChangeData, id: number, onIce: Set<number>): ChangeData {
  const without = { ...change, on: change.on.filter((p) => p !== id), off: change.off.filter((p) => p !== id) };
  if (change.on.includes(id) || change.off.includes(id)) return without;
  return onIce.has(id) ? { ...without, off: [...without.off, id] } : { ...without, on: [...without.on, id] };
}

/** Stretches of live play, for shading the timeline. */
export function livePlay(ordered: Tag[], duration: number): [number, number][] {
  const out: [number, number][] = [];
  let since: number | null = null;
  for (const tag of ordered) {
    if (tag.kind === "play_start") since ??= tag.t;
    if ((tag.kind === "play_stop" || tag.kind === "period") && since !== null) {
      out.push([since, tag.t]);
      since = null;
    }
  }
  if (since !== null) out.push([since, duration]);
  return out;
}

export function describe(tag: Tag, players: Map<number, Player>): { title: string; detail: string } {
  const names = (ids: number[]) => ids.map((id) => `#${players.get(id)?.number}`).join(", ");
  const who = (id: number | null) => (id === null ? "Unknown player" : `#${players.get(id)?.number} ${players.get(id)?.name}`);
  switch (tag.kind) {
    case "play_start":
      return { title: "Faceoff", detail: "Play starts" };
    case "period":
      return { title: "Period starts", detail: `We attack ${tag.data.attack}` };
    case "play_stop":
      return { title: "Whistle", detail: "Play stops" };
    case "change": {
      const parts = [tag.data.on.length && `On ${names(tag.data.on)}`, tag.data.off.length && `Off ${names(tag.data.off)}`];
      if (!tag.data.seen) parts.push("Not seen");
      return { title: "Line change", detail: parts.filter(Boolean).join(" · ") };
    }
    case "puck": {
      const holders = { player: who(tag.data.player_id), unknown: "Unknown player", opponent: "Opponent", loose: "Loose puck" };
      return { title: "Puck", detail: holders[tag.data.holder] };
    }
    case "shot":
      return { title: tag.data.team === "us" ? "Our shot" : "Their shot", detail: `${shooter(tag.data, who)}, ${tag.data.result}${helpers(names(tag.data.assists))}` };
  }
}

const helpers = (list: string) => (list ? `, assisted by ${list}` : "");

function shooter(shot: ShotData, who: (id: number | null) => string): string {
  if (shot.team === "us") return who(shot.player_id);
  return shot.opponent_number === null ? "Opponent" : `Opponent #${shot.opponent_number}`;
}
