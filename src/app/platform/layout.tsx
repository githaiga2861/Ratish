import Link from "next/link";
import { signOut } from "@/app/(auth)/actions";
import { IdleGuard } from "@/components/idle-guard";
import { Logo } from "@/components/logo";
import { Button } from "@/components/ui";
import { requirePlatformAdmin } from "@/lib/session";

export default async function PlatformLayout({ children }: { children: React.ReactNode }) {
  await requirePlatformAdmin();
  return (<><IdleGuard minutes={10} />
    <div className="flex flex-wrap items-center justify-between gap-3 bg-navy-900 px-5 py-3 lg:px-10"><div className="flex flex-wrap items-center gap-x-6"><Logo reversed size={28} /><nav aria-label="Super Admin" className="flex gap-5 font-medium text-slate-200"><Link className="py-2 hover:text-white hover:underline" href="/platform">Organizations</Link><Link className="py-2 hover:text-white hover:underline" href="/platform/requests">Website requests</Link></nav></div><form action={signOut.bind(null, undefined)}><Button type="submit" variant="secondary">Sign out</Button></form></div>
    <main className="mx-auto max-w-6xl px-5 py-8 lg:px-10">{children}</main></>);
}
