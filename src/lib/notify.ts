import "server-only";
import type { requireWorkspace } from "./session";
import { appUrl } from "./app-url";
import { sendEmail } from "./email";

/** Tells the people who review alerts that one is waiting. The email never says who or what it is about. */
export async function notifyReviewers(ctx: Pick<Awaited<ReturnType<typeof requireWorkspace>>, "db" | "workspace">, facility: string): Promise<void> {
  const { data } = await ctx.db.rpc("reviewer_emails", { p_org: ctx.workspace.organisation_id, p_facility: facility });
  const to = ((data ?? []) as { email: string }[]).map((e) => e.email);
  if (to.length) await sendEmail(to, "An alert needs your review", [`Something was recorded at ${ctx.workspace.organisation_name} that needs review. Sign in to read it.`], { label: "Open alerts", url: `${appUrl()}/app/alerts` });
}
