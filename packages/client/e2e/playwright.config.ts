import { defineConfig, devices } from "@playwright/test";

const clientPort = Number.parseInt(process.env.HALL_E2E_CLIENT_PORT ?? "5175", 10);
const serverPort = Number.parseInt(process.env.HALL_E2E_SERVER_PORT ?? "3110", 10);
const serverUrl = `http://127.0.0.1:${serverPort}`;
/** Documentation captures use the built client served by the test server itself; other projects use the Vite client. */
const builtClient = Boolean(process.env.CLIENT_DIRECTORY);
const clientUrl = builtClient ? serverUrl : `http://127.0.0.1:${clientPort}`;
/** The desktop journey launches the Electron application, which starts its own embedded server. */
const desktop = process.env.HALL_E2E_DESKTOP === "true";
const fixtureServer = process.env.HALL_E2E_SEEDED_CLONES === "true";
/** CI and the complete run of run.mjs (HALL_E2E_GATE_LIMITS) use the long limits; a focused local run keeps the short ones. */
const longLimits = Boolean(process.env.CI) || process.env.HALL_E2E_GATE_LIMITS === "true";

export default defineConfig({
  testDir: "./specs",
  outputDir: process.env.HALL_E2E_OUTPUT_DIR ?? "../test-results/e2e",
  globalTimeout: (longLimits ? 90 : 10) * 60_000,
  timeout: longLimits ? 60_000 : 30_000,
  expect: { timeout: longLimits ? 10_000 : 5_000 },
  fullyParallel: true,
  workers: 1,
  forbidOnly: Boolean(process.env.CI),
  retries: 0,
  reporter: [
    ...(process.env.CI ? [["github"] as const, ["html", { open: "never" }] as const] : [["list"] as const]),
    ...(process.env.HALL_E2E_JSON_OUTPUT_FILE
      ? [["json", { outputFile: process.env.HALL_E2E_JSON_OUTPUT_FILE }] as const]
      : []),
  ],
  use: {
    baseURL: `${clientUrl}/app/`,
    // Keep action, DOM and network evidence without writing a continuous film for every passing test.
    // The failure screenshot below remains independent of trace screencast frames.
    trace: { mode: "retain-on-failure", screenshots: false, snapshots: true, sources: true },
    screenshot: "only-on-failure",
    video: "off",
    launchOptions: { args: ["--mute-audio"] },
  },
  projects: desktop
    ? [{ name: "desktop", testDir: "./desktop", testMatch: /\.spec\.ts$/, timeout: 10 * 60_000 }]
    : process.env.HALL_SCREEN_AUDIT === "true"
      ? [{ name: "screen-audit", testDir: "./screen-audit/hall", testMatch: /\.audit\.ts$/ }]
      : process.env.HALL_E2E_MEETING_RULES === "true"
        ? [
            {
              name: "meeting-rules",
              testDir: "./meeting-rules",
              testMatch: /\.spec\.ts$/,
              use: {
                ...devices["Desktop Chrome"],
                viewport: { width: 1440, height: 900 },
                locale: "fr-FR",
                launchOptions: { args: ["--lang=fr-FR", "--mute-audio"] },
              },
            },
          ]
        : process.env.HALL_DOCS_CAPTURES === "true" || process.env.HALL_DOCS_JOURNEYS === "true"
          ? [
              {
                name: process.env.HALL_DOCS_CAPTURES === "true" ? "docs-captures" : "docs-journeys",
                testDir: "./captures",
                testMatch: /\.captures\.ts$/,
                use: {
                  ...devices["Desktop Chrome"],
                  viewport: { width: 1440, height: 900 },
                  locale: "fr-FR",
                  launchOptions: { args: ["--lang=fr-FR", "--mute-audio"] },
                },
              },
            ]
          : process.env.HALL_E2E_AUTH_MODE === "true"
            ? [
                {
                  name: "authentication",
                  testMatch: /(user-account|user-passphrase|personal-workspaces|authorization-roles)\.spec\.ts/,
                  use: { ...devices["Desktop Chrome"] },
                },
              ]
            : [
                {
                  name: "chromium",
                  testMatch: /\.spec\.ts/,
                  testIgnore: /(user-account|user-passphrase|personal-workspaces|authorization-roles)\.spec\.ts/,
                  use: { ...devices["Desktop Chrome"] },
                },
              ],
  webServer: desktop
    ? []
    : [
        ...(!fixtureServer
          ? [
              {
                command: "node packages/server/dist/index.js",
                cwd: "../../..",
                env: {
                  ...process.env,
                  HALL_ALLOWED_ORIGINS: clientUrl,
                  SERVER_HOST: "127.0.0.1",
                  SERVER_PORT: String(serverPort),
                },
                url: `${serverUrl}/api/health`,
                reuseExistingServer: false,
                timeout: 120_000,
              },
            ]
          : []),
        ...(builtClient
          ? []
          : [
              {
                command: `npm run dev -- --host 127.0.0.1 --port ${clientPort} --strictPort`,
                cwd: "..",
                env: {
                  ...process.env,
                  VITE_API_TARGET: serverUrl,
                  // Each browser lane optimizes its dependencies in its own directory, never in the cache of the
                  // shared development session served from the same checkout.
                  HALL_VITE_CACHE_DIR: `node_modules/.vite-e2e-${process.env.HALL_E2E_LANE ?? "1"}`,
                },
                url: `${clientUrl}/app/`,
                reuseExistingServer: false,
                timeout: 120_000,
              },
            ]),
      ],
});
