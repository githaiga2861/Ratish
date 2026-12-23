import "server-only";
import { cookies } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { paddleEnv } from "./env";
import { cache } from "react";
import { supabase } from "./supabase/server";

export const WORKSPACE_COOKIE = "cs_workspace";

export interface Workspace {
  organisation_id: string;
  organisation_name: string;
  role_id: string;
  role_key: string;
  role_name: string;
  requires_mfa: boolean;
  idle_timeout_minutes: number;
  is_demo: boolean;
  writable: boolean;
  practice_mode: boolean;
  organisation_status: "active" | "suspended";
  subscription_status: "trialing" | "active" | "past_due" | "paused" | "canceled";
  trial_ends_at: string | null;
  past_due_since: string | null;
}

export const getSession = cache(async () => {
  const db = await supabase();
  const { data } = await db.auth.getUser(); // checked with the auth server on every request
  if (!data.user) return null;
  const { data: s } = await db.auth.getSession();
  const payload = s.session?.access_token.split(".")[1];
  const aal: unknown = payload ? JSON.parse(Buffer.from(payload, "base64url").toString()).aal : null;
  const factor = data.user.factors?.find((f) => f.factor_type === "totp" && f.status === "verified");
  return { user: data.user, aal2: aal === "aal2", factorId: factor?.id ?? null };
});

/** Signed in, and past the second factor if they have one. */
export async function requireUser(next = "/app") {
  const session = await getSession();
  if (!session) redirect("/login");
  if (session.factorId && !session.aal2) redirect(`/mfa?next=${encodeURIComponent(next)}`);
  return session;
}

export const requireWorkspace = cache(async () => {
  const session = await requireUser();
  const db = await supabase();
  const { data, error } = await db.rpc("my_workspaces");
  if (error) throw new Error("Could not load your workspaces", { cause: error });
  const workspaces = data as Workspace[];
  if (workspaces.length === 0) redirect((await platformAccess()).needsMfa ? "/platform" : "/start");
  const chosen = (await cookies()).get(WORKSPACE_COOKIE)?.value;
  const workspace = workspaces.find((w) => w.organisation_id === chosen) ?? workspaces[0]!;
  if (workspace.requires_mfa && !session.aal2) redirect("/mfa?next=/app");
  return { session, workspace, workspaces, db };
});

export const platformAccess = cache(async () => {
  const db = await supabase();
  const { data } = await db.rpc("is_platform_admin").single<{ is_admin: boolean; needs_mfa: boolean }>();
  return { isAdmin: data?.is_admin ?? false, needsMfa: data?.needs_mfa ?? false };
});

/** Pages and layouts render side by side, so every Super Admin page calls this itself. */
export const requirePlatformAdmin = cache(async () => {
  await requireUser("/platform");
  const access = await platformAccess();
  if (!access.needsMfa) notFound();
  if (!access.isAdmin) redirect("/mfa?next=/platform");
});

/** What the person may do somewhere in this workspace. For showing and hiding only: the database makes the decision. */
export const permissions = cache(async () => {
  const { db, workspace } = await requireWorkspace();
  const { data } = await db.from("role_permissions").select("permission_key").eq("role_id", workspace.role_id);
  return new Set((data ?? []).map((p) => p.permission_key as string));
});

/** Once payments are switched on, a new organization adds a payment method before its trial starts. */
export async function requirePaymentMethod() {
  const { db, workspace } = await requireWorkspace();
  if (workspace.role_key !== "org_admin" || workspace.is_demo || workspace.subscription_status !== "trialing" || !paddleEnv()) return;
  const { data } = await db.from("subscriptions").select("paddle_subscription_id").eq("organisation_id", workspace.organisation_id).maybeSingle<{ paddle_subscription_id: string | null }>();
  if (data && !data.paddle_subscription_id) redirect("/app/billing");
}
