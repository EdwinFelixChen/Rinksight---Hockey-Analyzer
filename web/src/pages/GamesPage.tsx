import { useCallback, useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { api, message } from "../api";
import { NewGame } from "../components/NewGame";
import { day } from "../format";
import type { Game } from "../types";

export function GamesPage() {
  const [games, setGames] = useState<Game[]>();
  const [adding, setAdding] = useState(false);
  const [error, setError] = useState("");
  const navigate = useNavigate();

  const load = useCallback(() => api.games().then(setGames).catch((e) => setError(message(e))), []);
  useEffect(() => void load(), [load]);

  const preparing = games?.some((g) => g.video.status === "preparing");
  useEffect(() => {
    if (!preparing) return;
    const timer = window.setInterval(load, 1000);
    return () => window.clearInterval(timer);
  }, [preparing, load]);

  const openSample = async () => {
    try {
      navigate(`/games/${(await api.addSample()).id}/report`);
    } catch (e) {
      setError(message(e));
    }
  };
  const remove = async (game: Game) => {
    if (!window.confirm(`Delete the game against ${game.opponent}? This removes its video and all of its tags for good.`)) return;
    try {
      await api.deleteGame(game.id);
      await load();
    } catch (e) {
      setError(message(e));
    }
  };

  return (
    <main className="wrap">
      <div className="heading">
        <div>
          <h1>Games</h1>
          <p>Upload a game, tag it, then read the report.</p>
        </div>
        <button className="btn" onClick={() => setAdding(!adding)}>
          {adding ? "Close" : "Add a game"}
        </button>
      </div>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      {adding && (
        <NewGame
          onDone={() => {
            setAdding(false);
            load();
          }}
        />
      )}
      {games?.length === 0 && !adding && (
        <section className="panel stack">
          <h2>No games yet</h2>
          <p>Add your own game, or look around first with a short animated game that is already tagged.</p>
          <button className="btn" onClick={openSample}>
            Open the sample game
          </button>
        </section>
      )}
      {!!games?.length && (
        <div className="scroll">
          <table style={{ minWidth: 760 }}>
            <thead>
              <tr>
                <th>Date</th>
                <th>Opponent</th>
                <th>Score</th>
                <th>Status</th>
                <th>Open</th>
                <th aria-label="Delete" />
              </tr>
            </thead>
            <tbody>
              {games.map((game) => (
                <tr key={game.id}>
                  <td>
                    <b>{day(game.played_on)}</b>
                  </td>
                  <td>
                    {game.opponent}
                    {game.is_sample && <span className="quiet"> (sample)</span>}
                  </td>
                  <td>{game.tag_count ? `${game.score.us}–${game.score.them}` : "–"}</td>
                  <td>
                    <Status game={game} />
                  </td>
                  <td>
                    {game.video.status === "ready" && (
                      <span className="row">
                        <Link to={`/games/${game.id}/tag`}>Tag</Link>
                        <Link to={`/games/${game.id}/report`}>Report</Link>
                      </span>
                    )}
                    {(game.video.status === "none" || game.video.status === "failed") && <AddVideo game={game} onDone={load} />}
                  </td>
                  <td>
                    <button className="link" onClick={() => remove(game)} aria-label={`Delete the game against ${game.opponent}`}>
                      Delete
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {!!games?.length && !games.some((g) => g.is_sample) && (
        <button className="link" onClick={openSample}>
          Open the sample game
        </button>
      )}
    </main>
  );
}

function Status({ game }: { game: Game }) {
  const { status, progress, error } = game.video;
  if (status === "none") return <span className="pill warn">Needs a video</span>;
  if (status === "preparing") return <span className="pill">Preparing, {Math.floor(progress * 100)}%</span>;
  if (status === "failed")
    return (
      <>
        <span className="pill warn">Video problem</span>
        <span className="quiet block">{error}</span>
      </>
    );
  if (game.checked) return <span className="pill good">Checked</span>;
  return <span className="pill">{game.tag_count ? "Tagged, not checked" : "Ready to tag"}</span>;
}

/** For a game whose upload was interrupted or whose file couldn't be read. */
function AddVideo({ game, onDone }: { game: Game; onDone: () => void }) {
  const [state, setState] = useState("");
  const upload = async (file: File) => {
    try {
      await api.uploadVideo(game.id, file, (share) => setState(`Uploading, ${Math.floor(share * 100)}%`));
      onDone();
    } catch (e) {
      setState(message(e));
    }
  };
  return (
    <label className="link">
      {state || "Choose video"}
      <input type="file" className="hidden" accept="video/*,.mkv" onChange={(e) => e.target.files?.[0] && upload(e.target.files[0])} />
    </label>
  );
}
