import type { Metadata } from "next";
import { A, List, None, Row } from "@/components/app/kit";
import { PageHeader } from "@/components/ui";
import { residentStatuses } from "@/lib/clinical";
import { billingResidents, load } from "@/server/load";
export const metadata: Metadata = { title: "Rates and resident money" };
export default async function Money() { await load("billing.manage"); const all = await billingResidents(); return <><PageHeader title="Rates and resident money" description="Choose a resident." />{all.length ? <List>{all.map((r) => <Row key={r.id} title={<A href={`/app/money/${r.id}`}>{r.name}</A>} detail={`${r.facility_name}, ${residentStatuses[r.status]![1].toLowerCase()}`} />)}</List> : <None>No residents yet.</None>}</>; }
