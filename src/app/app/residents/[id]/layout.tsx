import { AlertTriangle } from "lucide-react";
import { ResidentTabs } from "@/components/clinical/tabs";
import { Status } from "@/components/ui";
import { codeStatuses, residentStatuses } from "@/lib/clinical";
import { fullName, openResident } from "@/lib/resident";
import { permissions } from "@/lib/session";
import { age, formatDate } from "@/lib/util";

export default async function ResidentLayout({ children, params }: { children: React.ReactNode; params: Promise<{ id: string }> }) {
  const { resident: r, facility, allergies, open } = await openResident((await params).id);
  const can = await permissions();
  const [tone, status] = residentStatuses[r.status]!;
  const years = age(r.date_of_birth);
  return (
    <>
      <header className="mb-6">
        <div className="flex flex-wrap items-center gap-3"><h1 className="text-2xl">{fullName(r)}</h1><Status tone={tone}>{status}</Status></div>
        <p className="mt-1 text-slate-600">{[r.date_of_birth && `Born ${formatDate(r.date_of_birth)}${years !== null ? `, age ${years}` : ""}`, r.room && `Room ${r.room}`, facility.name].filter(Boolean).join(". ")}</p>
        <dl className="mt-4 grid gap-px overflow-hidden rounded-lg border border-slate-200 bg-slate-200 sm:grid-cols-[2fr_1fr]">
          <div className={allergies.length ? "bg-critical-50 px-4 py-3" : "bg-white px-4 py-3"}><dt className="text-sm text-slate-700">Allergies</dt>
            <dd className={allergies.length ? "flex gap-2 font-semibold text-critical" : "font-medium text-navy-900"}>{allergies.length ? <><AlertTriangle size={18} className="mt-0.5 shrink-0" aria-hidden />{allergies.map((a) => a.substance + (a.severity === "severe" ? " (severe)" : "")).join(", ")}</> : r.no_known_allergies ? "No known allergies" : "Not recorded yet. Ask before giving anything new."}</dd></div>
          <div className="bg-white px-4 py-3"><dt className="text-sm text-slate-700">Code status</dt><dd className="font-semibold text-navy-900">{codeStatuses[r.code_status as keyof typeof codeStatuses]}{r.polst_on_file && <span className="font-normal">, POLST on file</span>}</dd></div>
          {r.care_instructions && <div className="bg-white px-4 py-3 sm:col-span-2"><dt className="text-sm text-slate-700">Key care instructions</dt><dd className="whitespace-pre-wrap text-navy-900">{r.care_instructions}</dd></div>}
        </dl>
        {!open && <p className="mt-3 text-slate-600">This record was closed on {formatDate(r.discharged_on)}. It can be read but not changed.</p>}
      </header>
      <ResidentTabs id={r.id} extra={([["care", "Care", "resident.read"], ["medications", "Medications", "resident.read"], ["documents", "Documents", "resident.read"], ["family", "Family", "family.share"]] as const).filter((x) => can.has(x[2])).map(([k, label]) => [k, label])} />
      {children}
    </>
  );
}
