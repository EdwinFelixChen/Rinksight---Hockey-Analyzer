import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { api } from "../api";
import { clock, plural, preciseClock } from "../format";
import type { Clip } from "../types";

/** Plays parts of the game video. A clip is only a start and end time, so there are no extra files. */
export function ClipViewer({ gameId, title, clips, onBack }: { gameId: number; title: string; clips: Clip[]; onBack: () => void }) {
  const video = useRef<HTMLVideoElement>(null);
  const [index, setIndex] = useState(0);
  const [inARow, setInARow] = useState(true);
  const clip = clips[index];

  const play = (i: number) => {
    setIndex(i);
    if (!video.current) return;
    video.current.currentTime = clips[i].start;
    video.current.play().catch(() => {}); // the browser may want a click first
  };
  useEffect(() => play(0), [clips]);

  /** Checked on every frame, because the video's own time events are up to a quarter second apart. */
  useEffect(() => {
    let frame = 0;
    const check = () => {
      const v = video.current;
      if (v && !v.paused && !v.seeking && (v.currentTime >= clip.end || v.ended)) {
        if (inARow && index + 1 < clips.length) play(index + 1);
        else v.pause();
      }
      frame = requestAnimationFrame(check);
    };
    frame = requestAnimationFrame(check);
    return () => cancelAnimationFrame(frame);
  });

  return (
    <>
      <div>
        <button className="link" onClick={onBack}>
          Back to the report
        </button>
        <h1>{title}</h1>
      </div>
      <div className="columns">
        <section className="wide stack">
          <video ref={video} className="screen" src={api.videoUrl(gameId)} controls playsInline preload="auto" />
          <div className="heading">
            <h2>{clip.label}</h2>
            <span className="row">
              <button className="btn small alt" onClick={() => play(index)}>
                Play again
              </button>
              <Link to={`/games/${gameId}/tag?tag=${clip.tag_id}`}>Fix this tag</Link>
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
                <button className={i === index ? "clip on" : "clip"} aria-pressed={i === index} onClick={() => play(i)}>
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
    </>
  );
}
