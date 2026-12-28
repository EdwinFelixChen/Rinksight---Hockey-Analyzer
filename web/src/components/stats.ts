import { clock } from "../format";
import type { Clip, PlayerRow, Shots } from "../types";

export const onGoal = (shots: Shots) => shots.clips.filter((c) => c.result === "goal" || c.result === "saved");
export const chances = (shots: Shots) => shots.clips.filter((c) => c.chance);
export const withResult = (shots: Shots, result: string) => shots.clips.filter((c) => c.result === result);

export type Stat = { label: string; value: (p: PlayerRow) => number; show?: (p: PlayerRow) => string; clips: (p: PlayerRow) => Clip[] };

/** Every player stat, for the report's table and the player pages. To add one, add a line here. */
export const PLAYER_STATS: Stat[] = [
  { label: "Ice time", value: (p) => p.ice_time, show: (p) => (p.ice_time_estimated ? "about " : "") + clock(p.ice_time), clips: (p) => p.shifts },
  { label: "Shifts", value: (p) => p.shifts.length, clips: (p) => p.shifts },
  { label: "Average shift", value: (p) => p.average_shift, show: (p) => clock(p.average_shift), clips: (p) => p.shifts },
  { label: "Puck time", value: (p) => p.puck_time, show: (p) => clock(p.puck_time), clips: (p) => p.puck },
  { label: "Times with puck", value: (p) => p.puck.length, clips: (p) => p.puck },
  { label: "Shots on goal", value: (p) => p.shots.on_goal, clips: (p) => onGoal(p.shots) },
  { label: "Scoring chances", value: (p) => p.shots.chances, clips: (p) => chances(p.shots) },
  { label: "Goals", value: (p) => p.shots.goals, clips: (p) => withResult(p.shots, "goal") },
  { label: "Assists", value: (p) => p.assists.length, clips: (p) => p.assists },
];
