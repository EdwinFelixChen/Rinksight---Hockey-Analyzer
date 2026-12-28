import { useMemo, type PointerEvent } from "react";
import type { Tag } from "../types";
import { livePlay } from "./state";

/** The whole video as a bar: live play is shaded, tags are marks, and clicking or dragging moves the video. */
export function Timeline({ tags, duration, time, onSeek }: { tags: Tag[]; duration: number; time: number; onSeek: (t: number) => void }) {
  const at = (t: number) => `${(t / duration) * 100}%`;
  const move = (e: PointerEvent<HTMLDivElement>) => {
    const box = e.currentTarget.getBoundingClientRect();
    onSeek(((e.clientX - box.left) / box.width) * duration);
  };
  const marks = useMemo(
    () => (
      <>
        {livePlay(tags, duration).map(([a, b]) => (
          <span key={a} className="live" style={{ left: at(a), width: at(b - a) }} />
        ))}
        {tags.map((tag) => (tag.kind === "play_start" || tag.kind === "play_stop" ? null : <span key={tag.id} className={`mark ${markClass(tag)}`} style={{ left: at(tag.t) }} />))}
      </>
    ),
    [tags, duration],
  );
  return (
    <div>
      <div
        className="timeline"
        aria-hidden
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId);
          move(e);
        }}
        onPointerMove={(e) => e.buttons && move(e)}
      >
        {marks}
        <span className="playhead" style={{ left: at(time) }} />
      </div>
      <p className="quiet legend">
        <span className="key live" /> live play <span className="key change" /> line change <span className="key puck" /> our puck <span className="key shot" /> shot{" "}
        <span className="key goal" /> goal
      </p>
    </div>
  );
}

function markClass(tag: Tag): string {
  if (tag.kind === "shot") return tag.data.result === "goal" ? "goal" : "shot";
  if (tag.kind === "puck") return tag.data.holder === "player" ? "puck" : "none";
  return tag.kind; // "change" or "period"
}
