import { useEffect, useState, type DragEvent, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { api, message } from "../api";
import type { Team } from "../types";

const today = () => new Date().toLocaleDateString("en-CA"); // YYYY-MM-DD

export function NewGame({ onDone }: { onDone: () => void }) {
  const [team, setTeam] = useState<Team>();
  const [file, setFile] = useState<File>();
  const [over, setOver] = useState(false);
  const [opponent, setOpponent] = useState("");
  const [date, setDate] = useState(today);
  const [sitting, setSitting] = useState<Set<number>>(new Set());
  const [progress, setProgress] = useState<number>();
  const [error, setError] = useState("");
  /** Set once the game is saved, so trying a failed upload again doesn't add the game twice. */
  const [savedId, setSavedId] = useState<number>();

  useEffect(() => void api.team().then(setTeam).catch((e) => setError(message(e))), []);

  const drop = (e: DragEvent) => {
    e.preventDefault();
    setOver(false);
    if (e.dataTransfer.files[0]) setFile(e.dataTransfer.files[0]);
  };
  const toggle = (id: number) => {
    const next = new Set(sitting);
    if (!next.delete(id)) next.add(id);
    setSitting(next);
  };
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!file || !team) return setError("Choose the game video first.");
    setError("");
    setProgress(0);
    const fields = { opponent, played_on: date, player_ids: team.players.filter((p) => !sitting.has(p.id)).map((p) => p.id) };
    try {
      const game = savedId ? await api.editGame(savedId, fields) : await api.addGame(fields);
      setSavedId(game.id);
      await api.uploadVideo(game.id, file, setProgress);
      onDone();
    } catch (problem) {
      setError(message(problem));
      setProgress(undefined);
    }
  };

  if (team && !team.players.length)
    return (
      <section className="panel stack">
        <h2>Add your roster first</h2>
        <p>Tags use jersey numbers, so the app needs to know who wears what.</p>
        <Link className="btn" to="/team">
          Go to Team
        </Link>
      </section>
    );
  const busy = progress !== undefined;
  return (
    <form className="panel stack" onSubmit={submit}>
      <div className="columns">
        <div className="stack half">
          <h2>1. Video</h2>
          <label className={over ? "drop over" : "drop"} onDragOver={(e) => (e.preventDefault(), setOver(true))} onDragLeave={() => setOver(false)} onDrop={drop}>
            <b>{file ? file.name : "Drop the game video here, or click to choose it"}</b>
            <span>{file ? `${(file.size / 1e6).toFixed(0)} MB. Click to choose a different one.` : "MP4 or MOV"}</span>
            <input type="file" className="hidden" accept="video/*,.mkv" onChange={(e) => e.target.files?.[0] && setFile(e.target.files[0])} />
          </label>
          <h2>2. Game</h2>
          <label className="field">
            Opponent
            <input required maxLength={80} placeholder="Team name" value={opponent} onChange={(e) => setOpponent(e.target.value)} />
          </label>
          <label className="field">
            Date
            <input required type="date" value={date} onChange={(e) => setDate(e.target.value)} />
          </label>
        </div>
        <div className="stack half">
          <h2>3. Who dressed</h2>
          <p>Untick anyone who didn’t play.</p>
          <div className="dressed">
            {team?.players.map((p) => (
              <label key={p.id}>
                <input type="checkbox" checked={!sitting.has(p.id)} onChange={() => toggle(p.id)} />
                <b>{p.number}</b> {p.name}
              </label>
            ))}
          </div>
        </div>
      </div>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      <button className="btn" disabled={busy || sitting.size === team?.players.length}>
        {busy ? `Uploading, ${Math.floor(progress * 100)}%` : "Upload game"}
      </button>
    </form>
  );
}
