import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { api, message } from "../api";
import { clock, plural, POSITIONS } from "../format";
import type { Clip, Game, Report, Shots } from "../types";
import { ClipPlayer } from "./ClipPlayer";
import { ShotMap } from "./ShotMap";
import { chances, onGoal, PLAYER_STATS, withResult } from "./stats";

type Watching = { title: string; clips: Clip[]; startAt?: number };

export function ReportScreen({ game, onChecked }: { game: Game; onChecked: (checked: boolean) => void }) {
  const [report, setReport] = useState<Report>();
  const [error, setError] = useState("");
  const [watching, setWatching] = useState<Watching>();
  const [sort, setSort] = useState({ column: 0, down: true });

  useEffect(
    () =>
      void api
        .report(game.id)
        .then(setReport)
        .catch((e) => setError(message(e))),
    [game.id],
  );

  if (error) return <p className="error">{error}</p>;
  if (!report) return null;
  if (watching)
    return (
      <>
        <div>
          <button className="link" onClick={() => setWatching(undefined)}>
            Back to the report
          </button>
          <h1>{watching.title}</h1>
        </div>
        <ClipPlayer game={game} periods={report.periods} clips={watching.clips} startAt={watching.startAt} />
      </>
    );

  const rows = [...report.players].sort((a, b) => {
    const { value } = PLAYER_STATS[sort.column];
    return (value(b) - value(a)) * (sort.down ? 1 : -1) || a.number - b.number;
  });
  const { us, them, issues } = report;
  const watch = (title: string, clips: Clip[]) => setWatching({ title, clips });

  return (
    <>
      <div className="heading">
        <div>
          <h1>
            {game.team_name} {us.goals}, {game.opponent} {them.goals}
          </h1>
          <p>Click any underlined number to watch it.</p>
        </div>
        <CheckedBox game={game} issues={issues.length} onChecked={onChecked} />
      </div>

      {game.tag_count === 0 ? (
        <section className="panel stack">
          <h2>Nothing is tagged yet</h2>
          <p>The report fills in as you tag line changes, the puck and shots.</p>
          <Link className="btn" to={`/games/${game.id}/tag`}>
            Start tagging
          </Link>
        </section>
      ) : (
        <>
          <div className="columns">
            <section className="wide">
              <h2>Shot map</h2>
              <ShotMap
                us={us.clips}
                them={them.clips}
                names={{ us: game.team_name, them: game.opponent }}
                onWatch={(team, i) => setWatching({ title: `${team === "us" ? game.team_name : game.opponent} shots`, clips: report[team].clips, startAt: i })}
              />
            </section>
            <section className="side">
              <h2>Shots</h2>
              <table className="versus">
                <thead>
                  <tr>
                    <th>{game.team_name}</th>
                    <th aria-label="Stat" />
                    <th>{game.opponent}</th>
                  </tr>
                </thead>
                <tbody>
                  {[
                    ["Goals", (s: Shots) => withResult(s, "goal")] as const,
                    ["Shots on goal", onGoal] as const,
                    ["Scoring chances", chances] as const,
                    ["Missed shots", (s: Shots) => withResult(s, "missed")] as const,
                    ["Blocked shots", (s: Shots) => withResult(s, "blocked")] as const,
                  ].map(([label, pick]) => (
                    <tr key={label}>
                      <td>
                        <Number text={String(pick(us).length)} label={`${game.team_name} ${label}`} clips={pick(us)} onWatch={watch} />
                      </td>
                      <th scope="row">{label}</th>
                      <td>
                        <Number text={String(pick(them).length)} label={`${game.opponent} ${label}`} clips={pick(them)} onWatch={watch} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {report.periods.length > 1 && <ShotsByPeriod report={report} names={[game.team_name, game.opponent]} />}
            </section>
          </div>
          <section>
            <h2>Players</h2>
            <div className="scroll">
              <table style={{ minWidth: 1080 }}>
                <thead>
                  <tr>
                    <th>Player</th>
                    <th>Position</th>
                    {PLAYER_STATS.map((c, i) => (
                      <th key={c.label} aria-sort={sort.column === i ? (sort.down ? "descending" : "ascending") : undefined}>
                        <button className="sort" onClick={() => setSort({ column: i, down: sort.column === i ? !sort.down : true })}>
                          {c.label} <span aria-hidden>{sort.column === i && (sort.down ? "↓" : "↑")}</span>
                        </button>
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {rows.map((p) => (
                    <tr key={p.id}>
                      <th scope="row">
                        <Link to={`/games/${game.id}/players/${p.id}`}>
                          {p.number} {p.name}
                        </Link>
                      </th>
                      <td>{POSITIONS[p.position]}</td>
                      {PLAYER_STATS.map((c) => (
                        <td key={c.label}>
                          <Number text={c.show?.(p) ?? String(c.value(p))} label={`#${p.number} ${p.name}: ${c.label}`} clips={c.clips(p)} onWatch={watch} />
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="quiet">
              A scoring chance is a goal, or a shot from the slot that was saved or missed. Ice time and puck time only count live play, from faceoff to
              whistle. This video has {clock(report.live_time)} of it.
              {report.players.some((p) => p.ice_time_estimated) && " “About” means a line change happened off camera, so the time is an estimate."}
            </p>
          </section>
        </>
      )}
    </>
  );
}

function ShotsByPeriod({ report, names }: { report: Report; names: [string, string] }) {
  const count = (shots: Shots, period: number) => onGoal(shots).filter((c) => c.period === period).length;
  return (
    <table className="periods">
      <thead>
        <tr>
          <th>Shots on goal</th>
          {report.periods.map((_, i) => (
            <th key={i}>P{i + 1}</th>
          ))}
        </tr>
      </thead>
      <tbody>
        {[report.us, report.them].map((shots, team) => (
          <tr key={team}>
            <th scope="row">{names[team]}</th>
            {report.periods.map((_, i) => (
              <td key={i}>{count(shots, i + 1)}</td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function Number(props: { text: string; label: string; clips: Clip[]; onWatch: (title: string, clips: Clip[]) => void }) {
  if (!props.clips.length) return <span>{props.text}</span>;
  return (
    <button
      className="number"
      title={`Watch ${plural(props.clips.length, "clip")}`}
      aria-label={`${props.text}, ${props.label}`}
      onClick={() => props.onWatch(props.label, props.clips)}
    >
      {props.text}
    </button>
  );
}

function CheckedBox({ game, issues, onChecked }: { game: Game; issues: number; onChecked: (checked: boolean) => void }) {
  if (game.checked) return <span className="pill good">Checked</span>;
  if (!game.tag_count) return null;
  return (
    <div className="row">
      <span className="pill warn">Not checked yet</span>
      {issues ? (
        <Link to={`/games/${game.id}/tag`}>{plural(issues, "thing")} to fix</Link>
      ) : (
        <button className="btn small" onClick={() => onChecked(true)}>
          Mark as checked
        </button>
      )}
    </div>
  );
}
