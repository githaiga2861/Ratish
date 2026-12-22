import { timingSafeEqual } from "node:crypto";
import { sendEmail } from "@/lib/email";
import { emailEnv, env } from "@/lib/env";
import { serviceRpc } from "@/lib/supabase/service";

type Due = { organisation_id: string; organisation_name: string; day: number; days_left: number; emails: string[] };

/** Runs once a day (see vercel.json). Emails administrators on days 23, 27 and 30 of the trial. */
export async function GET(request: Request) {
  const given = Buffer.from(request.headers.get("authorization") ?? ""), want = Buffer.from(`Bearer ${process.env.CRON_SECRET}`);
  if (!process.env.CRON_SECRET || given.length !== want.length || !timingSafeEqual(given, want)) return new Response("Not allowed", { status: 401 });
  if (!emailEnv()) return new Response("Email is not set up", { status: 503 }); // nothing is claimed, so nothing is lost
  let sent = 0;
  const due = await serviceRpc<Due[]>("claim_trial_reminders");
  for (const d of due) {
    const over = d.days_left === 0;
    const ok = d.emails.length > 0 && await sendEmail(d.emails, over ? "Your CareSync trial has ended" : `Your CareSync trial ends in ${d.days_left} ${d.days_left === 1 ? "day" : "days"}`,
      [`This is about the ${d.organisation_name} workspace.`, over ? "The workspace is now read-only. Everything you recorded is still there, and you can download it at any time." : "Choose a plan to keep adding and changing records. If you don’t, the workspace becomes read-only and nothing is deleted."],
      { label: "Choose a plan", url: `${env().APP_URL}/app/billing` });
    if (ok) sent++;
    else await serviceRpc("release_trial_reminder", { p_org: d.organisation_id, p_day: d.day }); // tried again tomorrow
  }
  return Response.json({ due: due.length, sent });
}
