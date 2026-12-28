/** 72.4 → "1:12" */
export function clock(seconds: number): string {
  const whole = Math.round(seconds);
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, "0")}`;
}

/** 72.44 → "1:12.4", for places where part of a second matters. Rounds down, like a video player. */
export function preciseClock(seconds: number): string {
  const tenths = Math.floor(seconds * 10 + 0.001);
  return `${Math.floor(tenths / 600)}:${String(Math.floor((tenths % 600) / 10)).padStart(2, "0")}.${tenths % 10}`;
}

export function day(date: string): string {
  return new Date(date + "T12:00").toLocaleDateString("en-CA", { weekday: "short", month: "short", day: "numeric" });
}

export const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

export const POSITIONS = { F: "Forward", D: "Defence", G: "Goalie" } as const;
