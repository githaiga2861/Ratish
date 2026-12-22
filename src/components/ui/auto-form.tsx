"use client";
import { useState } from "react";
import { runOp } from "@/app/app/run-op";
import type { OpName } from "@/server/ops";
import { Alert, Choice, Field } from ".";
import { ActionForm } from "./action-form";

export interface F {
  name: string; label: string;
  type?: "text" | "area" | "select" | "choice" | "checks" | "check" | "date" | "time" | "datetime-local" | "number" | "money" | "file" | "tel" | "email";
  options?: Record<string, string>; value?: string | number | boolean | string[] | null; required?: boolean; hint?: string; half?: boolean; accept?: string;
  when?: [field: string, ...values: string[]]; // show only while another field has one of these values
}
/** A refusal must never be silent, even when it is about something this form isn't showing. */
const hiddenErrors = (e: Record<string, string>, shown: F[]) => Object.entries(e).filter(([k]) => !shown.some((f) => f.name === k)).map(([, x]) => x);
/** A form described as data. Every one shares the same saving, error and unsaved-changes behavior. */
export function AutoForm({ op, fields = [], hidden = {}, submit, variant, keep = false, note }: { op: OpName; fields?: F[]; hidden?: Record<string, string | null | undefined>; submit: string; variant?: "primary" | "secondary" | "danger"; keep?: boolean; note?: string }) {
  const first = Object.fromEntries(fields.map((f) => [f.name, f.type === "check" ? (f.value ? "on" : "") : String(f.value ?? (f.options && f.required && f.type !== "choice" ? Object.keys(f.options)[0] : "") ?? "")]));
  const [now, setNow] = useState<Record<string, string>>(first);
  const watched = new Set(fields.flatMap((f) => (f.when ? [f.when[0]] : [])));
  const draw = (f: F, e: Record<string, string>) => {
    const common = { label: f.label, name: f.name, required: f.required, hint: f.hint, error: e[f.name] };
    if (f.type === "choice") return <Choice key={f.name} label={f.label} name={f.name} options={f.options!} defaultValue={f.value as string} error={e[f.name]} />;
    if (f.type === "check") return <div key={f.name}><label className="flex min-h-11 items-center gap-2.5"><input type="checkbox" name={f.name} defaultChecked={!!f.value} className="size-5 shrink-0 accent-blue-500" />{f.label}</label>{e[f.name] && <p className="text-sm font-medium text-critical">{e[f.name]}</p>}</div>;
    if (f.type === "checks") return <fieldset key={f.name}><legend className="mb-1 text-sm font-medium text-navy-900">{f.label}</legend><div className="flex flex-wrap gap-x-5">{Object.entries(f.options!).map(([k, t]) => <label key={k} className="flex min-h-10 items-center gap-2"><input type="checkbox" name={f.name} value={k} defaultChecked={(f.value as string[] | undefined)?.includes(k)} />{t}</label>)}</div>{f.hint && <p className="text-sm text-slate-500">{f.hint}</p>}{e[f.name] && <p className="text-sm font-medium text-critical">{e[f.name]}</p>}</fieldset>;
    if (f.type === "area") return <Field key={f.name} {...common} rows={4} maxLength={10000} defaultValue={f.value as string} />;
    if (f.options) return <Field key={f.name} {...common} options={f.required ? f.options : { "": "None", ...f.options }} defaultValue={f.value as string} />;
    return <Field key={f.name} {...common} type={f.type === "number" || f.type === "money" ? "text" : f.type} inputMode={f.type === "number" || f.type === "money" ? "decimal" : undefined} accept={f.accept} defaultValue={(f.value as string | number | null) ?? undefined} />;
  };
  return (
    <div onChange={(e) => { const t: EventTarget = e.target; if ((t instanceof HTMLSelectElement || t instanceof HTMLInputElement) && watched.has(t.name)) setNow({ ...now, [t.name]: t.type === "checkbox" ? ((t as HTMLInputElement).checked ? "on" : "") : t.value }); }} onReset={() => setNow(first)}>
      <ActionForm closes action={runOp.bind(null, op)} submit={submit} variant={variant} resetOnSuccess={!keep && fields.length > 0} guard={fields.length > 0}>{(e) => {
        const shown = fields.filter((f) => !f.when || f.when.slice(1).includes(now[f.when[0]] ?? ""));
        const out: React.ReactNode[] = [];
        for (let i = 0; i < shown.length; i++) {
          if (shown[i]!.half && shown[i + 1]?.half) { out.push(<div key={shown[i]!.name} className="grid gap-5 sm:grid-cols-2">{draw(shown[i]!, e)}{draw(shown[i + 1]!, e)}</div>); i++; }
          else out.push(draw(shown[i]!, e));
        }
        return <>{Object.entries(hidden).map(([k, v]) => <input key={k} type="hidden" name={k} value={v ?? ""} />)}{hiddenErrors(e, shown).map((x) => <Alert key={x} tone="critical">{x}</Alert>)}{note && <p className="rounded-md bg-blue-50 px-3.5 py-3 text-sm text-navy-700">{note}</p>}{out}</>;
      }}</ActionForm>
    </div>
  );
}
