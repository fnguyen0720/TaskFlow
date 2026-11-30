import { defineConfig } from "@playwright/test";
import base from "./playwright.config.js";

export default defineConfig({
  ...base,
  testDir: "./offline",
  outputDir: "./offline-test-results",
  use: { ...base.use, baseURL: "http://127.0.0.1:4173" },
  webServer: {
    ...base.webServer,
    command: "npm run build && npm run preview -- --host 127.0.0.1 --port 4173 --strictPort",
    env: { VITE_API_URL: "http://127.0.0.1:4173/mock-api" },
    url: "http://127.0.0.1:4173",
  },
});
