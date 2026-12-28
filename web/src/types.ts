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
};

export type TagBody =
  | { kind: "play_start" | "play_stop"; t: number; data: Record<string, never> }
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
  result?: Result;
};
export type Shots = { goals: number; on_goal: number; missed: number; blocked: number; clips: Clip[] };
export type PlayerRow = Player & {
  ice_time: number;
  ice_time_estimated: boolean;
  average_shift: number;
  puck_time: number;
  shifts: Clip[];
  puck: Clip[];
  shots: Shots;
};
export type Report = { live_time: number; us: Shots; them: Shots; players: PlayerRow[]; issues: Issue[] };
