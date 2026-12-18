import fs from "node:fs";
import path from "node:path";
import { defineConfig, devices } from "@playwright/test";

/**
 * Resolve Chromium launch channel deterministically:
 * - Honors PW_CHANNEL when explicitly provided (e.g., "chrome", "msedge", "chromium").
 * - Uses bundled Playwright Chromium when installed; otherwise falls back to
 *   system Microsoft Edge on Windows so local runs succeed without a 150MB browser download.
 */
function resolveBrowserChannel(): string | undefined {
  if (process.env.PW_CHANNEL) {
    return process.env.PW_CHANNEL === "chromium"
      ? undefined
      : process.env.PW_CHANNEL;
  }
  if (process.platform === "win32") {
    const localCache = path.join(
      process.env.LOCALAPPDATA ?? "",
      "ms-playwright"
    );
    const hasBundledChromium =
      fs.existsSync(localCache) &&
      fs
        .readdirSync(localCache)
        .some((entry) => entry.startsWith("chromium-"));
    const edgePath =
      "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe";
    if (!hasBundledChromium && fs.existsSync(edgePath)) {
      return "msedge";
    }
  }
  return undefined;
}

const channel = resolveBrowserChannel();
const liveUrl = (process.env.WINTERVAULT_LIVE_URL ?? "").trim();

const webServers = liveUrl
  ? []
  : [
      {
        command:
          "npm run dev:mock -- --host 127.0.0.1 --port 5173 --strictPort",
        url: "http://127.0.0.1:5173",
        reuseExistingServer: !process.env.CI,
        timeout: 60_000,
      },
      {
        command:
          "npx vite --host 127.0.0.1 --port 5174 --strictPort",
        url: "http://127.0.0.1:5174",
        reuseExistingServer: !process.env.CI,
        timeout: 60_000,
        env: {
          ...process.env,
          VITE_USE_MOCK_API: "false",
          VITE_API_BASE_URL: "http://127.0.0.1:5174/__mock_live_api__",
        },
      },
      {
        command:
          "npx vite preview --host 127.0.0.1 --port 4174 --strictPort",
        url: "http://127.0.0.1:4174",
        reuseExistingServer: !process.env.CI,
        timeout: 60_000,
      },
    ];

export default defineConfig({
  testDir: "./tests/e2e",
  fullyParallel: false,
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 1 : 0,
  workers: 1,
  timeout: 35_000,
  expect: {
    timeout: 10_000,
  },
  reporter: [
    ["list"],
    ["html", { open: "never", outputFolder: "playwright-report" }],
  ],
  use: {
    channel,
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
    actionTimeout: 10_000,
    navigationTimeout: 15_000,
  },
  webServer: webServers,
  projects: [
    {
      name: "mock-desktop",
      testMatch: [
        /01-overview-and-scenarios\.spec\.ts/,
        /02-optimize-compare-plan\.spec\.ts/,
        /03-race-stale-errors\.spec\.ts/,
        /04-responsive-accessibility\.spec\.ts/,
        /08-route-isolation-regression\.spec\.ts/,
      ],
      use: {
        ...devices["Desktop Chrome"],
        channel,
        baseURL: "http://127.0.0.1:5173",
        viewport: { width: 1440, height: 900 },
      },
    },
    {
      name: "mock-mobile",
      testMatch: [/04-responsive-accessibility\.spec\.ts/],
      use: {
        ...devices["Desktop Chrome"],
        channel,
        baseURL: "http://127.0.0.1:5173",
        viewport: { width: 390, height: 844 },
        isMobile: true,
        hasTouch: true,
      },
    },
    {
      name: "http-contract",
      testMatch: [/05-http-csv-escape\.spec\.ts/],
      use: {
        ...devices["Desktop Chrome"],
        channel,
        baseURL: "http://127.0.0.1:5174",
        viewport: { width: 1440, height: 900 },
      },
    },
    {
      name: "production-preview",
      testMatch: [/06-production-preview\.spec\.ts/],
      use: {
        ...devices["Desktop Chrome"],
        channel,
        baseURL: "http://127.0.0.1:4174",
        viewport: { width: 1440, height: 900 },
      },
    },
    ...(liveUrl
      ? [
          {
            name: "live-smoke",
            testMatch: [/07-live-smoke\.spec\.ts/],
            use: {
              ...devices["Desktop Chrome"],
              channel,
              baseURL: liveUrl,
              viewport: { width: 1440, height: 900 },
            },
          },
        ]
      : []),
  ],
});
