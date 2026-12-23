import "server-only";
import { z } from "zod";
import { appUrl } from "./app-url";

const schema = z.object({
  SUPABASE_URL: z.url(),
  SUPABASE_PUBLISHABLE_KEY: z.string().min(1).refine((k) => !k.startsWith("sb_secret_"), "This is a secret key. Use the publishable key."),
  APP_URL: z.url(),
});
const read = <T extends z.ZodType>(s: T): z.infer<T> => {
  // Blank lines in an .env file mean "not set".
  const parsed = s.safeParse(Object.fromEntries(Object.entries({ ...process.env, APP_URL: appUrl() }).filter(([, v]) => v !== "")));
  if (!parsed.success) throw new Error(`Missing or invalid settings. See .env.example.\n${z.prettifyError(parsed.error)}`);
  return parsed.data;
};
let cached: z.infer<typeof schema> | undefined;
export const env = () => (cached ??= read(schema));

const paddle = z.object({
  PADDLE_ENV: z.enum(["sandbox", "production"]),
  PADDLE_CLIENT_TOKEN: z.string().min(1),
  PADDLE_API_KEY: z.string().min(1),
  PADDLE_WEBHOOK_SECRET: z.string().min(1),
  PADDLE_PRICE_ESSENTIALS_MONTHLY: z.string().min(1),
  PADDLE_PRICE_ESSENTIALS_YEARLY: z.string().min(1),
  PADDLE_PRICE_PROFESSIONAL_MONTHLY: z.string().min(1),
  PADDLE_PRICE_PROFESSIONAL_YEARLY: z.string().min(1),
  // The same prices with a 30-day trial. Used once for each new organization.
  PADDLE_TRIAL_ESSENTIALS_MONTHLY: z.string().min(1),
  PADDLE_TRIAL_ESSENTIALS_YEARLY: z.string().min(1),
  PADDLE_TRIAL_PROFESSIONAL_MONTHLY: z.string().min(1),
  PADDLE_TRIAL_PROFESSIONAL_YEARLY: z.string().min(1),
  PADDLE_API_URL: z.url().optional(), // tests only
}).superRefine((v, ctx) => {
  // A test token with live settings, or the reverse, would lose real payments quietly.
  if (v.PADDLE_CLIENT_TOKEN.startsWith(v.PADDLE_ENV === "sandbox" ? "live_" : "test_")) ctx.addIssue({ code: "custom", path: ["PADDLE_CLIENT_TOKEN"], message: "This token belongs to the other Paddle environment" });
});
/** Null until Paddle is set up. A half-finished setup is an error, not a silent "off". */
export function paddleEnv() {
  return process.env.PADDLE_CLIENT_TOKEN || process.env.PADDLE_API_KEY ? read(paddle) : null;
}
export function emailEnv() {
  return process.env.EMAIL_API_KEY ? read(z.object({ EMAIL_API_KEY: z.string(), EMAIL_FROM: z.string().min(3), EMAIL_API_URL: z.url().default("https://api.resend.com/emails"), SALES_NOTIFY_EMAIL: z.email().optional() })) : null;
}
