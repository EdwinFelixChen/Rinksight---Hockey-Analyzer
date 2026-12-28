import { useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { api, message } from "../api";
import { plural, preciseClock } from "../format";
import type { Game, Issue, Result, Side, Tag, TagBody, TagSaved } from "../types";
import { Editor, RESULTS, type Draft, type ShotChange } from "./Editor";
import { ChangePanel, PuckPanel, ShotPanel } from "./Panels";
import { describe, inOrder, momentAt, togglePlayer } from "./state";
import { Timeline } from "./Timeline";
import { useNumberEntry } from "./useNumberEntry";
import { usePlayer } from "./usePlayer";

const STEPS = [
  { id: "change", label: "1. Line changes", kinds: ["period", "play_start", "play_stop", "change"] },
  { id: "puck", label: "2. Puck", kinds: ["puck"] },
  { id: "shot", label: "3. Shots", kinds: ["shot"] },
] as const;
type Step = (typeof STEPS)[number]["id"];
const stepFor = (tag: Tag): Step => (tag.kind === "puck" || tag.kind === "shot" ? tag.kind : "change");

const opposite = (side: Side): Side => (side === "left" ? "right" : "left");
const RESULT_KEYS: Record<string, Result> = { g: "goal", v: "saved", m: "missed", b: "blocked" };

export function TagScreen({ game }: { game: Game }) {
  const [tags, setTags] = useState<Tag[]>([]);
  const [issues, setIssues] = useState<Issue[]>([]);
  const [step, setStep] = useState<Step>("change");
  const [draft, setDraft] = useState<Draft | null>(null);
  const [error, setError] = useState("");
  const [note, setNote] = useState("");
  const [search, setSearch] = useSearchParams();
  const resume = useRef(false);
  const saving = useRef(false);
  const tabbing = useRef(false);
  const player = usePlayer(game.video.fps ?? 30, game.video.duration ?? 0);

  const roster = useMemo(() => new Map(game.players.map((p) => [p.id, p])), [game.players]);
  const ordered = useMemo(() => inOrder(tags), [tags]);
  const now = momentAt(ordered, player.time);

  // --- Loading and saving ---

  useEffect(() => {
    api
      .tags(game.id)
      .then((loaded) => {
        setTags(loaded.tags);
        setIssues(loaded.issues);
        const wanted = loaded.tags.find((tag) => tag.id === Number(search.get("tag")));
        if (wanted) edit(wanted);
        setSearch({}, { replace: true });
      })
      .catch((e) => setError(message(e)));
  }, [game.id]);

  const apply = (saved: TagSaved) => {
    setTags((old) => [...old.filter((tag) => tag.id !== saved.tag_id), ...(saved.tag ? [saved.tag] : [])]);
    setIssues(saved.issues);
    setError("");
  };
  const send = async (request: Promise<TagSaved>) => {
    try {
      const saved = await request;
      apply(saved);
      return saved;
    } catch (e) {
      setError("Not saved. " + message(e));
      return null;
    }
  };
  const add = async (tag: TagBody) => {
    const saved = await send(api.addTag(game.id, tag));
    if (saved?.tag) say("Saved", saved.tag);
  };
  const undo = async () => {
    setDraft(null);
    const saved = await send(api.undo(game.id));
    if (saved) setNote(saved.tag ? `Undone. Back to: ${text(saved.tag)}` : "Undone. The tag is gone.");
  };
  const text = (tag: Tag) => {
    const { title, detail } = describe(tag, roster);
    return `${title}, ${detail}, at ${preciseClock(tag.t)}`;
  };
  const say = (what: string, tag: Tag) => setNote(`${what}: ${text(tag)}`);

  // --- Drafts: line changes, shots, and any tag being edited ---

  const open = (next: Draft) => {
    resume.current = player.pause() && !next.id;
    setDraft(next);
    setNote("");
  };
  const close = () => {
    setDraft(null);
    entry.clear();
    if (resume.current) player.play();
    resume.current = false;
  };
  const edit = (tag: Tag) => {
    setStep(stepFor(tag));
    player.seek(tag.t);
    open(structuredClone(tag) as Draft);
  };
  const saveDraft = async (d: Draft) => {
    if (saving.current) return;
    if (d.kind === "change" && !d.data.on.length && !d.data.off.length) return setError("Choose who came on or went off first.");
    if (d.kind === "shot" && !d.data.result) return setError("Choose how the shot ended first.");
    if (d.kind === "shot" && d.data.team === "us" && d.data.player_id === undefined)
      return setError("Choose who took the shot, or press U if you can't tell.");
    const body = (d.kind === "shot" ? { ...d, data: { ...d.data, player_id: d.data.player_id ?? null } } : d) as TagBody;
    saving.current = true;
    const { kind, t, data } = body;
    const clean = { kind, t, data } as TagBody;
    const saved = await send(d.id ? api.editTag(game.id, d.id, clean) : api.addTag(game.id, clean));
    saving.current = false;
    if (saved?.tag) {
      close();
      say("Saved", saved.tag);
    }
  };
  const removeDraft = async () => {
    if (draft?.id && (await send(api.deleteTag(game.id, draft.id)))) {
      close();
      setNote("Deleted. Undo brings it back.");
    }
  };

  // --- Choosing players and results, from a click or the keyboard ---

  const startShot = (team: "us" | "them") => {
    setStep("shot");
    open({ kind: "shot", t: player.now(), data: { team, result: null, player_id: undefined, opponent_number: null, x: null, y: null, assists: [] } });
  };
  /** Teams swap ends every period, so assume the other direction than last time. */
  const startPeriod = () => {
    const { attack, periodTag } = momentAt(ordered, player.now());
    add({ kind: "period", t: player.now(), data: { attack: periodTag ? opposite(attack) : attack } });
  };
  const switchSides = () => {
    const { attack, periodTag } = momentAt(ordered, player.now());
    const first = ordered.find((tag) => tag.kind === "period");
    const tag = periodTag ?? first;
    const data = { attack: opposite(attack) };
    if (tag) send(api.editTag(game.id, tag.id, { kind: "period", t: tag.t, data }));
    else add({ kind: "period", t: 0, data });
  };
  const toggleAssist = (id: number) => {
    if (draft?.kind !== "shot" || id === draft.data.player_id) return;
    const { assists } = draft.data;
    if (assists.includes(id)) updateShot({ assists: assists.filter((a) => a !== id) });
    else if (assists.length < 2) updateShot({ assists: [...assists, id] });
    else setError("A goal can have two assists at most. Click one to take it off first.");
  };
  const choosePlayer = (id: number, at = player.now()) => {
    setError("");
    if (draft?.kind === "change") {
      const onIce = momentAt(ordered, draft.t, draft.id).onIce;
      setDraft({ ...draft, data: togglePlayer(draft.data, id, onIce) });
    } else if (draft?.kind === "shot") {
      // Once a goal has its scorer, the next numbers typed are the assists.
      if (draft.data.team === "us" && draft.data.result === "goal" && draft.data.player_id !== undefined) toggleAssist(id);
      else updateShot({ player_id: id });
    } else if (draft?.kind === "puck") {
      setDraft({ ...draft, data: { holder: "player", player_id: id } });
    } else if (step === "change") {
      open({ kind: "change", t: at, data: togglePlayer({ on: [], off: [], seen: true }, id, momentAt(ordered, at).onIce) });
    } else if (step === "puck") {
      add({ kind: "puck", t: at, data: { holder: "player", player_id: id } });
    }
  };
  const chooseHolder = (holder: "opponent" | "loose" | "unknown") => {
    if (draft?.kind === "puck") setDraft({ ...draft, data: { holder, player_id: null } });
    else add({ kind: "puck", t: player.now(), data: { holder, player_id: null } });
  };
  /** A new shot saves itself once it has a shooter, a result and a place. Our goals wait, in case there are assists. */
  const updateShot = (change: ShotChange) => {
    if (draft?.kind !== "shot") return;
    setError("");
    const next = { ...draft, data: { ...draft.data, ...change } };
    const ourGoal = next.data.team === "us" && next.data.result === "goal";
    if (!ourGoal) next.data.assists = [];
    setDraft(next);
    const known = next.data.team === "them" || next.data.player_id !== undefined;
    if (!next.id && next.data.result && known && next.data.x !== null && !ourGoal) saveDraft(next);
  };

  const theirShot = draft?.kind === "shot" && draft.data.team === "them"; // their roster isn't known, so any number will do
  const wears = (number: number) => game.players.some((p) => p.number === number);
  const entry = useNumberEntry((number, at) => {
    if (theirShot) return updateShot({ opponent_number: number });
    const found = game.players.find((p) => p.number === number);
    if (found) choosePlayer(found.id, at);
    else setError(`Nobody wearing #${number} dressed for this game.`);
  }, (number) => theirShot || wears(number));

  // --- Keyboard ---

  const onKey = (e: KeyboardEvent) => {
    const target = e.target as HTMLElement;
    if (e.altKey || target.closest("input:not([type=checkbox]), textarea, select")) return;
    const key = e.key.toLowerCase();
    if (e.ctrlKey || e.metaKey) {
      if (key !== "z" || e.shiftKey) return;
      e.preventDefault();
      if (!e.repeat) undo();
      return;
    }
    if (key === "tab") tabbing.current = true;
    // Someone moving through the page with Tab expects Enter and Space to press the button they are on.
    // After a mouse click, the same keys should go to the video or save the tag instead.
    if ((key === "enter" || key === " ") && tabbing.current && target.matches("button, a, input")) return;

    const jump = e.shiftKey ? 10 : 2;
    const move: Record<string, () => void> = {
      arrowleft: () => player.seek(player.now() - jump),
      arrowright: () => player.seek(player.now() + jump),
      ",": () => player.stepFrame(-1),
      ".": () => player.stepFrame(1),
      "[": () => player.changeSpeed(-1),
      "]": () => player.changeSpeed(1),
    };
    if (move[key]) {
      e.preventDefault();
      return move[key]();
    }
    if (e.repeat) return;
    if (/^[0-9]$/.test(key)) return entry.type(key, player.now());

    const action = keyAction(key);
    if (!action) return;
    e.preventDefault();
    if (entry.typed) {
      entry.finish(); // "7" then "G" quickly: settle the 7 first, then handle G with it in place
      window.setTimeout(() => latestAction.current(key)?.());
    } else action();
  };
  const keyAction = (key: string): (() => void) | undefined => {
    if (key === " ") return player.toggle;
    if (draft) {
      if (key === "enter") return () => void saveDraft(draft);
      if (key === "escape") return close;
      if (key === "delete" || key === "backspace") return draft.id ? () => void removeDraft() : undefined;
      if (draft.kind === "change" && key === "n") return () => setDraft({ ...draft, data: { ...draft.data, seen: !draft.data.seen } });
      if (draft.kind === "shot" && RESULT_KEYS[key]) return () => updateShot({ result: RESULT_KEYS[key] });
      if (draft.kind === "shot" && key === "u") return () => updateShot(draft.data.team === "us" ? { player_id: null } : { opponent_number: null });
      if (draft.kind !== "puck") return undefined;
    }
    if (step === "puck" && key === "o") return () => chooseHolder("opponent");
    if (step === "puck" && key === "l") return () => chooseHolder("loose");
    if (step === "puck" && key === "u") return () => chooseHolder("unknown");
    if (draft) return undefined;
    if (key === "f") return () => void add({ kind: "play_start", t: player.now(), data: {} });
    if (key === "w") return () => void add({ kind: "play_stop", t: player.now(), data: {} });
    if (key === "p") return startPeriod;
    if (key === "s") return () => startShot("us");
    if (key === "a") return () => startShot("them");
  };
  const latestAction = useRef(keyAction);
  latestAction.current = keyAction;
  const latestKey = useRef(onKey);
  latestKey.current = onKey;
  useEffect(() => {
    const listen = (e: KeyboardEvent) => latestKey.current(e);
    const usedMouse = () => void (tabbing.current = false);
    window.addEventListener("keydown", listen);
    window.addEventListener("pointerdown", usedMouse);
    return () => {
      window.removeEventListener("keydown", listen);
      window.removeEventListener("pointerdown", usedMouse);
    };
  }, []);

  // --- Screen ---

  const kinds: readonly string[] = STEPS.find((s) => s.id === step)!.kinds;
  const listed = ordered.filter((tag) => kinds.includes(tag.kind));
  return (
    <>
      <div className="heading">
        <div>
          <h1>Tag the game</h1>
          <p>Go through the video once for each step. Every tag saves right away.</p>
        </div>
        <button className="btn alt" onClick={undo}>
          Undo <kbd>Ctrl Z</kbd>
        </button>
      </div>
      <div className="chips" role="group" aria-label="Tagging steps">
        {STEPS.map((s) => (
          <button
            key={s.id}
            className={s.id === step ? "chip on" : "chip"}
            aria-pressed={s.id === step}
            onClick={() => {
              setDraft(null);
              setStep(s.id);
            }}
          >
            {s.label}
          </button>
        ))}
      </div>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      <div className="columns">
        <section className="wide stack">
          <video {...player.props} className="screen" src={api.videoUrl(game.id)} onClick={player.toggle} />
          {player.controls}
          <Timeline tags={ordered} duration={game.video.duration ?? 0} time={player.time} onSeek={player.seek} />
        </section>
        <section className="side stack">
          {draft ? (
            <Editor
              draft={draft}
              players={game.players}
              onIce={momentAt(ordered, draft.t, draft.id).onIce}
              attack={momentAt(ordered, draft.t).attack}
              typed={entry.typed}
              videoTime={player.time}
              onPlayer={choosePlayer}
              onHolder={chooseHolder}
              onShot={updateShot}
              onAssist={toggleAssist}
              onChange={setDraft}
              onSeek={player.seek}
              onSave={() => saveDraft(draft)}
              onCancel={close}
              onDelete={removeDraft}
            />
          ) : step === "change" ? (
            <ChangePanel
              players={game.players}
              now={now}
              onPlayer={choosePlayer}
              onPeriod={startPeriod}
              onSwitchSides={switchSides}
              onStart={() => add({ kind: "play_start", t: player.now(), data: {} })}
              onStop={() => add({ kind: "play_stop", t: player.now(), data: {} })}
            />
          ) : step === "puck" ? (
            <PuckPanel players={game.players} now={now} onPlayer={choosePlayer} onHolder={chooseHolder} />
          ) : (
            <ShotPanel onStart={startShot} />
          )}
          <p className="note" role="status">
            {entry.typed ? `#${entry.typed}…` : note}
          </p>
        </section>
      </div>
      <div className="columns">
        <section className="half">
          <h2>{plural(listed.length, "tag")} in this step</h2>
          <TagList tags={listed} time={player.time} editing={draft?.id} text={(tag) => describe(tag, roster)} onEdit={edit} />
        </section>
        <section className="half">
          <h2>To fix ({issues.length})</h2>
          {!issues.length && <p>{tags.length ? "Nothing looks wrong." : "Anything that looks wrong will be listed here."}</p>}
          <ul className="list">
            {issues.map((issue, i) => (
              <li key={i}>
                <button
                  className="clip"
                  onClick={() => {
                    const tag = tags.find((tag) => tag.id === issue.tag_id);
                    if (tag) edit(tag);
                  }}
                >
                  <b>{issue.text}</b>
                  <span>At {preciseClock(issue.t)}</span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      </div>
      <p className="quiet">
        <kbd>Space</kbd> play or pause · <kbd>←</kbd> <kbd>→</kbd> 2 seconds, with <kbd>Shift</kbd> 10 · <kbd>,</kbd> <kbd>.</kbd> one frame ·{" "}
        <kbd>[</kbd> <kbd>]</kbd> speed · <kbd>P</kbd> period · <kbd>F</kbd> faceoff · <kbd>W</kbd> whistle · <kbd>S</kbd> our shot · <kbd>A</kbd> their shot (
        {RESULTS.map((r) => `${r.key} ${r.label.toLowerCase()}`).join(", ")})
      </p>
    </>
  );
}

function TagList(props: { tags: Tag[]; time: number; editing?: number; text: (tag: Tag) => { title: string; detail: string }; onEdit: (tag: Tag) => void }) {
  const list = useRef<HTMLOListElement>(null);
  const current = props.tags.findLast((tag) => tag.t <= props.time + 0.01)?.id;
  useEffect(() => {
    // Keep the latest tag in view by scrolling the list itself, never the page.
    const row = list.current?.querySelector<HTMLElement>(`[data-tag="${current}"]`);
    if (row && list.current) list.current.scrollTop = row.offsetTop - list.current.clientHeight / 2;
  }, [current, props.tags.length]);
  if (!props.tags.length) return <p>None yet.</p>;
  return (
    <ol className="list tags" ref={list}>
      {props.tags.map((tag) => {
        const { title, detail } = props.text(tag);
        return (
          <li key={tag.id} data-tag={tag.id}>
            <button className={tag.id === props.editing || (!props.editing && tag.id === current) ? "tag on" : "tag"} onClick={() => props.onEdit(tag)}>
              <span>{preciseClock(tag.t)}</span>
              <b>{title}</b>
              <span>{detail}</span>
            </button>
          </li>
        );
      })}
    </ol>
  );
}
