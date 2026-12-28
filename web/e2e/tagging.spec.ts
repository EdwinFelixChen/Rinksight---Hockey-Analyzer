import { readFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";

const video = new URL("../../sample/sample-game.mp4", import.meta.url).pathname;
const sample = JSON.parse(readFileSync(new URL("../../sample/sample-game.json", import.meta.url), "utf8"));
const LETTER = { goal: "g", saved: "v", missed: "m", blocked: "b" } as Record<string, string>;

async function goTo(page: Page, t: number) {
  await page.locator("video").evaluate(
    (v: HTMLVideoElement, to) =>
      new Promise<void>((done) => {
        if (Math.abs(v.currentTime - to) < 0.0005) return done();
        v.addEventListener("seeked", () => done(), { once: true });
        v.currentTime = to;
      }),
    t,
  );
}
const twoDigits = (n: number) => String(n).padStart(2, "0");
async function clickRink(page: Page, x: number, y: number) {
  const box = (await page.locator(".rink.pick").boundingBox())!;
  await page.locator(".rink.pick").click({ position: { x: ((x + 31) / 62) * box.width, y: ((y + 13.5) / 27) * box.height } });
}
const saved = (page: Page, count: number) => expect(page.getByRole("heading", { name: `${count} tag` })).toBeVisible();
const row = (page: Page, player: string) => page.getByRole("row", { name: new RegExp(`^${player}`) });

test("upload, tag everything from the keyboard, and get the right report", async ({ page }) => {
  const problems: string[] = [];
  page.on("pageerror", (e) => problems.push(String(e)));

  await page.goto("/team");
  await page.getByLabel("Roster to add").fill(sample.players.map((p: any) => `${p.number}, ${p.name}, ${p.position}`).join("\n"));
  await page.getByRole("button", { name: "Add players" }).click();
  await expect(row(page, "17")).toContainText("Bell");

  await page.getByRole("link", { name: "Games" }).click();
  await page.getByRole("button", { name: "Add a game" }).click();
  await page.locator("input[type=file]").setInputFiles(video);
  await page.getByLabel("Opponent").fill("Wolves");
  await page.getByRole("button", { name: "Upload game" }).click();
  await page.getByRole("link", { name: "Tag" }).click({ timeout: 60_000 });
  await expect.poll(() => page.locator("video").evaluate((v: HTMLVideoElement) => v.readyState)).toBeGreaterThan(2);

  // 1. Line changes, faceoffs and whistles
  await page.keyboard.press("p");
  await saved(page, 1);
  const step = (kinds: string[]) => sample.tags.filter((tag: any) => kinds.includes(tag.kind));
  let count = 1;
  for (const tag of step(["play_start", "play_stop", "change"])) {
    await goTo(page, tag.t);
    if (tag.kind === "change") {
      for (const n of [...tag.data.off, ...tag.data.on]) await page.keyboard.type(twoDigits(n));
      await page.keyboard.press("Enter");
    } else await page.keyboard.press(tag.kind === "play_start" ? "f" : "w");
    await saved(page, ++count);
  }

  // 2. The puck
  await page.getByRole("button", { name: "2. Puck" }).click();
  count = 0;
  for (const tag of step(["puck"])) {
    await goTo(page, tag.t);
    if (tag.data.player) await page.keyboard.type(twoDigits(tag.data.player));
    else await page.keyboard.press(tag.data.holder === "opponent" ? "o" : "l");
    await saved(page, ++count);
  }

  // 3. Shots
  await page.getByRole("button", { name: "3. Shots" }).click();
  count = 0;
  for (const tag of step(["shot"])) {
    await goTo(page, tag.t);
    await page.keyboard.press(tag.data.team === "us" ? "s" : "a");
    await page.keyboard.type(String(tag.data.player ?? tag.data.opponent_number)); // one digit, then a letter straight away
    await page.keyboard.press(LETTER[tag.data.result]);
    for (const n of tag.data.assists ?? []) await page.keyboard.type(twoDigits(n));
    await clickRink(page, tag.data.x, tag.data.y); // saves the shot, unless it is our goal
    if (tag.data.assists) await page.keyboard.press("Enter");
    await saved(page, ++count);
  }
  await expect(page.getByText("Nothing looks wrong.")).toBeVisible();

  // Closing the page loses nothing
  await page.reload();
  await page.getByRole("button", { name: "3. Shots" }).click();
  await saved(page, 6);

  // The report matches what the animation's script says happened
  await page.getByRole("link", { name: "Report" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("My team 1, Wolves 0");
  // ice time, shifts, average shift, puck time, times with puck, shots on goal, chances, goals, assists
  await expect(row(page, "17 Bell").getByRole("cell")).toHaveText(["Forward", "0:53", "2", "0:26", "0:06", "2", "1", "1", "0", "0"]);
  await expect(row(page, "11 Hayes").getByRole("cell")).toHaveText(["Forward", "0:22", "1", "0:22", "0:02", "1", "1", "1", "1", "0"]);

  await expect(row(page, "14 Dubois").getByRole("cell").last()).toHaveText("1");
  await expect(page.locator(".rink .shot")).toHaveCount(6);

  // Every mark on the map opens its own clip
  await page.getByRole("button", { name: "Goal: #11 Hayes, assisted by #14, #5" }).click();
  await expect(page.getByRole("heading", { name: "Goal: #11 Hayes" })).toBeVisible();
  await expect.poll(() => page.locator("video").evaluate((v: HTMLVideoElement) => v.currentTime)).toBeGreaterThan(45);
  await page.getByRole("button", { name: "Back to the report" }).click();

  // A number opens its clips, and they play one after another
  await row(page, "17 Bell").getByRole("button", { name: /Puck time/ }).click();
  await expect(page.getByRole("heading", { name: "2 clips" })).toBeVisible();
  const at = () => page.locator("video").evaluate((v: HTMLVideoElement) => v.currentTime);
  await expect.poll(at).toBeGreaterThan(1.6);
  expect(await at()).toBeLessThan(7.4);
  await expect(page.getByRole("button", { name: /With the puck 2/ })).toHaveAttribute("aria-pressed", "true", { timeout: 15_000 });
  await expect.poll(at).toBeGreaterThan(76);

  // From a clip to its tag: fix it, and the report follows
  await page.getByRole("link", { name: "Fix this tag" }).click();
  await expect(page.getByRole("heading", { name: "Edit: Puck" })).toBeVisible();
  await page.getByRole("button", { name: "Loose puck L" }).click();
  await page.keyboard.press("Enter");
  await page.getByRole("link", { name: "Report" }).click();
  await expect(row(page, "17 Bell").getByRole("cell").nth(4)).toHaveText("0:03");
  expect(problems).toEqual([]);
});

test("tagging while the video plays, fixing mistakes, and undo", async ({ page }) => {
  const game = await (await page.request.post("/api/sample")).json();
  await page.goto(`/games/${game.id}/tag`);
  await page.getByRole("button", { name: "2. Puck" }).click();
  await saved(page, 36);

  // A single digit waits for a second one, but the tag gets the time of the key press
  await goTo(page, 52.5);
  await page.keyboard.press("Space");
  await expect.poll(() => page.locator("video").evaluate((v: HTMLVideoElement) => v.currentTime)).toBeGreaterThan(53);
  const [before] = await Promise.all([page.locator("video").evaluate((v: HTMLVideoElement) => v.currentTime), page.keyboard.press("5")]);
  await saved(page, 37);
  await page.keyboard.press("Space");
  const { tags } = await (await page.request.get(`/api/games/${game.id}/tags`)).json();
  const added = tags.reduce((a: any, b: any) => (a.id > b.id ? a : b));
  expect(Math.abs(added.t - before)).toBeLessThan(0.25);

  // It happened during a stoppage, so it is listed as something to fix
  await expect(page.getByRole("heading", { name: "To fix (1)" })).toBeVisible();
  await page.keyboard.press("Control+z");
  await saved(page, 36);
  await expect(page.getByRole("heading", { name: "To fix (0)" })).toBeVisible();

  // Someone who isn't on the roster
  await page.keyboard.type("88");
  await expect(page.getByRole("alert")).toContainText("#88");
  await saved(page, 36);

  // Two single-digit players in a row are two players, not #79. Escape leaves the change unsaved.
  await page.getByRole("button", { name: "1. Line changes" }).click();
  await page.keyboard.type("79");
  await expect(page.getByRole("button", { name: "7 Marsh" })).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByRole("button", { name: "9 Tremblay" })).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByRole("heading", { name: "Line change", exact: true })).toBeVisible();
  await page.keyboard.press("Escape");
  await saved(page, 8);
});

test("player page, and switching direction turns the shots around", async ({ page }) => {
  const game = await (await page.request.post("/api/sample")).json();
  await page.goto(`/games/${game.id}/report`);
  await page.getByRole("link", { name: "9 Tremblay" }).click();
  await expect(page.getByRole("heading", { name: "Tremblay" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "2 clips" })).toBeVisible();
  await expect(page.locator(".strip button")).toHaveCount(2);
  await expect(page.getByRole("button", { name: "1 Scoring chances" })).toBeVisible();
  await expect(page.getByRole("row", { name: /Wolves/ })).toContainText("0:53");
  await page.getByRole("button", { name: "Missed: #9 Tremblay" }).first().click();
  await expect(page.getByRole("heading", { name: "All shots" })).toBeVisible();
  await expect.poll(() => page.locator("video").evaluate((v: HTMLVideoElement) => v.currentTime)).toBeGreaterThan(67);

  const chances = async () => (await (await page.request.get(`/api/games/${game.id}/report`)).json()).us.chances;
  expect(await chances()).toBe(4);
  await page.getByRole("link", { name: "Tag", exact: true }).click();
  await page.getByRole("button", { name: "Switch direction" }).click();
  await expect(page.getByText("← left")).toBeVisible();
  expect(await chances()).toBe(1); // only the goal
  await page.getByRole("button", { name: /^Undo/ }).click();
  await expect(page.getByText("right →")).toBeVisible();
  expect(await chances()).toBe(4);
});
