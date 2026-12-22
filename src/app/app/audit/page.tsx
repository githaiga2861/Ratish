import type { Metadata } from "next";
import Link from "next/link";
import { Button, EmptyState, PageHeader, Table } from "@/components/ui";
import { requireWorkspace } from "@/lib/session";
import { formatTime } from "@/lib/util";
import { describe, tableNames } from "./describe";

export const metadata: Metadata = { title: "Audit log" };
const PAGE = 50;
type Entry = { id: number; occurred_at: string; actor_id: string | null; action: string; table_name: string; before: Record<string, unknown> | null; after: Record<string, unknown> | null; ip: string | null };

/** Field names only. The values stay in the log and never reach the browser. */
function changed(e: Entry): string {
  if (e.action === "platform") return String(e.after?.reason ?? "");
  if (e.action !== "update" || !e.before || !e.after) return "";
  return Object.keys(e.after).filter((k) => k !== "updated_at" && JSON.stringify(e.after![k]) !== JSON.stringify(e.before![k])).map((k) => k.replaceAll("_", " ")).join(", ");
}

export default async function Audit({ searchParams }: { searchParams: Promise<{ type?: string; before?: string }> }) {
  const { type, before } = await searchParams;
  const { db, workspace } = await requireWorkspace();
  const org = workspace.organisation_id;
  let query = db.from("audit_log").select("id, occurred_at, actor_id, action, table_name, before, after, ip").eq("organisation_id", org).order("id", { ascending: false }).limit(PAGE + 1);
  const filter = type && type in tableNames ? type : "";
  if (filter) query = query.eq("table_name", filter);
  if (before && /^\d{1,18}$/.test(before)) query = query.lt("id", before);
  const [log, people, home] = await Promise.all([query, db.from("memberships").select("user_id, display_name").eq("organisation_id", org), db.from("organisations").select("timezone").eq("id", org).single<{ timezone: string }>()]);
  if (log.error || home.error) throw new Error("Audit query failed");
  const rows = log.data.slice(0, PAGE) as Entry[];
  const who = new Map((people.data ?? []).map((p) => [p.user_id, p.display_name as string]));
  return (
    <>
      <PageHeader title="Audit log" description="Who opened or changed what, and when. Entries can’t be edited or removed." />
      <form className="mb-4 flex flex-wrap items-end gap-3">
        <div><label htmlFor="type" className="mb-1.5 block text-sm font-medium text-navy-900">Show</label>
          <select id="type" name="type" defaultValue={filter} className="min-h-10 rounded-md border border-slate-300 bg-white px-3 text-sm"><option value="">Everything</option>{Object.entries(tableNames).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></div>
        <Button type="submit" variant="secondary">Apply</Button>
      </form>
      {rows.length === 0 ? <EmptyState title="Nothing here yet">Activity shows up as soon as someone opens or changes a record.</EmptyState> : (
        <Table label="Audit log" head={["Event", "By", "Fields or reason", "When", "IP address"]}>
          {rows.map((e) => <tr key={e.id}><td>{describe(e.action, e.table_name)}</td><td>{e.action === "platform" ? "CareSync staff" : e.actor_id ? who.get(e.actor_id) ?? "Someone outside this workspace" : "System"}</td><td>{changed(e) || "None"}</td><td className="whitespace-nowrap">{formatTime(e.occurred_at, home.data.timezone)}</td><td>{e.ip || "Not recorded"}</td></tr>)}
        </Table>
      )}
      {log.data.length > PAGE && <p className="mt-4"><Link className="font-medium text-blue-600 underline underline-offset-2" href={`/app/audit?${new URLSearchParams({ ...(filter && { type: filter }), before: String(rows.at(-1)!.id) })}`}>Older entries</Link></p>}
    </>
  );
}
