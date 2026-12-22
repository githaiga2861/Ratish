import type { Metadata } from "next";
import { cookies } from "next/headers";
import Link from "next/link";
import { Button } from "@/components/ui";
import { getSession, requireUser } from "@/lib/session";
import { supabase } from "@/lib/supabase/server";
import { signOut } from "../actions";
import { InvitedAccountForm, JoinForm } from "../forms";
export const metadata: Metadata = { title: "Your invitation" };
const link = "font-medium text-blue-600 underline underline-offset-2";

export default async function Invite({ searchParams }: { searchParams: Promise<{ token?: string }> }) {
  const token = (await searchParams).token ?? (await cookies()).get("cs_invite")?.value;
  if (!token) return <><h1 className="mb-2 text-2xl">Almost there</h1><p>Your email is confirmed. Open the link in your invitation again to join your team.</p></>;
  const { data: invite } = await (await supabase()).rpc("preview_invitation", { p_token: token }).maybeSingle<{ organisation_name: string; role_name: string; email: string }>();
  if (!invite) return <><h1 className="mb-2 text-2xl">This invitation can’t be used</h1><p className="mb-6">It has expired, was replaced, or was already accepted. Ask your administrator for a new one.</p><Link className={link} href="/login">Sign in</Link></>;
  const here = `/invite?token=${encodeURIComponent(token)}`;
  const session = (await getSession()) && (await requireUser(here));
  const title = <><h1 className="mb-2 text-2xl">Join {invite.organisation_name}</h1><p className="mb-6">You’re invited as {invite.role_name}, using {invite.email}.</p></>;
  if (!session) return <>{title}<InvitedAccountForm token={token} /><p className="mt-6 text-sm">Already have an account? <Link className={link} href={`/login?next=${encodeURIComponent(here)}`}>Sign in to join</Link></p></>;
  if (session.user.email?.toLowerCase() !== invite.email) return <>{title}<p className="mb-4">You’re signed in as {session.user.email}. Sign out, then open the invitation again.</p><form action={signOut.bind(null, undefined)}><Button type="submit">Sign out</Button></form></>;
  return <>{title}<JoinForm token={token} name={String(session.user.user_metadata.name ?? "")} /></>;
}
