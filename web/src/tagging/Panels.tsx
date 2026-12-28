import { useMemo, type ReactNode } from "react";
import type { Player } from "../types";
import type { Moment } from "./state";

/** Buttons for players, in jersey order. */
export function PlayerButtons(props: { players: Player[]; chosen?: (id: number) => boolean; onPlayer: (id: number) => void; empty?: string }) {
  if (!props.players.length) return <p className="quiet">{props.empty ?? "Nobody"}</p>;
  return (
    <div className="options">
      {props.players.map((p) => (
        <button key={p.id} className={props.chosen?.(p.id) ? "option on" : "option"} aria-pressed={props.chosen?.(p.id)} onClick={() => props.onPlayer(p.id)}>
          <b>{p.number}</b> {p.name}
        </button>
      ))}
    </div>
  );
}

export function OptionButton({ on, hint, children, onClick }: { on?: boolean; hint?: string; children: ReactNode; onClick: () => void }) {
  return (
    <button className={on ? "option on" : "option"} aria-pressed={on} onClick={onClick}>
      {children} {hint && <kbd>{hint}</kbd>}
    </button>
  );
}

export function useSides(players: Player[], onIce: Set<number>) {
  const key = [...onIce].sort().join();
  return useMemo(() => ({ on: players.filter((p) => onIce.has(p.id)), bench: players.filter((p) => !onIce.has(p.id)) }), [players, key]);
}

export function ChangePanel(props: { players: Player[]; now: Moment; onPlayer: (id: number) => void; onStart: () => void; onStop: () => void; onPeriod: () => void; onSwitchSides: () => void }) {
  const { on, bench } = useSides(props.players, props.now.onIce);
  return (
    <>
      <div className="row">
        <span className={props.now.live ? "pill good" : "pill"}>{props.now.live ? "Play is live" : "Play is stopped"}</span>
        {props.now.live ? (
          <button className="btn" onClick={props.onStop}>
            Whistle <kbd>W</kbd>
          </button>
        ) : (
          <button className="btn" onClick={props.onStart}>
            Faceoff <kbd>F</kbd>
          </button>
        )}
      </div>
      <div className="row">
        <span>
          Period {props.now.period}, we attack <b>{props.now.attack === "left" ? "← left" : "right →"}</b>
        </span>
        <span className="chips">
          <button className="chip" onClick={props.onSwitchSides}>
            Switch direction
          </button>
          <button className="chip" onClick={props.onPeriod}>
            Start period {props.now.periodTag ? props.now.period + 1 : 1} <kbd>P</kbd>
          </button>
        </span>
      </div>
      <p>When players change, type or click everyone who comes on or goes off.</p>
      <h3>On the ice ({on.length})</h3>
      <PlayerButtons players={on} onPlayer={props.onPlayer} empty="Nobody yet. Choose who starts the game." />
      <h3>Bench</h3>
      <PlayerButtons players={bench} onPlayer={props.onPlayer} />
    </>
  );
}

type OtherHolder = "opponent" | "loose" | "unknown";

export function PuckPanel(props: { players: Player[]; now: Moment; onPlayer: (id: number) => void; onHolder: (holder: OtherHolder) => void }) {
  return (
    <>
      <p>Each time the puck changes hands, type the player’s number or click them. That also ends the last player’s time.</p>
      <PuckChoices {...props} holder={props.now.puck?.holder} playerId={props.now.puck?.player_id} onIce={props.now.onIce} />
    </>
  );
}

export function PuckChoices(props: {
  players: Player[];
  onIce: Set<number>;
  holder?: string;
  playerId?: number | null;
  onPlayer: (id: number) => void;
  onHolder: (holder: OtherHolder) => void;
}) {
  const { on } = useSides(props.players, props.onIce);
  const chosen = props.players.find((p) => p.id === props.playerId);
  const shown = chosen && !on.includes(chosen) ? [...on, chosen] : on;
  return (
    <>
      <h3>Who has the puck?</h3>
      <PlayerButtons players={shown} chosen={(id) => id === props.playerId} onPlayer={props.onPlayer} empty="Nobody is on the ice here. Tag line changes first, or type a number." />
      <div className="options">
        <OptionButton hint="O" on={props.holder === "opponent"} onClick={() => props.onHolder("opponent")}>
          Opponent
        </OptionButton>
        <OptionButton hint="L" on={props.holder === "loose"} onClick={() => props.onHolder("loose")}>
          Loose puck
        </OptionButton>
        <OptionButton hint="U" on={props.holder === "unknown"} onClick={() => props.onHolder("unknown")}>
          Can’t tell who
        </OptionButton>
      </div>
    </>
  );
}

export function ShotPanel({ onStart }: { onStart: (team: "us" | "them") => void }) {
  return (
    <>
      <p>Press a button the moment the shot is taken. The video pauses while you say who shot and how it ended.</p>
      <div className="row">
        <button className="btn" onClick={() => onStart("us")}>
          Our shot <kbd>S</kbd>
        </button>
        <button className="btn alt" onClick={() => onStart("them")}>
          Their shot <kbd>A</kbd>
        </button>
      </div>
      <p className="quiet">
        For example, <kbd>S</kbd> <kbd>1</kbd> <kbd>7</kbd> <kbd>V</kbd> is a shot by #17 that was saved. Then click where it was taken, and it saves.
      </p>
    </>
  );
}
