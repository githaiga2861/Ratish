"use server";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import type { EmailOtpType } from "@supabase/supabase-js";
import { codeSchema, emailSchema, fieldErrors, inviteAccountSchema, loginSchema, organisationSchema, passwordSchema, pendingOrgSchema, signUpSchema } from "@/lib/schemas";
import { cookieOptions } from "@/lib/supabase/cookies";
import { env } from "@/lib/env";
import { getSession, WORKSPACE_COOKIE } from "@/lib/session";
import { supabase } from "@/lib/supabase/server";
import { friendlyError, safePath, type FormState } from "@/lib/util";

export async function signIn(data: FormData): Promise<FormState> {
  const input = loginSchema.safeParse(Object.fromEntries(data));
  if (!input.success) return { fields: fieldErrors(input.error) };
  const { error } = await (await supabase()).auth.signInWithPassword(input.data);
  if (error) {
    if (/too many attempts/i.test(error.message)) return { error: error.message };
    if (error.code === "email_not_confirmed") return { error: "Confirm your email address first. Check your inbox for the link." };
    if (error.status === 429) return { error: "Too many sign-in attempts. Wait a few minutes and try again." };
    if (error.status && error.status < 500) return { error: "That email and password don’t match." };
    return { error: "Sign-in isn’t available right now. Please try again shortly." };
  }
  return { redirectTo: safePath(data.get("next")) };
}

/** Ends the session on this device. The caller decides where to go next. */
export async function endSession(): Promise<void> {
  await (await supabase()).auth.signOut({ scope: "local" });
  (await cookies()).delete(WORKSPACE_COOKIE);
}

export async function signOut(): Promise<void> {
  await endSession();
  redirect("/login");
}

export async function startEnrolment(): Promise<{ factorId: string; qr: string; secret: string } | { error: string }> {
  const session = await getSession();
  if (!session) redirect("/login");
  if (session.factorId) return { error: "An authenticator is already set up. Reload this page to use it." };
  const db = await supabase();
  // Clear half-finished attempts so that starting again always works.
  for (const f of session.user.factors ?? []) if (f.status !== "verified") await db.auth.mfa.unenroll({ factorId: f.id });
  const { data, error } = await db.auth.mfa.enroll({ factorType: "totp", issuer: "CareSync", friendlyName: `Authenticator ${Date.now()}` });
  if (error) return { error: "Couldn’t start setup. Please try again." };
  // Supabase returns raw SVG in the data URL. Its "#" colors would cut the image short, so encode it.
  const svg = data.totp.qr_code.replace(/^data:image\/svg\+xml;utf-8,/, "");
  return { factorId: data.id, qr: `data:image/svg+xml;base64,${Buffer.from(svg).toString("base64")}`, secret: data.totp.secret };
}

export async function verifyCode(data: FormData): Promise<FormState> {
  const input = codeSchema.safeParse(Object.fromEntries(data));
  if (!input.success) return { fields: fieldErrors(input.error) };
  const { error } = await (await supabase()).auth.mfa.challengeAndVerify({ factorId: String(data.get("factorId")), code: input.data.code });
  if (error) return { fields: { code: "That code didn’t work. Wait for a new one and try again." } };
  return { redirectTo: safePath(data.get("next")) };
}

export async function requestReset(data: FormData): Promise<FormState> {
  const input = emailSchema.safeParse(Object.fromEntries(data));
  if (!input.success) return { fields: fieldErrors(input.error) };
  await (await supabase()).auth.resetPasswordForEmail(input.data.email, { redirectTo: `${env().APP_URL}/auth/confirm?next=/reset-password` });
  return { ok: "If that address has an account, a reset link is on its way." }; // same reply either way
}

export async function setPassword(data: FormData): Promise<FormState> {
  const input = passwordSchema.safeParse(Object.fromEntries(data));
  if (!input.success) return { fields: fieldErrors(input.error) };
  const db = await supabase();
  const { error } = await db.auth.updateUser({ password: input.data.password });
  if (error) return error.code === "same_password" ? { fields: { password: "Choose a password you haven’t used here" } } : { error: "Password not changed. Open the reset link again and retry." };
  await db.auth.signOut({ scope: "others" });
  return { redirectTo: "/app" };
}

export async function createOrganisation(data: FormData): Promise<FormState> {
  const input = organisationSchema.safeParse(Object.fromEntries(data));
  if (!input.success) return { fields: fieldErrors(input.error) };
  const error = await makeOrganisation({ ...input.data, facilities: null, beds: null });
  return error ? { error: friendlyError(error) } : { redirectTo: FIRST_VISIT };
}

const FIRST_VISIT = "/mfa?next=/app/onboarding"; // administrators need two-step verification before anything else
const PENDING_EMAIL = "cs_pending_email", INVITE = "cs_invite";

async function makeOrganisation(v: { name: string; org_type: string; state: string; timezone: string; display_name: string; facilities: number | null; beds: number | null }) {
  const { error } = await (await supabase()).rpc("create_organisation", { p_name: v.name, p_org_type: v.org_type, p_state: v.state, p_timezone: v.timezone, p_display_name: v.display_name, p_facilities: v.facilities, p_beds: v.beds });
  return error;
}

async function register(email: string, password: string, meta: object, next: string): Promise<FormState> {
  const { error } = await (await supabase()).auth.signUp({ email, password, options: { data: meta, emailRedirectTo: `${env().APP_URL}/auth/confirm?next=${next}` } });
  if (error && error.code !== "user_already_exists") {
    if (error.code === "weak_password") return { fields: { password: "Choose a stronger password" } };
    if (error.status === 429) return { error: "Too many sign-ups right now. Wait a few minutes and try again." };
    return { error: "We couldn’t create your account. Your entries are still here, so please try again." };
  }
  (await cookies()).set(PENDING_EMAIL, email, { ...cookieOptions, maxAge: 3600 });
  return { redirectTo: "/check-email" }; // the same answer whether or not the address already has an account
}

export async function signUp(data: FormData): Promise<FormState> {
  if (data.get("website")) return { redirectTo: "/check-email" };
  const input = signUpSchema.safeParse(Object.fromEntries(data));
  if (!input.success) return { fields: fieldErrors(input.error) };
  const { email, password, ...signup } = input.data;
  return register(email, password, { name: signup.display_name, signup }, "/app");
}

export async function resendConfirmation(): Promise<FormState> {
  const email = (await cookies()).get(PENDING_EMAIL)?.value;
  if (!email) return { error: "Sign in to continue, or start again." };
  const { error } = await (await supabase()).auth.resend({ type: "signup", email, options: { emailRedirectTo: `${env().APP_URL}/auth/confirm?next=/app` } });
  return error?.status === 429 ? { error: "Wait a minute before asking for another email." } : { ok: "If that address is waiting to be confirmed, a new email is on its way." };
}

/** Runs when someone presses the button on /auth/confirm. A button, because mail scanners open links by themselves. */
export async function confirmLink(data: FormData): Promise<FormState> {
  const db = await supabase();
  const code = data.get("code"), hash = data.get("token_hash"), type = data.get("type");
  const { data: result, error } = code ? await db.auth.exchangeCodeForSession(String(code)) : await db.auth.verifyOtp({ token_hash: String(hash), type: String(type) as EmailOtpType });
  if (error || !result.user) return { redirectTo: "/login?reason=link" };
  (await cookies()).delete(PENDING_EMAIL);
  const next = safePath(data.get("next"));
  if (next !== "/app") return { redirectTo: next };
  const pending = pendingOrgSchema.safeParse(result.user.user_metadata.signup);
  const { data: workspaces } = await db.rpc("my_workspaces");
  if (pending.success && workspaces?.length === 0) return { redirectTo: (await makeOrganisation(pending.data)) ? "/start" : FIRST_VISIT };
  return { redirectTo: next };
}

export async function registerInvited(data: FormData): Promise<FormState> {
  const input = inviteAccountSchema.safeParse(Object.fromEntries(data));
  if (!input.success) return { fields: fieldErrors(input.error) };
  const token = String(data.get("token"));
  const { data: invite } = await (await supabase()).rpc("preview_invitation", { p_token: token }).maybeSingle<{ email: string }>();
  if (!invite) return { error: "This invitation has expired or was replaced. Ask for a new one." };
  (await cookies()).set(INVITE, token, { ...cookieOptions, maxAge: 7 * 86400 });
  return register(invite.email, input.data.password, { name: input.data.display_name, invited: true }, "/invite");
}

export async function joinOrganisation(data: FormData): Promise<FormState> {
  const name = String(data.get("display_name") ?? "").trim();
  if (name.length < 2) return { fields: { display_name: "Enter your name" } };
  const { data: org, error } = await (await supabase()).rpc("accept_invitation", { p_token: String(data.get("token")), p_display_name: name });
  if (error) return { error: friendlyError(error) };
  const jar = await cookies();
  jar.delete(INVITE);
  jar.set(WORKSPACE_COOKIE, org as string, cookieOptions);
  return { redirectTo: "/app" };
}
