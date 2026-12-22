"use client";
import { ArrowDown, ArrowUp, X } from "lucide-react";
import { useState } from "react";
import { runOp } from "@/app/app/run-op";
import { Button, Choice, Field } from "@/components/ui";
import { ActionForm } from "@/components/ui/action-form";
import { answerTypes } from "@/lib/labels";
interface Q { key: number; label: string; type: string; required: boolean; choices: string }
const blank = (key: number): Q => ({ key, label: "", type: "text", required: true, choices: "" });
export function FormBuilder() {
  const [qs, set] = useState<Q[]>([blank(1)]);
  const change = (key: number, more: Partial<Q>) => set(qs.map((q) => (q.key === key ? { ...q, ...more } : q)));
  const move = (i: number, by: number) => { const next = [...qs], [q] = next.splice(i, 1); next.splice(i + by, 0, q!); set(next); };
  const icon = "grid size-11 place-items-center rounded-md border border-slate-300 disabled:opacity-40";
  return <div className="max-w-2xl"><ActionForm action={runOp.bind(null, "form.add")} submit="Publish form">{(e) => <>
    <Field label="Form title" name="title" required error={e.title} /><Choice label="What is it about?" name="about" options={{ facility: "The home", resident: "One resident" }} defaultValue="facility" error={e.about} />
    <input type="hidden" name="questions" value={JSON.stringify(qs)} />
    <ol className="space-y-4">{qs.map((q, i) => <li key={q.key} className="rounded-lg border border-slate-200 p-4"><div className="space-y-4">
      <Field mark={false} label={`Question ${i + 1}`} name={`q${q.key}`} value={q.label} onChange={(x: { target: { value: string } }) => change(q.key, { label: x.target.value })} />
      <Field mark={false} label={`Answer to question ${i + 1}`} name={`t${q.key}`} options={answerTypes} value={q.type} onChange={(x: { target: { value: string } }) => change(q.key, { type: x.target.value })} />
      {q.type === "select" && <Field mark={false} label={`Choices for question ${i + 1}`} name={`c${q.key}`} hint="Separate them with commas." value={q.choices} onChange={(x: { target: { value: string } }) => change(q.key, { choices: x.target.value })} />}
      <div className="flex flex-wrap items-center gap-2"><label className="mr-auto flex min-h-11 items-center gap-2"><input type="checkbox" checked={q.required} onChange={(x) => change(q.key, { required: x.target.checked })} />Must be answered</label><button type="button" className={icon} aria-label={`Move question ${i + 1} up`} disabled={i === 0} onClick={() => move(i, -1)}><ArrowUp size={18} /></button><button type="button" className={icon} aria-label={`Move question ${i + 1} down`} disabled={i === qs.length - 1} onClick={() => move(i, 1)}><ArrowDown size={18} /></button><button type="button" className={icon} aria-label={`Remove question ${i + 1}`} disabled={qs.length === 1} onClick={() => set(qs.filter((x) => x.key !== q.key))}><X size={18} /></button></div></div></li>)}</ol>
    {e.questions && <p className="font-medium text-critical">{e.questions}</p>}<Button variant="secondary" onClick={() => set([...qs, blank(Math.max(...qs.map((q) => q.key)) + 1)])}>Add a question</Button></>}</ActionForm></div>;
}
