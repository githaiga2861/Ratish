"use client";
import clsx from "clsx";
import Link from "next/link";
import { usePathname } from "next/navigation";
export function ResidentTabs({ id, extra }: { id: string; extra: [string, string][] }) {
  const path = usePathname(), base = `/app/residents/${id}`;
  return <nav aria-label="Resident" className="mb-6 flex gap-1 overflow-x-auto border-b border-slate-200">{[[base, "Timeline"], [`${base}/vitals`, "Vitals"], ...extra.map(([k, label]) => [`${base}/${k}`, label]), [`${base}/profile`, "Profile"], [`/app/face-sheet/${id}`, "Face sheet"]].map(([href, label]) => <Link key={href} href={href!} aria-current={path === href ? "page" : undefined} className={clsx("flex min-h-11 items-center whitespace-nowrap border-b-2 px-3 font-medium", path === href ? "border-blue-500 text-navy-900" : "border-transparent text-slate-600 hover:text-navy-900")}>{label}</Link>)}</nav>;
}
