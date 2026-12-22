import type { Metadata } from "next";
import Link from "next/link";
import { PageIntro, textLink, wrap } from "@/components/site/parts";
import { Status, Table } from "@/components/ui";
import { integrations } from "@/content/site";
export const metadata: Metadata = { title: "Integrations", description: "Which CareSync connections are available, in development and planned." };
const tone = { Available: "success", "In development": "info", Planned: "neutral" } as const;
export default function Integrations() {
  return <><PageIntro title="What connects today, and what doesn’t yet">Nothing on this list is available yet. We’ll mark a connection as available only once a customer can use it.</PageIntro><div className={`${wrap} pb-20`}><Table label="Integrations" head={["Connection", "What it does", "Status"]}>{integrations.map((i) => <tr key={i.name}><td>{i.name}</td><td>{i.what}</td><td><Status tone={tone[i.status]}>{i.status}</Status></td></tr>)}</Table><p className="mt-6">Need something else? <Link className={textLink} href="/contact?topic=product">Tell us what you use</Link>.</p></div></>;
}
