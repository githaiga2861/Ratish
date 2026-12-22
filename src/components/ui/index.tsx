import clsx from "clsx";
import { AlertTriangle, CheckCircle2, CircleSlash, Info, OctagonAlert, type LucideIcon } from "lucide-react";
import { useId, type ChangeEventHandler, type ComponentProps, type ReactNode } from "react";

const buttonStyles = {
  primary: "bg-blue-500 text-white hover:bg-blue-600",
  secondary: "border border-slate-300 bg-white text-navy-900 hover:bg-slate-50",
  danger: "bg-critical text-white hover:bg-[#a82626]",
  quiet: "text-navy-900 hover:bg-slate-100",
};
export function Button({ variant = "primary", className, type = "button", ...props }: ComponentProps<"button"> & { variant?: keyof typeof buttonStyles }) {
  return <button type={type} className={clsx("inline-flex min-h-10 items-center justify-center gap-2 rounded-md px-4 text-sm font-semibold transition-colors disabled:opacity-60 [&_svg]:shrink-0", buttonStyles[variant], className)} {...props} />;
}

const control = "block min-h-10 w-full rounded-md border bg-white px-3 text-[0.9375rem] text-navy-900 placeholder:text-slate-500";
export function Field({ label, name, error, hint, options, rows, mark = true, ...props }: Omit<ComponentProps<"input">, "name"> & {
  label: string; name: string; error?: string; hint?: string; options?: Record<string, string>; rows?: number; mark?: boolean;
}) {
  const id = useId(); // several forms on one page can share field names
  const describedBy = clsx(hint && `${id}-hint`, error && `${id}-error`) || undefined;
  const shared = { id, name, "aria-invalid": error ? true : undefined, "aria-describedby": describedBy, className: clsx(control, error ? "border-critical" : "border-slate-300") };
  return (
    <div>
      <label htmlFor={id} className="mb-1.5 block text-sm font-medium text-navy-900">
        {label}{mark && !props.required && <span className="font-normal text-slate-500"> (optional)</span>}
      </label>
      {options ? (
        <select {...shared} required={props.required} {...(props.value === undefined ? { defaultValue: props.defaultValue } : { value: props.value })} onChange={props.onChange as unknown as ChangeEventHandler<HTMLSelectElement>}>
          {Object.entries(options).map(([value, text]) => <option key={value} value={value}>{text}</option>)}
        </select>
      ) : rows ? <textarea {...shared} rows={rows} required={props.required} maxLength={props.maxLength} defaultValue={props.defaultValue} className={`${shared.className} py-2.5`} /> : <input {...props} {...shared} />}
      {hint && <p id={`${id}-hint`} className="mt-1.5 text-sm text-slate-500">{hint}</p>}
      {error && <p id={`${id}-error`} className="mt-1.5 text-sm font-medium text-critical">{error}</p>}
    </div>
  );
}

const tones: Record<string, [LucideIcon, string]> = {
  neutral: [CircleSlash, "bg-slate-100 text-slate-700"],
  info: [Info, "bg-blue-50 text-navy-700"],
  success: [CheckCircle2, "bg-success-50 text-success"],
  warning: [AlertTriangle, "bg-warning-50 text-warning"],
  critical: [OctagonAlert, "bg-critical-50 text-critical"],
};
export type Tone = "neutral" | "info" | "success" | "warning" | "critical";

/** Status always carries an icon and words, never color alone. */
export function Status({ tone, children }: { tone: Tone; children: ReactNode }) {
  const [Icon, style] = tones[tone]!;
  return <span className={clsx("inline-flex items-center gap-1.5 whitespace-nowrap rounded px-2 py-0.5 text-[0.8125rem] font-medium", style)}><Icon size={14} aria-hidden />{children}</span>;
}
export function Alert({ tone = "info", children }: { tone?: Tone; children: ReactNode }) {
  const [Icon, style] = tones[tone]!;
  return <div role={tone === "critical" ? "alert" : "status"} className={clsx("flex gap-2.5 rounded-md px-3.5 py-3 text-sm", style)}><Icon size={18} className="mt-px shrink-0" aria-hidden /><div>{children}</div></div>;
}

export function PageHeader({ title, description, children }: { title: string; description?: string; children?: ReactNode }) {
  return (
    <header className="mb-6 flex flex-wrap items-end justify-between gap-4">
      <div><h1 className="text-2xl">{title}</h1>{description && <p className="mt-1 max-w-2xl text-slate-600">{description}</p>}</div>
      {children}
    </header>
  );
}
export function Table({ head, children, label }: { head: string[]; children: ReactNode; label: string }) {
  return (
    <div className="overflow-x-auto rounded-lg border border-slate-200" tabIndex={0} role="region" aria-label={label}>
      <table className="w-full text-left text-sm">
        <thead className="bg-slate-50 text-slate-600"><tr>{head.map((h) => <th key={h} scope="col" className="whitespace-nowrap px-4 py-2.5 font-medium">{h}</th>)}</tr></thead>
        <tbody className="divide-y divide-slate-200 [&_td]:px-4 [&_td]:py-3 [&_td:first-child]:font-medium [&_td:first-child]:text-navy-900">{children}</tbody>
      </table>
    </div>
  );
}
export function EmptyState({ title, children }: { title: string; children?: ReactNode }) {
  return <div className="rounded-lg border border-dashed border-slate-300 px-6 py-10 text-center"><p className="font-display font-semibold text-navy-900">{title}</p><div className="mx-auto mt-1 max-w-md text-slate-600">{children}</div></div>;
}

/** A few options shown at once, each easy to tap. */
export function Choice({ label, name, options, defaultValue, error }: { label: string; name: string; options: Record<string, string>; defaultValue?: string; error?: string }) {
  return (
    <fieldset>
      <legend className="mb-1.5 text-sm font-medium text-navy-900">{label}</legend>
      <div className="flex flex-wrap gap-2">{Object.entries(options).map(([value, text]) => (
        <label key={value} className="flex min-h-11 cursor-pointer items-center gap-2 rounded-md border border-slate-300 px-3 has-checked:border-blue-500 has-checked:bg-blue-50 has-checked:text-navy-900"><input type="radio" name={name} value={value} defaultChecked={value === defaultValue} />{text}</label>
      ))}</div>
      {error && <p className="mt-1.5 text-sm font-medium text-critical">{error}</p>}
    </fieldset>
  );
}
