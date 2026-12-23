import Link from "next/link";
import { Alert } from "@/components/ui";
import type { Workspace } from "@/lib/session";
import { formatDate } from "@/lib/util";

const DAY = 86_400_000;
const day = (ms: number) => formatDate(new Date(ms).toISOString().slice(0, 10));

/** What the team needs to know about the workspace itself, most serious first. */
export function Banners({ workspace: w, canPay }: { workspace: Workspace; canPay: boolean }) {
  const pay = (label: string) => canPay ? <Link className="font-semibold underline underline-offset-2" href="/app/billing">{label}</Link> : "Ask your administrator about the plan.";
  // eslint-disable-next-line react-hooks/purity -- a server component, rendered fresh for each request
  const now = Date.now();
  const left = w.trial_ends_at ? Math.ceil((Date.parse(w.trial_ends_at) - now) / DAY) : null;
  let message;
  if (w.organisation_status === "suspended") message = <Alert tone="critical">This workspace is read-only while CareSync reviews the account. Every record is still available. <Link className="font-semibold underline underline-offset-2" href="/contact?topic=support">Contact support</Link></Alert>;
  else if (!w.writable) message = <Alert tone="critical">This workspace is read-only because {w.subscription_status === "trialing" ? "the free trial has ended" : w.subscription_status === "past_due" ? "a payment is overdue" : "the plan has ended"}. Every record is still here. {pay("Choose a plan or download your records")}</Alert>;
  else if (w.subscription_status === "past_due") message = <Alert tone="warning">The last payment didn’t go through. The workspace becomes read-only on {day(Date.parse(w.past_due_since!) + 7 * DAY)}. {pay("Update your card")}</Alert>;
  else if (w.subscription_status === "trialing" && left !== null && left <= 7) message = <Alert tone="info">Your free trial ends {left <= 1 ? "within a day" : `in ${left} days`}. {pay("See your plan")}</Alert>;
  return (
    <div className="mb-6 space-y-3 empty:hidden print:hidden">
      {message}
      {w.practice_mode && <Alert tone="warning">Practice mode. Use invented residents only, until your agreement with CareSync is signed.</Alert>}
    </div>
  );
}
