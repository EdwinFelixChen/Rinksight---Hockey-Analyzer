import { useEffect, useState } from "react";
import { Link, NavLink } from "react-router-dom";
import { api, message } from "../api";
import { clock, day, POSITIONS } from "../format";
import type { Game, PlayerGame, Report } from "../types";
import { ClipPlayer } from "./ClipPlayer";
import { ShotMap } from "./ShotMap";
import { PLAYER_STATS } from "./stats";

/** One player in one game: their numbers, the video behind the chosen number, their shots, and their other games. */
export function PlayerScreen({ game, playerId }: { game: Game; playerId?: number }) {
  const [report, setReport] = useState<Report>();
  const [error, setError] = useState("");
  useEffect(() => void api.report(game.id).then(setReport).catch((e) => setError(message(e))), [game.id]);

  const id = playerId ?? game.players[0].id;
  if (error) return <p className="error">{error}</p>;
  if (!report) return null;
  return (
    <>
      <nav className="chips" aria-label="Choose a player">
        {game.players.map((p) => (
          <NavLink key={p.id} to={`/games/${game.id}/players/${p.id}`} className={p.id === id ? "chip on" : "chip"} aria-label={`${p.number} ${p.name}`} title={p.name}>
            {p.number}
          </NavLink>
        ))}
      </nav>
      <PlayerInGame key={id} game={game} report={report} id={id} />
    </>
  );
}

function PlayerInGame({ game, report, id }: { game: Game; report: Report; id: number }) {
  // The video starts on their shifts. Choosing a number or a shot changes what it plays.
  const [chosen, setChosen] = useState({ label: "Shifts", startAt: 0, play: false });
  const player = report.players.find((p) => p.id === id);
  if (!player) return <p className="error">That player didn’t dress for this game.</p>;

  const clips = chosen.label === "All shots" ? player.shots.clips : PLAYER_STATS.find((s) => s.label === chosen.label)!.clips(player);
  return (
    <>
      <div className="heading">
        <div className="player-name">
          <span>{player.number}</span>
          <div>
            <h1>{player.name}</h1>
            <p>{POSITIONS[player.position]}</p>
          </div>
        </div>
        {!game.checked && <span className="pill warn">Not checked yet</span>}
      </div>
      <div className="stat-row">
        {PLAYER_STATS.map((stat) => {
          const text = stat.show?.(player) ?? String(stat.value(player));
          const on = stat.label === chosen.label;
          return stat.clips(player).length ? (
            <button key={stat.label} className={on ? "stat on" : "stat"} aria-pressed={on} onClick={() => setChosen({ label: stat.label, startAt: 0, play: true })}>
              <b>{text}</b>
              <span>{stat.label}</span>
            </button>
          ) : (
            <div key={stat.label} className="stat">
              <b>{text}</b>
              <span>{stat.label}</span>
            </div>
          );
        })}
      </div>
      {clips.length ? (
        <section>
          <h2>{chosen.label}</h2>
          <ClipPlayer key={`${chosen.label}-${chosen.startAt}`} game={game} periods={report.periods} clips={clips} startAt={chosen.startAt} autoPlay={chosen.play} />
        </section>
      ) : (
        <p>
          No shifts are tagged for this player yet. <Link to={`/games/${game.id}/tag`}>Tag line changes</Link>
        </p>
      )}
      <div className="columns">
        <section className="half">
          <h2>Shot map</h2>
          {player.shots.clips.length ? (
            <ShotMap
              us={player.shots.clips}
              names={{ us: game.team_name }}
              onWatch={(_, i) => {
                setChosen({ label: "All shots", startAt: i, play: true });
                window.scrollTo({ top: 0, behavior: "smooth" });
              }}
            />
          ) : (
            <p>No shots in this game.</p>
          )}
        </section>
        <OtherGames gameId={game.id} playerId={id} />
      </div>
    </>
  );
}

function OtherGames({ gameId, playerId }: { gameId: number; playerId: number }) {
  const [games, setGames] = useState<PlayerGame[]>([]);
  const [error, setError] = useState("");
  useEffect(() => void api.playerGames(gameId, playerId).then(setGames).catch((e) => setError(message(e))), [gameId, playerId]);
  return (
    <section className="half">
      <h2>Game by game</h2>
      {error && <p className="error">{error}</p>}
      <div className="scroll">
        <table style={{ minWidth: 520 }}>
          <thead>
            <tr>
              <th>Game</th>
              <th>Ice time</th>
              <th>Shifts</th>
              <th>Puck time</th>
              <th>Shots on goal</th>
              <th>Goals</th>
              <th>Assists</th>
            </tr>
          </thead>
          <tbody>
            {games.map((g) => (
              <tr key={g.id}>
                <th scope="row">
                  {g.id === gameId ? g.opponent : <Link to={`/games/${g.id}/players/${playerId}`}>{g.opponent}</Link>}
                  <span className="quiet block">
                    {day(g.played_on)}
                    {!g.checked && ", not checked"}
                  </span>
                </th>
                <td>
                  {g.ice_time_estimated && "about "}
                  {clock(g.ice_time)}
                </td>
                <td>{g.shifts}</td>
                <td>{clock(g.puck_time)}</td>
                <td>{g.on_goal}</td>
                <td>{g.goals}</td>
                <td>{g.assists}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
