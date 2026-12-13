import { randomBytes } from "node:crypto";
import { existsSync, statSync } from "node:fs";
import { isAbsolute } from "node:path";
import { defineConfig } from "@playwright/test";
import {
  validateLocalE2EDatabaseUrl,
  validateLocalE2EOrigin,
  createLocalE2ERateLimitIdentity,
} from "./tests/e2e/support/local-e2e-seed";

const databaseUrl = validateLocalE2EDatabaseUrl(process.env.E2E_DATABASE_URL);

const appOrigin = validateLocalE2EOrigin(process.env.E2E_APP_ORIGIN);
const appPort = Number(new URL(appOrigin).port);

const caPath = process.env.NODE_EXTRA_CA_CERTS;
if (!caPath || !isAbsolute(caPath) || !existsSync(caPath)) {
  throw new Error("NODE_EXTRA_CA_CERTS must name the approved local CA certificate");
}

const assessmentBankPath = process.env.SAARTHI_FRONTEND_BANK_PATH;
if (
  !assessmentBankPath ||
  !isAbsolute(assessmentBankPath) ||
  !existsSync(assessmentBankPath) ||
  !statSync(assessmentBankPath).isFile()
) {
  throw new Error(
    "SAARTHI_FRONTEND_BANK_PATH must name the approved private assessment artifact",
  );
}

const browserExecutable = process.env.E2E_BROWSER_EXECUTABLE_PATH;
if (
  !browserExecutable ||
  !isAbsolute(browserExecutable) ||
  !existsSync(browserExecutable)
) {
  throw new Error("E2E_BROWSER_EXECUTABLE_PATH must name an installed browser");
}

const ephemeralAuthSecret = randomBytes(32).toString("hex");
process.env.BETTER_AUTH_SECRET = ephemeralAuthSecret;
const e2eRateLimitIdentity = createLocalE2ERateLimitIdentity();
process.env.E2E_RATE_LIMIT_IP = e2eRateLimitIdentity.ip;

export default defineConfig({
  testDir: "./tests/e2e",
  fullyParallel: false,
  workers: 1,
  retries: 0,
  forbidOnly: true,
  reporter: "list",
  preserveOutput: "never",
  webServer: {
    command: `pnpm exec next dev --hostname 127.0.0.1 --port ${appPort}`,
    url: appOrigin,
    reuseExistingServer: false,
    timeout: 120_000,
    env: {
      DATABASE_URL: databaseUrl,
      BETTER_AUTH_URL: appOrigin,
      BETTER_AUTH_SECRET: ephemeralAuthSecret,
      NODE_EXTRA_CA_CERTS: caPath,
      SAARTHI_FRONTEND_BANK_PATH: assessmentBankPath,
      ...e2eRateLimitIdentity.serverEnv,
      TUTOR_ENABLED: "false",
    },
  },
  use: {
    baseURL: appOrigin,
    extraHTTPHeaders: e2eRateLimitIdentity.browserHeaders,
    launchOptions: { executablePath: browserExecutable },
    headless: true,
    storageState: undefined,
    screenshot: "off",
    video: "off",
    trace: "off",
  },
});
