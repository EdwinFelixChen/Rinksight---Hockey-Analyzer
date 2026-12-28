import { useEffect, useState, type FormEvent } from "react";
import { api, message } from "../api";
import { POSITIONS } from "../format";
import type { Player, Position, Team } from "../types";

export function TeamPage() {
  const [team, setTeam] = useState<Team>();
  const [error, setError] = useState("");

  /** Every change returns the whole team, so the page always shows what was saved. */
  const save = async (change: Promise<Team>) => {
    try {
      setTeam(await change);
      setError("");
      return true;
    } catch (problem) {
      setError(message(problem));
      return false;
    }
  };
  useEffect(() => void save(api.team()), []);

  if (!team) return <main className="wrap">{error && <p className="error">{error}</p>}</main>;
  return (
    <main className="wrap">
      <div>
        <h1>Team</h1>
        <p>Add everyone once. You choose who dressed for each game.</p>
      </div>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      <TeamName team={team} onSave={(name) => save(api.renameTeam(name))} />
      <div className="columns">
        <section className="wide">
          <h2>Roster</h2>
          <table>
            <thead>
              <tr>
                <th style={{ width: 90 }}>Number</th>
                <th>Name or nickname</th>
                <th style={{ width: 150 }}>Position</th>
                <th style={{ width: 170 }} aria-label="Actions" />
              </tr>
            </thead>
            <tbody>
              {team.players.map((p) => (
                <PlayerRow
                  key={p.id}
                  player={p}
                  onSave={(fields) => save(api.editPlayer(p.id, fields))}
                  onRemove={() => save(api.removePlayer(p.id))}
                />
              ))}
              <PlayerForm key="new" onSave={(fields) => save(api.addPlayer(fields))} />
            </tbody>
          </table>
        </section>
        <PasteRoster onImport={(text) => save(api.importPlayers(text))} />
      </div>
    </main>
  );
}

function TeamName({ team, onSave }: { team: Team; onSave: (name: string) => void }) {
  const [name, setName] = useState(team.name);
  const submit = (e: FormEvent) => {
    e.preventDefault();
    onSave(name);
  };
  return (
    <form className="row" onSubmit={submit}>
      <label className="field">
        Team name
        <input value={name} maxLength={80} onChange={(e) => setName(e.target.value)} />
      </label>
      {name.trim() !== team.name && <button className="btn">Save name</button>}
    </form>
  );
}

type Fields = Omit<Player, "id">;

function PlayerRow(props: { player: Player; onSave: (f: Fields) => Promise<boolean>; onRemove: () => void }) {
  const [editing, setEditing] = useState(false);
  const { player } = props;
  if (editing) {
    const save = async (fields: Fields) => {
      const saved = await props.onSave(fields);
      if (saved) setEditing(false);
      return saved;
    };
    return <PlayerForm player={player} onSave={save} onCancel={() => setEditing(false)} />;
  }
  return (
    <tr>
      <td>
        <b>{player.number}</b>
      </td>
      <td>{player.name}</td>
      <td>{POSITIONS[player.position]}</td>
      <td>
        <button className="link" onClick={() => setEditing(true)} aria-label={`Edit ${player.name}`}>
          Edit
        </button>{" "}
        <button className="link" onClick={props.onRemove} aria-label={`Remove ${player.name}`}>
          Remove
        </button>
      </td>
    </tr>
  );
}

function PlayerForm(props: { player?: Player; onSave: (f: Fields) => Promise<boolean>; onCancel?: () => void }) {
  const [number, setNumber] = useState(props.player ? String(props.player.number) : "");
  const [name, setName] = useState(props.player?.name ?? "");
  const [position, setPosition] = useState<Position>(props.player?.position ?? "F");
  const id = `player-${props.player?.id ?? "new"}`;

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if ((await props.onSave({ number: Number(number), name, position })) && !props.player) {
      setNumber("");
      setName("");
      document.querySelector<HTMLInputElement>(`[form="${id}"]`)?.focus();
    }
  };
  return (
    <tr>
      <td>
        <input form={id} aria-label="Number" required inputMode="numeric" pattern="[0-9]{1,2}" title="0 to 99" size={3} value={number} onChange={(e) => setNumber(e.target.value)} />
      </td>
      <td>
        <input form={id} aria-label="Name" required maxLength={80} value={name} onChange={(e) => setName(e.target.value)} />
      </td>
      <td>
        <select form={id} aria-label="Position" value={position} onChange={(e) => setPosition(e.target.value as Position)}>
          {Object.entries(POSITIONS).map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </select>
      </td>
      <td>
        <form id={id} onSubmit={submit}>
          <button className="btn small">{props.player ? "Save" : "Add"}</button>{" "}
          {props.onCancel && (
            <button type="button" className="link" onClick={props.onCancel}>
              Cancel
            </button>
          )}
        </form>
      </td>
    </tr>
  );
}

function PasteRoster({ onImport }: { onImport: (text: string) => Promise<boolean> }) {
  const [text, setText] = useState("");
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (await onImport(text)) setText("");
  };
  return (
    <form className="panel stack" onSubmit={submit}>
      <h2>Paste a whole roster</h2>
      <p>Copy the number, name and position columns from a spreadsheet, or type one player per line.</p>
      <textarea aria-label="Roster to add" rows={7} placeholder={"17, Bell, F\n5, Reid, D\n31, Okafor, G"} value={text} onChange={(e) => setText(e.target.value)} />
      <button className="btn" disabled={!text.trim()}>
        Add players
      </button>
    </form>
  );
}
