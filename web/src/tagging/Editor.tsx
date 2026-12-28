import { preciseClock } from "../format";
import { Rink } from "../components/Rink";
import type { ChangeData, Player, PuckData, Result, Side } from "../types";
import { OptionButton, PlayerButtons, PuckChoices, useSides } from "./Panels";

/** A tag that isn't saved yet, or a saved one being changed (then it has an id). */
export type Draft = { id?: number; t: number } & (
  | { kind: "play_start" | "play_stop"; data: Record<string, never> }
  | { kind: "change"; data: ChangeData }
  | { kind: "puck"; data: PuckData }
  | {
      kind: "shot";
      // player_id: undefined means not chosen yet, and null means "can't tell who"
      data: {
        team: "us" | "them";
        result: Result | null;
        player_id: number | null | undefined;
        opponent_number: number | null;
        x: number | null;
        y: number | null;
        assists: number[];
      };
    }
  | { kind: "period"; data: { attack: Side } }
);
type ShotDraft = Extract<Draft, { kind: "shot" }>;
export type ShotChange = Partial<ShotDraft["data"]>;

export const RESULTS: { value: Result; label: string; key: string }[] = [
  { value: "goal", label: "Goal", key: "G" },
  { value: "saved", label: "Saved", key: "V" },
  { value: "missed", label: "Missed", key: "M" },
  { value: "blocked", label: "Blocked", key: "B" },
];
const TITLES = { play_start: "Faceoff", play_stop: "Whistle", change: "Line change", puck: "Puck", shot: "Shot", period: "Period starts" };

type Props = {
  draft: Draft;
  players: Player[];
  onIce: Set<number>;
  attack: Side;
  typed: string;
  videoTime: number;
  onPlayer: (id: number) => void;
  onHolder: (holder: "opponent" | "loose" | "unknown") => void;
  onShot: (change: ShotChange) => void;
  onAssist: (id: number) => void;
  onChange: (draft: Draft) => void;
  onSeek: (t: number) => void;
  onSave: () => void;
  onCancel: () => void;
  onDelete: () => void;
};

export function Editor(props: Props) {
  const { draft } = props;
  const title = draft.kind === "shot" ? (draft.data.team === "us" ? "Our shot" : "Their shot") : TITLES[draft.kind];
  return (
    <div className="editor stack">
      <div className="heading">
        <h2>
          {draft.id ? "Edit: " : ""}
          {title}
        </h2>
        <span>at {preciseClock(draft.t)}</span>
      </div>
      {draft.kind === "change" && <ChangeFields {...props} data={draft.data} onData={(data) => props.onChange({ ...draft, data })} />}
      {draft.kind === "puck" && <PuckChoices {...props} holder={draft.data.holder} playerId={draft.data.player_id} />}
      {draft.kind === "shot" && <ShotFields {...props} data={draft.data} />}
      {draft.kind === "period" && (
        <>
          <h3>Which way do we attack?</h3>
          <div className="options">
            {(["left", "right"] as const).map((attack) => (
              <OptionButton key={attack} on={draft.data.attack === attack} onClick={() => props.onChange({ ...draft, data: { attack } })}>
                {attack === "left" ? "← Left" : "Right →"}
              </OptionButton>
            ))}
          </div>
        </>
      )}
      {draft.id && <TimeFields {...props} />}
      <div className="row">
        <button className="btn" onClick={props.onSave}>
          Save <kbd>Enter</kbd>
        </button>
        <button className="btn alt" onClick={props.onCancel}>
          Cancel <kbd>Esc</kbd>
        </button>
        {draft.id && (
          <button className="link danger" onClick={props.onDelete}>
            Delete tag
          </button>
        )}
      </div>
    </div>
  );
}

function ChangeFields(props: Props & { data: ChangeData; onData: (data: ChangeData) => void }) {
  const { data, onIce } = props;
  const { on, bench } = useSides(props.players, onIce);
  const after = onIce.size - data.off.length + data.on.length;
  return (
    <>
      <h3>On the ice. Who went off?</h3>
      <PlayerButtons players={on} chosen={(id) => data.off.includes(id)} onPlayer={props.onPlayer} empty="Nobody was on the ice." />
      <h3>Bench. Who came on?</h3>
      <PlayerButtons players={bench} chosen={(id) => data.on.includes(id)} onPlayer={props.onPlayer} />
      <label className="check">
        <input type="checkbox" checked={!data.seen} onChange={(e) => props.onData({ ...data, seen: !e.target.checked })} />
        <span>
          It happened off camera, so the time is a guess <kbd>N</kbd>
        </span>
      </label>
      {after > 6 ? <p className="error">That puts {after} of our players on the ice. The most allowed is six.</p> : <p className="quiet">{after} on the ice after this change.</p>}
    </>
  );
}

function ShotFields(props: Props & { data: ShotDraft["data"] }) {
  const { data } = props;
  const { on, bench } = useSides(props.players, props.onIce);
  const chosen = bench.filter((p) => p.id === data.player_id);
  return (
    <>
      <h3>Who shot?</h3>
      {data.team === "us" ? (
        <>
          <PlayerButtons players={[...on, ...chosen]} chosen={(id) => id === data.player_id} onPlayer={(id) => props.onShot({ player_id: id, assists: data.assists.filter((a) => a !== id) })} empty="Nobody is on the ice here. Type a number." />
          <div className="options">
            <OptionButton hint="U" on={data.player_id === null} onClick={() => props.onShot({ player_id: null })}>
              Can’t tell who
            </OptionButton>
          </div>
        </>
      ) : (
        <p>{data.opponent_number === null ? "Type their number if you can see it. You can also leave it out." : `Opponent #${data.opponent_number}`}</p>
      )}
      <h3>How did it end?</h3>
      <div className="options">
        {RESULTS.map((r) => (
          <OptionButton key={r.value} hint={r.key} on={data.result === r.value} onClick={() => props.onShot({ result: r.value })}>
            {r.label}
          </OptionButton>
        ))}
      </div>
      <h3>Where was the shot taken?</h3>
      <Rink label="Click where the shot was taken" onPick={(x, y) => props.onShot({ x, y })}>
        {data.x !== null && data.y !== null && <circle cx={data.x} cy={data.y} r={1} className="spot" />}
      </Rink>
      <div className="ends">
        <span>{props.attack === "left" ? "← We attack this way" : ""}</span>
        <span>{props.attack === "right" ? "We attack this way →" : ""}</span>
      </div>
      {data.team === "us" && data.result === "goal" && (
        <>
          <h3>Assists, up to two</h3>
          <PlayerButtons
            players={props.players.filter((p) => p.id !== data.player_id && (props.onIce.has(p.id) || data.assists.includes(p.id)))}
            chosen={(id) => data.assists.includes(id)}
            onPlayer={props.onAssist}
            empty="Nobody else is on the ice here. Type a number."
          />
        </>
      )}
    </>
  );
}

function TimeFields({ draft, videoTime, onChange, onSeek }: Props) {
  const move = (t: number) => {
    onChange({ ...draft, t: Math.max(0, t) });
    onSeek(t);
  };
  return (
    <div className="chips">
      <button className="chip" onClick={() => move(draft.t - 0.1)}>
        0.1 s earlier
      </button>
      <button className="chip" onClick={() => move(draft.t + 0.1)}>
        0.1 s later
      </button>
      {Math.abs(videoTime - draft.t) > 0.05 && (
        <button className="chip" onClick={() => move(videoTime)}>
          Move to {preciseClock(videoTime)}
        </button>
      )}
    </div>
  );
}
