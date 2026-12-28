import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { defineConfig } from "@playwright/test";

// The config is loaded again in each worker, so keep the first folder.
process.env.RINKSIGHT_DATA ??= mkdtempSync(join(tmpdir(), "rinksight-e2e-"));

export default defineConfig({
  testDir: "e2e",
  timeout: 90_000,
  workers: 1,
  use: { baseURL: "http://localhost:8011", viewport: { width: 1360, height: 900 } },
  webServer: {
    command: "../.venv/bin/python -m uvicorn rinksight.app:app --app-dir ../server --port 8011 --log-level warning",
    url: "http://localhost:8011/api/team",
    env: { RINKSIGHT_DATA: process.env.RINKSIGHT_DATA },
  },
});
