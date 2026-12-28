import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { api } from "../api";
import { clock, plural, preciseClock } from "../format";
import type { Clip, Game } from "../types";

type Props = { game: Game; periods: number[]; clips: Clip[]; startAt?: number; autoPlay?: boolean };

/** Plays parts of the game video. A clip is only a start and end time, so there are no extra files. */
export function ClipPlayer({ game, periods, clips, startAt = 0, autoPlay = true }: Props) {
  const video = useRef<HTMLVideoElement>(null);
  const [index, setIndex] = useState(startAt);
  const [inARow, setInARow] = useState(true);
  const clip = clips[index];

  const show = (i: number, andPlay = true) => {
    setIndex(i);
    if (!video.current) return;
    video.current.currentTime = clips[i].start;
    if (andPlay) video.current.play().catch(() => {}); // the browser may want a click first
  };
  useEffect(() => show(startAt, autoPlay), []);

  /** Checked on every frame, because the video's own time events are up to a quarter second apart. */
  useEffect(() => {
    let frame = 0;
    const check = () => {
      const v = video.current;
      if (v && !v.paused && !v.seeking && (v.currentTime >= clip.end || v.ended)) {
        if (inARow && index + 1 < clips.length) show(index + 1);
        else v.pause();
      }
      frame = requestAnimationFrame(check);
    };
    frame = requestAnimationFrame(check);
    return () => cancelAnimationFrame(frame);
  });

  const duration = game.video.duration ?? 1;
  const at = (t: number) => `${(t / duration) * 100}%`;
  return (
    <div className="columns">
      <section className="wide stack">
        <video ref={video} className="screen" src={api.videoUrl(game.id)} controls playsInline preload="auto" />
        <div className="strip" aria-hidden>
          {periods.map((start, i) => (
            <span key={start} className="period" style={{ left: at(start) }}>
              {periods.length > 1 && `P${i + 1}`}
            </span>
          ))}
          {clips.map((c, i) => (
            <button
              key={`${c.tag_id}-${c.start}`}
              tabIndex={-1}
              className={i === index ? "on" : undefined}
              title={`${c.label}, ${preciseClock(c.t)}`}
              style={{ left: at(c.start), width: at(c.end - c.start) }}
              onClick={() => show(i)}
            />
          ))}
        </div>
        <div className="heading">
          <h2>{clip.label}</h2>
          <span className="row">
            <button className="btn small alt" onClick={() => show(index)}>
              Play this one
            </button>
            <Link to={`/games/${game.id}/tag?tag=${clip.tag_id}`}>Fix this tag</Link>
          </span>
        </div>
      </section>
      <section className="side">
        <h2>{plural(clips.length, "clip")}</h2>
        {clips.length > 1 && (
          <label className="check">
            <input type="checkbox" checked={inARow} onChange={(e) => setInARow(e.target.checked)} />
            Play them all in a row
          </label>
        )}
        <ol className="list">
          {clips.map((c, i) => (
            <li key={`${c.tag_id}-${c.start}`}>
              <button className={i === index ? "clip on" : "clip"} aria-pressed={i === index} onClick={() => show(i)}>
                <b>{c.label}</b>
                <span>
                  {preciseClock(c.t)}
                  {c.seconds !== undefined && ` · ${c.seconds < 10 ? c.seconds.toFixed(1) + " s" : clock(c.seconds)}`}
                  {c.estimated && " · estimate"}
                </span>
              </button>
            </li>
          ))}
        </ol>
      </section>
    </div>
  );
}
