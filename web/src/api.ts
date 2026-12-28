import type { Game, Issue, Player, PlayerGame, Report, Tag, TagBody, TagSaved, Team } from "./types";

async function call<T>(method: string, path: string, body?: unknown): Promise<T> {
  let response: Response;
  try {
    response = await fetch("/api" + path, {
      method,
      headers: body === undefined ? undefined : { "Content-Type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new Error("RinkSight isn't running. Start it again, then retry.");
  }
  if (!response.ok) throw new Error(problem(await response.text()));
  return response.json();
}

function problem(text: string): string {
  try {
    const { detail } = JSON.parse(text);
    return typeof detail === "string" ? detail : detail[0].msg;
  } catch {
    return "Something went wrong. Please try again.";
  }
}

type PlayerFields = Omit<Player, "id">;
type GameFields = { opponent: string; played_on: string; player_ids: number[] };

export const api = {
  team: () => call<Team>("GET", "/team"),
  renameTeam: (name: string) => call<Team>("PUT", "/team", { name }),
  addPlayer: (player: PlayerFields) => call<Team>("POST", "/players", player),
  editPlayer: (id: number, player: PlayerFields) => call<Team>("PUT", `/players/${id}`, player),
  removePlayer: (id: number) => call<Team>("DELETE", `/players/${id}`),
  importPlayers: (text: string) => call<Team>("POST", "/players/import", { text }),

  games: () => call<Game[]>("GET", "/games"),
  game: (id: number) => call<Game>("GET", `/games/${id}`),
  addGame: (game: GameFields) => call<Game>("POST", "/games", game),
  editGame: (id: number, change: Partial<GameFields & { checked: boolean }>) => call<Game>("PATCH", `/games/${id}`, change),
  deleteGame: (id: number) => call<{ ok: true }>("DELETE", `/games/${id}`),
  addSample: () => call<Game>("POST", "/sample"),
  videoUrl: (id: number) => `/api/games/${id}/video`,

  tags: (id: number) => call<{ tags: Tag[]; issues: Issue[] }>("GET", `/games/${id}/tags`),
  addTag: (id: number, tag: TagBody) => call<TagSaved>("POST", `/games/${id}/tags`, tag),
  editTag: (id: number, tagId: number, tag: TagBody) => call<TagSaved>("PUT", `/games/${id}/tags/${tagId}`, { t: tag.t, data: tag.data }),
  deleteTag: (id: number, tagId: number) => call<TagSaved>("DELETE", `/games/${id}/tags/${tagId}`),
  undo: (id: number) => call<TagSaved>("POST", `/games/${id}/undo`),
  report: (id: number) => call<Report>("GET", `/games/${id}/report`),
  playerGames: (id: number, playerId: number) => call<PlayerGame[]>("GET", `/games/${id}/players/${playerId}/games`),

  /** Uses XMLHttpRequest because fetch can't report upload progress. */
  uploadVideo: (id: number, file: File, onProgress: (share: number) => void) =>
    new Promise<Game>((resolve, reject) => {
      const request = new XMLHttpRequest();
      request.open("POST", `/api/games/${id}/video?filename=${encodeURIComponent(file.name)}`);
      request.upload.onprogress = (e) => onProgress(e.loaded / e.total);
      request.onload = () =>
        request.status === 200 ? resolve(JSON.parse(request.responseText)) : reject(new Error(problem(request.responseText)));
      request.onerror = () => reject(new Error("The upload stopped. Please try again."));
      request.send(file);
    }),
};

export const message = (error: unknown) => (error instanceof Error ? error.message : String(error));
