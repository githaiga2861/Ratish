import Link from "next/link";
import type { ReactNode } from "react";
import { AutoForm } from "@/components/ui/auto-form";
import { Modal } from "@/components/ui/confirm";

type FormProps = React.ComponentProps<typeof AutoForm>;
/** A button that opens a form. */
export const Pop = ({ open, title, look, children, ...form }: { open: string; title?: string; look?: "primary" | "secondary" | "quiet"; children?: ReactNode } & FormProps) => <Modal trigger={open} title={title ?? open} variant={look}>{children && <div className="mb-5">{children}</div>}<AutoForm {...form} /></Modal>;
/** A single tap that saves something straight away. */
export const Tap = (props: FormProps) => <AutoForm {...props} variant={props.variant ?? "secondary"} />;
export const Section = ({ title, note, action, children }: { title: string; note?: string; action?: ReactNode; children: ReactNode }) => <section className="mt-10 first:mt-0"><div className="mb-3 flex flex-wrap items-end justify-between gap-3"><div><h2 className="text-lg">{title}</h2>{note && <p className="max-w-2xl text-slate-600">{note}</p>}</div>{action && <div className="flex flex-wrap gap-2 print:hidden">{action}</div>}</div>{children}</section>;
export const List = ({ children }: { children: ReactNode }) => <ul className="divide-y divide-slate-200 border-y border-slate-200">{children}</ul>;
export const Row = ({ title, detail, tags, actions }: { title: ReactNode; detail?: ReactNode; tags?: ReactNode; actions?: ReactNode }) => <li className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2 py-3"><div className="min-w-0 max-w-2xl flex-1 basis-64 break-words"><p className="flex flex-wrap items-center gap-2 font-medium text-navy-900">{title}{tags}</p>{detail && <div className="text-slate-600">{detail}</div>}</div>{actions && <div className="flex flex-wrap items-center gap-2 print:hidden">{actions}</div>}</li>;
export const None = ({ children }: { children: ReactNode }) => <p className="border-y border-slate-200 py-4 text-slate-600">{children}</p>;
export const A = ({ href, children }: { href: string; children: ReactNode }) => <Link className="text-blue-600 underline underline-offset-2" href={href}>{children}</Link>;
/** Downloads use a plain link: Next would otherwise fetch the file in advance, and each fetch is logged. */
export const Download = ({ href, children }: { href: string; children: ReactNode }) => <a className="text-blue-600 underline underline-offset-2" href={href} download>{children}</a>;
export const Tabs = ({ items, current, base }: { items: Record<string, string>; current: string; base: string }) => <nav aria-label="View" className="mb-5 flex flex-wrap gap-x-5 gap-y-1 print:hidden">{Object.entries(items).map(([k, label]) => <Link key={k} href={`${base}${k}`} aria-current={k === current ? "true" : undefined} className={k === current ? "py-1.5 font-semibold text-navy-900 underline underline-offset-4" : "py-1.5 text-slate-600 hover:text-navy-900"}>{label}</Link>)}</nav>;
