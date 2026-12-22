import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { A } from "@/components/app/kit";
import { PrintButton } from "@/components/clinical/print-button";
import { formatTime } from "@/lib/util";
import { load, residentNames } from "@/server/load";
export const metadata: Metadata = { title: "Completed form" };
export default async function Entry({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params, { db, places } = await load(); if (!/^[0-9a-f-]{36}$/.test(id)) notFound();
  const { data: e } = await db.from("form_entries").select("*").eq("id", id).maybeSingle(); if (!e) notFound();
  const { data: f } = await db.from("form_templates").select("title").eq("id", e.template_id).maybeSingle(), home = places.find((p) => p.id === e.facility_id), who = e.resident_id && (await residentNames()).find((r) => r.id === e.resident_id)?.name;
  return (<><div className="mb-6 flex items-center gap-4 print:hidden"><A href="/app/forms">Back</A><PrintButton /></div><h1 className="text-2xl">{f?.title}</h1><p>{[who, home?.name].filter(Boolean).join(", ")}</p>
    <dl className="mt-6 divide-y divide-slate-200 border-y border-slate-200">{(e.answers as { question: string; answer: string }[]).map((a) => <div key={a.question} className="grid gap-1 py-3 sm:grid-cols-2"><dt>{a.question}</dt><dd className="whitespace-pre-wrap font-medium text-navy-900">{a.answer || "Not answered"}</dd></div>)}</dl>
    <p className="mt-4">Signed by {e.signer_name}. Saved by {e.author_name}, {formatTime(e.created_at, home?.timezone ?? "America/Los_Angeles")}.</p></>);
}
