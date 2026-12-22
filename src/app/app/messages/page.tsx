import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { A, Tabs } from "@/components/app/kit";
import { Thread } from "@/components/app/thread";
import { EmptyState, PageHeader } from "@/components/ui";
import { load, residentNames } from "@/server/load";
export const metadata: Metadata = { title: "Messages" };
export default async function Messages({ searchParams }: { searchParams: Promise<{ home?: string; resident?: string }> }) {
  const { places, can, zone } = await load("message.use"), q = await searchParams;
  if (q.resident) { const r = (await residentNames()).find((x) => x.id === q.resident); if (!r || !can.has("family.share")) notFound(); return <><PageHeader title={`Family of ${r.name}`} description="The family members who can use messages see everything here." /><p className="mb-4"><A href={`/app/residents/${r.id}/family`}>Back to family</A></p><Thread facility={r.facility_id} resident={r.id} timezone={zone.get(r.facility_id)!} /></>; }
  const home = places.find((p) => p.id === q.home) ?? places[0]; if (!home) return <EmptyState title="No facility yet">Add a facility first.</EmptyState>;
  return <><PageHeader title="Messages" description="Your team only. Care details belong in the resident’s record, because messages aren’t part of it." />{places.length > 1 && <Tabs items={Object.fromEntries(places.map((p) => [p.id, p.name]))} current={home.id} base="/app/messages?home=" />}<Thread facility={home.id} resident={null} timezone={home.timezone} /></>;
}
