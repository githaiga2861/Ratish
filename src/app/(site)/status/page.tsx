import type { Metadata } from "next";
import { PageIntro, wrap } from "@/components/site/parts";
import { Status, Table } from "@/components/ui";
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
  return (<><PageIntro title={signIn && database ? "Everything is responding" : "Something isn’t responding"}>Checked just now, at {formatTime(now, "America/Los_Angeles")}.</PageIntro><div className={`${wrap} pb-20`}><Table label="System status" head={["Part", "Status"]}>{([["Website", true], ["Sign-in", signIn], ["Records", database]] as const).map(([n, ok]) => <tr key={n}><td>{n}</td><td><Status tone={ok ? "success" : "critical"}>{ok ? "Responding" : "Not responding"}</Status></td></tr>)}</Table></div></>);
}
