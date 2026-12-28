export type Position = "F" | "D" | "G";
export type Player = { id: number; number: number; name: string; position: Position };
export type Team = { id: number; name: string; players: Player[] };

export type Video = {
  status: "none" | "preparing" | "ready" | "failed";
  progress: number;
  error: string | null;
  duration: number | null;
  fps: number | null;
};

export type Game = {
  id: number;
  team_name: string;
  opponent: string;
  played_on: string;
  is_sample: boolean;
  checked: boolean;
  video: Video;
  players: Player[];
  tag_count: number;
  score: { us: number; them: number };
};

export type Result = "goal" | "saved" | "missed" | "blocked";
export type Holder = "player" | "unknown" | "opponent" | "loose";
export type ChangeData = { on: number[]; off: number[]; seen: boolean };
export type PuckData = { holder: Holder; player_id: number | null };
export type ShotData = {
  team: "us" | "them";
  result: Result;
  player_id: number | null;
  opponent_number: number | null;
  /** Metres from centre ice, as seen in the video. */
  x: number | null;
  y: number | null;
  assists: number[];
};
export type Side = "left" | "right";

export type TagBody =
  | { kind: "play_start" | "play_stop"; t: number; data: Record<string, never> }
  | { kind: "period"; t: number; data: { attack: Side } }
  | { kind: "change"; t: number; data: ChangeData }
  | { kind: "puck"; t: number; data: PuckData }
  | { kind: "shot"; t: number; data: ShotData };
export type Tag = TagBody & { id: number };

export type Issue = { t: number; tag_id: number; text: string };
export type TagSaved = { tag_id: number; tag: Tag | null; issues: Issue[] };

export type Clip = {
  start: number;
  end: number;
  t: number;
  tag_id: number;
  label: string;
  seconds?: number;
  estimated?: boolean;
};
/** Here x and y are turned so that we always attack to the right. */
export type ShotClip = Clip & { result: Result; chance: boolean; period: number; x: number | null; y: number | null };
export type Shots = { goals: number; on_goal: number; missed: number; blocked: number; chances: number; clips: ShotClip[] };
export type PlayerRow = Player & {
  ice_time: number;
  ice_time_estimated: boolean;
  average_shift: number;
  puck_time: number;
  shifts: Clip[];
  puck: Clip[];
  shots: Shots;
  assists: ShotClip[];
};
export type Report = { live_time: number; periods: number[]; us: Shots; them: Shots; players: PlayerRow[]; issues: Issue[] };

export type PlayerGame = {
  id: number;
  opponent: string;
  played_on: string;
  checked: boolean;
  ice_time: number;
  ice_time_estimated: boolean;
  shifts: number;
  puck_time: number;
  on_goal: number;
  goals: number;
  assists: number;
};
