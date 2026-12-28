import type { ShotClip } from "../types";
import { plural } from "../format";
import { Rink } from "./Rink";

type Props = {
  us: ShotClip[];
  them?: ShotClip[];
  names: { us: string; them?: string };
  /** Which shot was clicked, as its place in the team's list. */
  onWatch: (team: "us" | "them", index: number) => void;
};

/** Every shot as a mark that opens its clip. We always attack to the right. */
export function ShotMap({ us, them = [], names, onWatch }: Props) {
  const missing = [...us, ...them].filter((shot) => shot.x === null).length;
  const marks = (team: "us" | "them", shots: ShotClip[]) =>
    shots.map((shot, i) => {
      if (shot.x === null || shot.y === null) return null;
      const open = () => onWatch(team, i);
      return (
        <g
          key={shot.tag_id}
          className={`shot ${team}`}
          transform={`translate(${shot.x} ${shot.y})`}
          role="button"
          tabIndex={0}
          aria-label={shot.label}
          onClick={open}
          onKeyDown={(e) => {
            if (e.key !== "Enter" && e.key !== " ") return;
            e.preventDefault();
            open();
          }}
        >
          <title>{shot.label}</title>
          <circle r={1.6} fill="transparent" stroke="none" />
          <Mark result={shot.result} />
        </g>
      );
    });
  return (
    <div>
      <Rink label="Shot map" showSlots>
        {marks("them", them)}
        {marks("us", us)}
      </Rink>
      {names.them && (
        <div className="ends">
          <span>← {names.them} shoot this way</span>
          <span>{names.us} shoot this way →</span>
        </div>
      )}
      <p className="quiet legend">
        {(["goal", "saved", "missed", "blocked"] as const).map((result) => (
          <span key={result} className="legend-item">
            <svg viewBox="-1.2 -1.2 2.4 2.4" className="shot us" aria-hidden>
              <Mark result={result} />
            </svg>
            {result[0].toUpperCase() + result.slice(1)}
          </span>
        ))}
        <span>The shaded area is the slot.</span>
        {missing > 0 && <b> {plural(missing, "shot")} without a location {missing === 1 ? "isn’t" : "aren’t"} shown.</b>}
      </p>
    </div>
  );
}

/** Each result has its own shape, so the map doesn't rely on colour. */
function Mark({ result }: { result: ShotClip["result"] }) {
  if (result === "goal") return <path className="solid" d="M0 -1.1L.32 -.38L1.08 -.32L.5 .18L.68 .94L0 .52L-.68 .94L-.5 .18L-1.08 -.32L-.32 -.38Z" />;
  if (result === "saved") return <circle className="solid" r={0.62} />;
  if (result === "missed") return <circle className="open" r={0.62} />;
  return <path className="open" d="M-.55 -.55L.55 .55M.55 -.55L-.55 .55" />;
}
