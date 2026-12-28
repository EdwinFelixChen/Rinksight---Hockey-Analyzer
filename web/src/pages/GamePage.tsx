import { useCallback, useEffect, useState } from "react";
import { Navigate, NavLink, useParams } from "react-router-dom";
import { api, message } from "../api";
import { PlayerScreen } from "../components/PlayerScreen";
import { ReportScreen } from "../components/ReportScreen";
import { day } from "../format";
import { TagScreen } from "../tagging/TagScreen";
import type { Game } from "../types";

/** One game, with a tab for each part of it. Later features get their own tab here. */
export function GamePage(props: { tab?: string }) {
  const { id, playerId, ...params } = useParams();
  const tab = props.tab ?? params.tab;
  const [game, setGame] = useState<Game>();
  const [error, setError] = useState("");

  const load = useCallback(() => api.game(Number(id)).then(setGame).catch((e) => setError(message(e))), [id]);
  useEffect(() => void load(), [load, tab]);

  const setChecked = async (checked: boolean) => {
    try {
      setGame(await api.editGame(Number(id), { checked }));
    } catch (e) {
      setError(message(e));
    }
  };

  if (error)
    return (
      <main className="wrap">
        <p className="error">{error}</p>
      </main>
    );
  if (!game) return <main className="wrap" />;
  if (game.video.status !== "ready") return <Navigate to="/" replace />;
  return (
    <main className="wrap">
      <nav className="tabs" aria-label="This game">
        <span>
          {day(game.played_on)} vs {game.opponent}
        </span>
        <NavLink to={`/games/${id}/tag`}>Tag</NavLink>
        <NavLink to={`/games/${id}/report`}>Report</NavLink>
        <NavLink to={`/games/${id}/players`}>Players</NavLink>
      </nav>
      {tab === "tag" && <TagScreen game={game} />}
      {tab === "report" && <ReportScreen game={game} onChecked={setChecked} />}
      {tab === "players" && <PlayerScreen game={game} playerId={playerId ? Number(playerId) : undefined} />}
    </main>
  );
}
