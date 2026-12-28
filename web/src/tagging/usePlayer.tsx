import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { preciseClock } from "../format";

const SPEEDS = [0.25, 0.5, 1, 2];

/** The game video and everything that moves it. `time` is for drawing; `now()` is exact, for tags. */
export function usePlayer(fps: number, duration: number) {
  const ref = useRef<HTMLVideoElement>(null);
  const [time, setTime] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState(1);
  /** Where a seek is heading. Holding a key down builds on this instead of the last frame shown. */
  const heading = useRef<number | null>(null);

  useEffect(() => {
    if (!playing) return;
    const timer = window.setInterval(() => setTime(ref.current?.currentTime ?? 0), 100);
    return () => window.clearInterval(timer);
  }, [playing]);

  const now = useCallback(() => heading.current ?? ref.current?.currentTime ?? 0, []);
  const seek = useCallback(
    (to: number) => {
      const t = Math.max(0, Math.min(duration - 0.05, to));
      heading.current = t;
      setTime(t);
      if (ref.current) ref.current.currentTime = t;
    },
    [duration],
  );
  const play = useCallback(() => void ref.current?.play().catch(() => {}), []);
  /** Returns whether it was playing, so the caller can start it again later. */
  const pause = useCallback(() => {
    const wasPlaying = !!ref.current && !ref.current.paused;
    ref.current?.pause();
    return wasPlaying;
  }, []);
  const toggle = useCallback(() => (ref.current?.paused ? play() : void pause()), [play, pause]);
  const stepFrame = useCallback(
    (frames: number) => {
      pause();
      seek((Math.floor(now() * fps + 0.01) + frames + 0.5) / fps); // the middle of a frame, so rounding can't show its neighbour
    },
    [fps, now, pause, seek],
  );
  const chooseSpeed = useCallback((value: number) => {
    setSpeed(value);
    if (ref.current) ref.current.playbackRate = value;
  }, []);
  const changeSpeed = useCallback(
    (by: number) => chooseSpeed(SPEEDS[Math.max(0, Math.min(SPEEDS.length - 1, SPEEDS.indexOf(speed) + by))]),
    [speed, chooseSpeed],
  );

  const props = useMemo(
    () => ({
      ref,
      preload: "auto",
      playsInline: true,
      onPlay: () => setPlaying(true),
      onPause: () => {
        setPlaying(false);
        setTime(ref.current?.currentTime ?? 0);
      },
      onSeeked: () => {
        heading.current = null;
        setTime(ref.current?.currentTime ?? 0);
      },
      // A new page starts at 0, so go to wherever we were asked to be before the video had loaded.
      onLoadedMetadata: () => {
        if (heading.current !== null && ref.current) ref.current.currentTime = heading.current;
      },
    }),
    [],
  );

  const controls = (
    <div className="controls">
      <button className="btn" onClick={toggle}>
        {playing ? "Pause" : "Play"}
      </button>
      <span className="time">{preciseClock(time)}</span>
      <span className="chips">
        <button className="chip" onClick={() => seek(now() - 5)}>
          Back 5 s
        </button>
        <button className="chip" onClick={() => stepFrame(-1)}>
          −1 frame
        </button>
        <button className="chip" onClick={() => stepFrame(1)}>
          +1 frame
        </button>
        <button className="chip" onClick={() => seek(now() + 5)}>
          Ahead 5 s
        </button>
      </span>
      <span className="chips" role="group" aria-label="Speed">
        {SPEEDS.map((value) => (
          <button key={value} className={value === speed ? "chip on" : "chip"} aria-pressed={value === speed} onClick={() => chooseSpeed(value)}>
            {{ 0.25: "¼×", 0.5: "½×", 1: "1×", 2: "2×" }[value]}
          </button>
        ))}
      </span>
    </div>
  );

  return { time, now, seek, play, pause, toggle, stepFrame, changeSpeed, props, controls };
}
