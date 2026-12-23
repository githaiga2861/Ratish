import { defineConfig } from "@playwright/test";
const M = "http://127.0.0.1:54329";
/** Made-up settings. Paddle and the email service are imitated, and nothing leaves this machine. */
export const TEST_ENV = {
  PORT: "3100", CRON_SECRET: "test-cron", EMAIL_API_KEY: "test", EMAIL_FROM: "CareSync <test@example.test>", EMAIL_API_URL: `${M}/__mail`, SALES_NOTIFY_EMAIL: "sales@example.test",
  PADDLE_ENV: "sandbox", PADDLE_CLIENT_TOKEN: "test_token", PADDLE_API_KEY: "test", PADDLE_API_URL: `${M}/__paddle`, PADDLE_WEBHOOK_SECRET: "test-webhook-secret",
  PADDLE_PRICE_ESSENTIALS_MONTHLY: "pri_em", PADDLE_PRICE_ESSENTIALS_YEARLY: "pri_ey", PADDLE_PRICE_PROFESSIONAL_MONTHLY: "pri_pm", PADDLE_PRICE_PROFESSIONAL_YEARLY: "pri_py", PADDLE_TRIAL_ESSENTIALS_MONTHLY: "tri_em", PADDLE_TRIAL_ESSENTIALS_YEARLY: "tri_ey", PADDLE_TRIAL_PROFESSIONAL_MONTHLY: "tri_pm", PADDLE_TRIAL_PROFESSIONAL_YEARLY: "tri_py",
};
export default defineConfig({
  testDir: "tests/e2e",
  workers: 1,
  retries: 0,
  use: {
    baseURL: "http://localhost:3100",
    trace: "retain-on-failure",
    launchOptions: { executablePath: process.env.CHROMIUM_PATH || undefined },
  },
  webServer: { command: "node scripts/local-dev.mjs start", url: "http://localhost:3100/login", env: TEST_ENV, reuseExistingServer: false, timeout: 60_000 },
});
