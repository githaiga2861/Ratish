"use client";
import clsx from "clsx";
import { useRef, useState } from "react";
import { Button, Status, type Tone } from "@/components/ui";

const flags: Record<string, { tone: Tone; result: string }> = {
  Routine: { tone: "neutral", result: "Saved to the timeline. Nobody is interrupted." },
  Concern: { tone: "warning", result: "Saved, and added to the next shift’s handover." },
  Critical: { tone: "critical", result: "Saved, and sent to the nurse and administrator until someone responds." },
};
function NoteDemo() {
  const [text, setText] = useState("Unsteady walking back from lunch. Sat down for ten minutes, then steady.");
  const [flag, setFlag] = useState("Concern");
  const [saved, setSaved] = useState<{ text: string; flag: string }[]>([]);
  return (
    <div className="grid gap-8 md:grid-cols-2">
      <div className="space-y-4">
        <div><label htmlFor="note" className="mb-1.5 block font-medium text-navy-900">Note for Rosa L., day shift</label><textarea id="note" rows={4} maxLength={240} value={text} onChange={(e) => setText(e.target.value)} className="w-full rounded-md border border-slate-300 p-3 text-navy-900" /></div>
        <fieldset><legend className="mb-1.5 font-medium text-navy-900">How important is it?</legend><div className="flex flex-wrap gap-2">{Object.keys(flags).map((f) => <label key={f} className={clsx("flex min-h-11 cursor-pointer items-center gap-2 rounded-md border px-3", flag === f ? "border-blue-500 bg-blue-50 text-navy-900" : "border-slate-300")}><input type="radio" name="flag" checked={flag === f} onChange={() => setFlag(f)} />{f}</label>)}</div></fieldset>
        <Button disabled={!text.trim()} onClick={() => { setSaved([{ text: text.trim(), flag }, ...saved].slice(0, 3)); setText(""); }}>Save note</Button>
      </div>
      <div aria-live="polite"><p className="mb-2 font-medium text-navy-900">Rosa’s timeline today</p>
        {saved.length === 0 ? <p className="text-slate-600">Save the note to see where it goes. Staff can add as many notes as the shift needs.</p> : <ul className="space-y-3">{saved.map((s, i) => <li key={saved.length - i} className="rounded-xl border border-slate-200 p-4"><Status tone={flags[s.flag]!.tone}>{s.flag}</Status><p className="mt-1.5 break-words text-navy-900">{s.text}</p><p className="text-sm text-slate-600">{flags[s.flag]!.result}</p></li>)}</ul>}
      </div>
    </div>
  );
}

const gaps = [["Food handler card, Sam K.", "Expired Dec 12", "Add renewal"], ["Care plan, Rosa L.", "Waiting for her signature", "Record signature"], ["Partial evacuation drill", "Due Jan 4", "Log drill"]] as const;
function ComplianceDemo() {
  const [done, setDone] = useState<string[]>([]);
  return (
    <div>
      <p className="mb-4 text-center font-display text-xl font-semibold text-navy-900" aria-live="polite">{done.length === gaps.length ? "Cedar Grove House has no open gaps" : `Cedar Grove House has ${gaps.length - done.length} open ${gaps.length - done.length === 1 ? "gap" : "gaps"}`}</p>
      <ul className="space-y-3">{gaps.map(([name, why, act]) => <li key={name} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 p-4"><span><span className="block font-medium text-navy-900">{name}</span><span className="text-slate-600">{done.includes(name) ? "Resolved today by Dana W." : why}</span></span>{done.includes(name) ? <Status tone="success">Complete</Status> : <Button variant="secondary" onClick={() => setDone([...done, name])}>{act}</Button>}</li>)}</ul>
      <p className="mt-4 text-center text-slate-600">Each fix is saved with a name and time, ready for an inspector.</p>
    </div>
  );
}

const tasks = ["Help with morning shower", "Walk to the garden", "Record fluids at lunch"];
function ChecklistDemo() {
  const [state, setState] = useState<Record<string, string>>({});
  const [asking, setAsking] = useState<string>();
  return (
    <div className="mx-auto max-w-md text-[1.0625rem]">
      <p className="mb-3 text-center font-display text-xl font-semibold text-navy-900">Walter F., this morning</p>
      <ul className="space-y-2">{tasks.map((t) => <li key={t} className="rounded-lg border border-slate-200 p-3"><p className="mb-2 font-medium text-navy-900">{t}</p>
        {state[t] ? <Status tone={state[t] === "Done" ? "success" : "warning"}>{state[t] === "Done" ? "Done" : `Not done: ${state[t]}`}</Status>
          : asking === t ? <div className="flex flex-wrap gap-2" role="group" aria-label="Reason">{["Resident declined", "Not enough time"].map((r) => <Button key={r} variant="secondary" className="!min-h-12" onClick={() => setState({ ...state, [t]: r.toLowerCase() })}>{r}</Button>)}</div>
          : <div className="flex gap-2"><Button className="!min-h-12 flex-1" onClick={() => setState({ ...state, [t]: "Done" })}>Done</Button><Button variant="secondary" className="!min-h-12 flex-1" onClick={() => setAsking(t)}>Not done</Button></div>}
      </li>)}</ul>
    </div>
  );
}

const tabs = [["Write a note", NoteDemo], ["Close a compliance gap", ComplianceDemo], ["Finish a checklist", ChecklistDemo]] as const;
export function TabDemos() {
  const [active, setActive] = useState(0);
  const refs = useRef<(HTMLButtonElement | null)[]>([]);
  const Demo = tabs[active]![1];
  return (
    <div className="overflow-hidden rounded-3xl border border-slate-300 bg-white shadow-2xl shadow-navy-900/15">
      <div role="tablist" aria-label="Try it" className="flex flex-col border-b border-slate-200 sm:flex-row sm:justify-center sm:px-3" onKeyDown={(e) => {
        const d = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0;
        if (!d) return;
        const n = (active + d + tabs.length) % tabs.length;
        setActive(n); refs.current[n]?.focus();
      }}>{tabs.map(([name], i) => <button key={name} ref={(el) => { refs.current[i] = el; }} type="button" role="tab" id={`tab-${i}`} aria-selected={active === i} aria-controls="demo-panel" tabIndex={active === i ? 0 : -1} onClick={() => setActive(i)} className={clsx("min-h-12 border-l-4 px-4 text-left font-semibold sm:border-b-2 sm:border-l-0", active === i ? "border-blue-500 text-navy-900" : "border-transparent text-slate-600 hover:text-navy-900")}>{name}</button>)}</div>
      <div id="demo-panel" role="tabpanel" aria-labelledby={`tab-${active}`} className="min-h-[24rem] p-5 sm:p-8"><Demo /></div>
    </div>
  );
}
