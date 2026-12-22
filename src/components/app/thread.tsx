import { AutoForm } from "@/components/ui/auto-form";
import { Status } from "@/components/ui";
import { formatTime } from "@/lib/util";
import { load, must } from "@/server/load";
import { MarkRead } from "./mark-read";
import { None } from "./kit";
/** One conversation: a home's team, or one resident's family. */
export async function Thread({ facility, resident, timezone }: { facility: string; resident: string | null; timezone: string }) {
  const { db, session, write, org } = await load(), q = db.from("messages").select("*").eq("organisation_id", org).eq("facility_id", facility), rows = must(await (resident ? q.eq("resident_id", resident) : q.is("resident_id", null)).order("created_at", { ascending: false }).limit(100));
  const oldest = rows.at(-1)?.created_at as string | undefined, reads = oldest ? must(await db.from("message_reads").select("message_id, reader_name").eq("organisation_id", org).gt("read_at", oldest).limit(1000)) : [];
  return (<><MarkRead facility={facility} resident={resident} />
    {write && <AutoForm op="message.send" submit="Send" hidden={{ facility_id: facility, resident_id: resident }} fields={[{ name: "body", label: "Message", type: "area", required: true }, { name: "urgent", label: "Urgent", type: "check" }]} />}
    <ul className="mt-6 space-y-3">{rows.map((m) => { const mine = m.author_id === session.user.id, seen = reads.filter((x) => x.message_id === m.id).map((x) => x.reader_name); return <li key={m.id} className={mine ? "ml-auto max-w-xl rounded-lg bg-blue-50 p-4" : "max-w-xl rounded-lg bg-slate-50 p-4"}><p className="flex flex-wrap items-center gap-2 text-sm text-slate-600">{mine ? "You" : m.author_name}, {formatTime(m.created_at, timezone)}{m.urgent && <Status tone="critical">Urgent</Status>}</p><p className="mt-1 whitespace-pre-wrap break-words text-navy-900">{m.body}</p>{mine && <p className="mt-1 text-sm text-slate-600">{seen.length ? `Read by ${seen.join(", ")}` : "Not read yet"}</p>}</li>; })}</ul>{rows.length === 0 && <div className="mt-6"><None>No messages yet.</None></div>}</>);
}
