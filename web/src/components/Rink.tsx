import type { MouseEvent, ReactNode } from "react";

/** A standard North American rink in metres, with centre ice at 0, 0. Same slot as server/rinksight/stats.py. */
const DOTS = [-21, 21].flatMap((x) => [-6.7, 6.7].map((y) => [x, y]));
const EDGE = { x: -30.5, y: -13, width: 61, height: 26, rx: 8.5 };
const limit = (value: number, most: number) => Math.round(Math.max(-most, Math.min(most, value)) * 10) / 10;

export function Rink(props: { label: string; showSlots?: boolean; onPick?: (x: number, y: number) => void; children?: ReactNode }) {
  const pick = (e: MouseEvent<SVGSVGElement>) => {
    const at = new DOMPoint(e.clientX, e.clientY).matrixTransform(e.currentTarget.getScreenCTM()!.inverse());
    props.onPick?.(limit(at.x, 30.5), limit(at.y, 13));
  };
  return (
    <svg className={props.onPick ? "rink pick" : "rink"} viewBox="-31 -13.5 62 27" role={props.onPick ? "img" : "group"} aria-label={props.label} onClick={props.onPick && pick}>
      <rect {...EDGE} fill="#fff" />
      {props.showSlots &&
        [-27.1, 16.5].map((x) => <rect key={x} x={x} y={-6.7} width={10.6} height={13.4} fill="#eef2ff" />)}
      <g fill="none" strokeWidth={0.12} stroke="#c8102e" opacity={0.65}>
        <path d="M-27.1 -11.3V11.3M27.1 -11.3V11.3" />
        <path d="M0 -13V13" strokeWidth={0.3} />
        <path d="M-7.6 -13V13M7.6 -13V13" strokeWidth={0.3} stroke="#173fb5" />
        <circle r={4.5} stroke="#173fb5" />
        {DOTS.map(([x, y]) => (
          <circle key={`${x} ${y}`} cx={x} cy={y} r={4.5} />
        ))}
        <path d="M-27.1 -1.2H-25.9A1.8 1.8 0 0 1 -25.9 1.2H-27.1M27.1 -1.2H25.9A1.8 1.8 0 0 0 25.9 1.2H27.1" stroke="#173fb5" />
        <path d="M-27.1 -.92H-28.2V.92H-27.1M27.1 -.92H28.2V.92H27.1" stroke="#14202b" />
      </g>
      <g fill="#c8102e" opacity={0.65}>
        {DOTS.map(([x, y]) => (
          <circle key={`${x} ${y}`} cx={x} cy={y} r={0.3} />
        ))}
      </g>
      <rect {...EDGE} fill="none" stroke="#14202b" strokeWidth={0.25} />
      {props.children}
    </svg>
  );
}
