import { Database, Globe, KeyRound } from "lucide-react";
import type { Metadata } from "next";
import { Card, Cards, PageIntro, wrap } from "@/components/site/parts";
import { Status } from "@/components/ui";
import { env } from "@/lib/env";
import { formatTime } from "@/lib/util";
export const metadata: Metadata = { title: "System status", robots: { index: false } };
async function reachable(path: string) {
  try {
    const { SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY } = env();
    const r = await fetch(SUPABASE_URL + path, { headers: { apikey: SUPABASE_PUBLISHABLE_KEY }, cache: "no-store", signal: AbortSignal.timeout(4000) });
    return r.status < 500;
  } catch { return false; }
}
export default async function SystemStatus() {
  const [signIn, database] = await Promise.all([reachable("/auth/v1/health"), reachable("/rest/v1/")]);
  const now = new Date().toISOString();
  return (<><PageIntro title={signIn && database ? "Everything is responding" : "Something isn’t responding"}>Checked just now, at {formatTime(now, "America/Los_Angeles")}.</PageIntro><div className={`${wrap} pb-20`}><Cards>{([["Website", true, Globe], ["Sign-in", signIn, KeyRound], ["Records", database, Database]] as const).map(([n, ok, icon]) => <Card key={n} icon={icon} tone={ok ? "teal" : "gold"} title={n} badge={<Status tone={ok ? "success" : "critical"}>{ok ? "Responding" : "Not responding"}</Status>} />)}</Cards></div></>);
}
