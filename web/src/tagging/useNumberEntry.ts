import { useEffect, useRef, useState } from "react";

/** How long to wait for a second digit. Waiting costs nothing: the tag uses the time of the first one. */
const WAIT = 700;

/**
 * Collects typed digits into a jersey number. The number is done after two digits, after a
 * short pause, or when finish() is called because another key was pressed.
 *
 * Typing 7 then 9 quickly means two players unless someone wears 79, which is what `exists` is for.
 */
export function useNumberEntry(onNumber: (number: number, startedAt: number) => void, exists: (number: number) => boolean) {
  const [typed, setTyped] = useState("");
  const entry = useRef({ digits: "", startedAt: 0, timer: 0 });
  const latest = useRef(onNumber);
  latest.current = onNumber;

  const clear = () => {
    window.clearTimeout(entry.current.timer);
    entry.current.digits = "";
    setTyped("");
  };

  const finish = () => {
    const { digits, startedAt } = entry.current;
    if (!digits) return;
    clear();
    latest.current(Number(digits), startedAt);
  };

  const type = (digit: string, now: number) => {
    const { digits } = entry.current;
    if (digits && !exists(Number(digits + digit)) && exists(Number(digits))) finish();
    if (!entry.current.digits) entry.current.startedAt = now;
    entry.current.digits += digit;
    window.clearTimeout(entry.current.timer);
    if (entry.current.digits.length === 2) return finish();
    setTyped(entry.current.digits);
    entry.current.timer = window.setTimeout(finish, WAIT);
  };

  useEffect(() => () => window.clearTimeout(entry.current.timer), []);
  return { typed, type, finish, clear };
}
