import { CreditCard, FileSpreadsheet, KeyRound, MapPin, MessageSquareText, Pill, Printer, WalletCards } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { Card, Cards, FinalCta, PageIntro, Section, textLink } from "@/components/site/parts";
import { Status } from "@/components/ui";
import { integrations } from "@/content/site";
export const metadata: Metadata = { title: "Integrations", description: "Which CareSync connections are available, in development and planned." };
const look = { Available: ["success", "teal"], "In development": ["info", "blue"], Planned: ["neutral", "navy"] } as const;
const icons = [FileSpreadsheet, CreditCard, MessageSquareText, Printer, Pill, MapPin, WalletCards, KeyRound];
export default function Integrations() {
  return <><PageIntro title="What connects with CareSync">We mark a connection as available only when a customer can use it.</PageIntro><Section look="mist" title="Connections" lead={<>Need something else? <Link className={textLink} href="/contact?topic=product">Tell us what you use</Link>.</>}><Cards>{integrations.map((i, n) => <Card key={i.name} icon={icons[n]!} tone={look[i.status][1]} title={i.name} badge={<Status tone={look[i.status][0]}>{i.status}</Status>}>{i.what}.</Card>)}</Cards></Section><FinalCta /></>;
}
