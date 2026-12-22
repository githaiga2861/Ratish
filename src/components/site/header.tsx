"use client";
import { ChevronDown, Menu, X } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { Logo } from "@/components/logo";
import { LinkButton } from "@/components/ui/link-button";

export interface NavGroup { title: string; items: { href: string; name: string }[] }
const simple = [["/pricing", "Pricing"], ["/security", "Security"], ["/resources", "Resources"]] as const;

export function SiteHeader({ product, industries }: { product: NavGroup[]; industries: { href: string; name: string }[] }) {
  const path = usePathname();
  return <Bar key={path} product={product} industries={industries} />; // a new page starts with menus closed
}

function Bar({ product, industries }: { product: NavGroup[]; industries: { href: string; name: string }[] }) {
  const [open, setOpen] = useState<"product" | "industries" | "menu" | null>(null);
  const ref = useRef<HTMLElement>(null);
  useEffect(() => {
    if (!open) return;
    const outside = (e: Event) => { if (!ref.current?.contains(e.target as Node)) setOpen(null); };
    const key = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      setOpen(null);
      ref.current?.querySelector<HTMLElement>(`[aria-controls="${open}-panel"]`)?.focus();
    };
    document.addEventListener("pointerdown", outside);
    document.addEventListener("focusin", outside);
    document.addEventListener("keydown", key);
    return () => { document.removeEventListener("pointerdown", outside); document.removeEventListener("focusin", outside); document.removeEventListener("keydown", key); };
  }, [open]);
  const toggle = (k: typeof open) => setOpen(open === k ? null : k);
  const item = "flex min-h-10 items-center rounded-md px-3 text-[0.9375rem] font-medium text-navy-900 hover:bg-slate-100";
  const link = "block rounded py-1.5 text-[0.9375rem] text-slate-700 hover:text-blue-600 hover:underline";
  const productPanel = product.map((g) => <div key={g.title}><p className="mb-1.5 font-display font-semibold text-navy-900">{g.title}</p><ul>{g.items.map((i) => <li key={i.href}><Link className={link} href={i.href}>{i.name}</Link></li>)}</ul></div>);
  const industryLinks = industries.map((i) => <li key={i.href}><Link className={link} href={i.href}>{i.name}</Link></li>);

  return (
    <header ref={ref} className="sticky top-0 z-30 border-b border-slate-200 bg-white">
      <div className="mx-auto flex h-16 max-w-6xl items-center gap-2 px-5 lg:px-8">
        <Link href="/" aria-label="CareSync home" className="lg:mr-4"><Logo size={28} /></Link>
        <nav aria-label="Main" className="hidden items-center lg:flex">
          {(["product", "industries"] as const).map((k) => <button key={k} type="button" className={`${item} gap-1 capitalize`} aria-expanded={open === k} aria-controls={`${k}-panel`} onClick={() => toggle(k)}>{k}<ChevronDown size={16} aria-hidden className={open === k ? "rotate-180" : ""} /></button>)}
          {simple.map(([href, name]) => <Link key={href} href={href} className={item}>{name}</Link>)}
        </nav>
        <div className="ml-auto flex items-center gap-2">
          <Link href="/login" className={`${item} whitespace-nowrap max-sm:!hidden`}>Log in</Link>
          <LinkButton href="/demo" variant="secondary" className="!min-h-10 whitespace-nowrap !px-4 max-xl:!hidden">Request a demo</LinkButton>
          <LinkButton href="/start-trial" className="!min-h-10 whitespace-nowrap !px-3 !text-sm sm:!px-4 sm:!text-[0.9375rem]">Start free trial</LinkButton>
          <button type="button" className="-mr-2 grid size-11 place-items-center rounded-md text-navy-900 lg:hidden" aria-label={open === "menu" ? "Close menu" : "Open menu"} aria-expanded={open === "menu"} aria-controls="menu-panel" onClick={() => toggle("menu")}>{open === "menu" ? <X /> : <Menu />}</button>
        </div>
      </div>
      <div id="product-panel" hidden={open !== "product"} className="absolute inset-x-0 border-b border-slate-200 bg-white shadow-lg"><div className="mx-auto max-w-6xl px-8 py-8"><div className="grid grid-cols-4 gap-8">{productPanel}</div><p className="mt-6 border-t border-slate-200 pt-4"><Link className="font-medium text-blue-600 underline underline-offset-4" href="/product">See the whole platform</Link></p></div></div>
      <div id="industries-panel" hidden={open !== "industries"} className="absolute inset-x-0 border-b border-slate-200 bg-white shadow-lg"><ul className="mx-auto grid max-w-6xl grid-cols-3 gap-x-8 px-8 py-8">{industryLinks}</ul></div>
      <div id="menu-panel" hidden={open !== "menu"} className="absolute inset-x-0 max-h-[calc(100dvh-4rem)] overflow-y-auto border-b border-slate-200 bg-white px-5 pb-8 pt-4 shadow-lg lg:hidden">
        <ul className="mb-5 grid gap-1 border-b border-slate-200 pb-5">{[...simple, ["/demo", "Request a demo"], ["/login", "Log in"]].map(([href, name]) => <li key={href}><Link className="flex min-h-11 items-center font-semibold text-navy-900" href={href!}>{name}</Link></li>)}</ul>
        <div className="grid grid-cols-2 gap-6">{productPanel}</div>
        <p className="mb-1.5 mt-6 font-display font-semibold text-navy-900">Industries</p><ul>{industryLinks}</ul>
      </div>
    </header>
  );
}
