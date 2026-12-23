"use client";
import clsx from "clsx";
import { Check, X } from "lucide-react";
import { useState } from "react";
import { Button, Status } from "@/components/ui";

const doses = [
  { id: "w", who: "Walter F.", room: "Room 1", drug: "Lisinopril 10 mg", how: "1 tablet by mouth", at: "8:02 AM" },
  { id: "r", who: "Rosa L.", room: "Room 2", drug: "Metformin 500 mg", how: "1 tablet with food", at: "8:06 AM" },
  { id: "j", who: "June A.", room: "Room 4", drug: "Levothyroxine 50 mcg", how: "1 tablet by mouth", at: "8:09 AM" },
];
const reasons = ["Nausea", "Asleep", "Declined"];
type Outcome = "Given" | string;

/** The idea of the product in one interaction: what the caregiver records on the left is what the office sees on the right. */
export function ShiftDemo() {
  const [log, setLog] = useState<{ id: string; outcome: Outcome }[]>([]);
  const [refusing, setRefusing] = useState(false);
  const current = doses[log.length];
  const record = (outcome: Outcome) => { setLog([...log, { id: current!.id, outcome }]); setRefusing(false); };
  const refused = log.filter((l) => l.outcome !== "Given");
  return (
    <div className="grid overflow-hidden rounded-3xl border border-slate-300 bg-white shadow-2xl shadow-navy-900/15 lg:grid-cols-[22rem_1fr]">
      <section aria-labelledby="demo-care" className="bg-navy-900 p-5 sm:p-6">
        <h3 id="demo-care" className="mb-4 text-center !text-base !font-medium text-slate-200">Caregiver’s phone</h3>
        <div className="flex min-h-[21rem] flex-col rounded-lg bg-white p-5 text-center text-[1.0625rem]">
          {current ? (<>
            <p className="text-sm text-slate-600">8:00 AM med pass, {log.length + 1} of {doses.length}</p>
            <p className="mt-3 font-display text-2xl font-semibold text-navy-900">{current.who}</p>
            <p className="text-slate-600">{current.room}</p>
            <p className="mt-4 font-semibold text-navy-900">{current.drug}</p><p>{current.how}</p>
            <div className="mt-auto pt-5">
              {refusing ? (
                <fieldset><legend className="mb-2 font-medium text-navy-900">Why was it refused?</legend><div className="grid grid-cols-3 gap-2">{reasons.map((r) => <Button key={r} variant="secondary" className="!min-h-12 !px-1" onClick={() => record(r)}>{r}</Button>)}</div></fieldset>
              ) : (
                <div className="grid grid-cols-2 gap-2"><Button className="!min-h-12 !text-base" onClick={() => record("Given")}><Check size={18} aria-hidden />Given</Button><Button variant="secondary" className="!min-h-12 !text-base" onClick={() => setRefusing(true)}><X size={18} aria-hidden />Refused</Button></div>
              )}
            </div>
          </>) : (
            <div className="m-auto text-center"><p className="font-display text-xl font-semibold text-navy-900">Med pass complete</p><p className="mb-5 mt-1">The office already knows.</p><Button variant="secondary" onClick={() => setLog([])}>Start again</Button></div>
          )}
        </div>
      </section>
      <section aria-labelledby="demo-office" className="p-5 sm:p-6">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2"><h3 id="demo-office" className="!text-base !font-medium text-slate-700">Administrator’s screen</h3><Status tone="info">Demo data</Status></div>
        <dl className="grid grid-cols-3 gap-3 text-center">
          {[["Recorded", `${log.length} of ${doses.length}`], ["Refused", String(refused.length)], ["Still due", String(doses.length - log.length)]].map(([k, v]) => <div key={k} className="rounded-xl border border-slate-200 bg-slate-50 px-2 py-3"><dt className="text-sm text-slate-600">{k}</dt><dd className="font-display text-2xl font-semibold tabular-nums text-navy-900">{v}</dd></div>)}
        </dl>
        <ul className="mt-3 space-y-3" aria-live="polite">
          {doses.map((d) => {
            const done = log.find((l) => l.id === d.id);
            return (
              <li key={d.id} className={clsx("flex flex-wrap items-center justify-between gap-x-4 gap-y-1 rounded-xl border border-slate-200 px-4 py-3 transition-colors", done && "text-navy-900")}>
                <span><span className="font-medium text-navy-900">{d.who}</span> <span className="text-slate-600">{d.drug}</span></span>
                <span className="flex items-center gap-3">{done && <span className="text-sm text-slate-600">Lena O., {d.at}</span>}{!done ? <Status tone="neutral">Due 8:00 AM</Status> : done.outcome === "Given" ? <Status tone="success">Given</Status> : <Status tone="warning">Refused, {done.outcome.toLowerCase()}</Status>}</span>
              </li>
            );
          })}
        </ul>
        <div className="mt-3 min-h-[4.5rem] rounded-xl text-center bg-slate-50 px-4 py-3 text-[0.9375rem]" aria-live="polite">
          {refused.length > 0 ? <><strong className="font-semibold text-navy-900">Sent to the nurse:</strong> {refused.map((r) => `${doses.find((d) => d.id === r.id)!.who} refused (${r.outcome.toLowerCase()})`).join(", ")}. It is also in tonight’s handover.</>
            : log.length === doses.length ? "Every dose was given and recorded. Nothing to follow up."
            : "Record a dose on the phone and watch it arrive here."}
        </div>
      </section>
    </div>
  );
}
