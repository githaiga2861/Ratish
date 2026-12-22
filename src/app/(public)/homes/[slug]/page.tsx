import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { cache } from "react";
import { TourForm } from "@/components/app/tour-form";
import { Status } from "@/components/ui";
import { supabase } from "@/lib/supabase/server";
type Props = { params: Promise<{ slug: string }> };
interface Home { name: string; city: string | null; state: string; intro: string | null; phone: string | null; beds_open: boolean }
const find = cache(async (slug: string) => { const { data, error } = await (await supabase()).rpc("public_facility", { p_slug: slug }).maybeSingle<Home>(); if (error) throw new Error("Home lookup failed", { cause: error }); return data; });
export async function generateMetadata({ params }: Props): Promise<Metadata> { const h = await find((await params).slug); return h ? { title: { absolute: h.name }, description: h.intro?.slice(0, 150), robots: { index: true } } : {}; }
export default async function PublicHome({ params }: Props) {
  const { slug } = await params, h = await find(slug); if (!h) notFound();
  return <main className="mx-auto grid max-w-5xl gap-12 px-5 py-12 lg:grid-cols-2 lg:py-20"><div><h1 className="text-4xl">{h.name}</h1><p className="mt-2 text-lg">{[h.city, h.state].filter(Boolean).join(", ")}</p><p className="mt-4"><Status tone={h.beds_open ? "success" : "neutral"}>{h.beds_open ? "Room available" : "Currently full. Ask about upcoming openings"}</Status></p>{h.intro && <p className="mt-6 max-w-prose whitespace-pre-wrap text-lg leading-8">{h.intro}</p>}{h.phone && <p className="mt-6 text-lg">Call <a className="font-semibold text-blue-600 underline" href={`tel:${h.phone}`}>{h.phone}</a></p>}</div>
    <section aria-labelledby="tour" className="rounded-lg border border-slate-300 p-6"><h2 id="tour" className="mb-1 text-2xl">Ask for a visit</h2><p className="mb-5">The home will contact you to agree a time. Please don’t include medical details here.</p><TourForm slug={slug} /></section></main>;
}
