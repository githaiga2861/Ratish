import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Button } from "@/components/ui";
import { getSession } from "@/lib/session";
import { safePath } from "@/lib/util";
import { signOut } from "../actions";
import { CodeForm, EnrolForm } from "../forms";

export const metadata: Metadata = { title: "Two-step verification" };

export default async function Mfa({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
  const session = await getSession();
  if (!session) redirect("/login");
  const next = safePath((await searchParams).next);
  if (session.aal2) redirect(next);
  return (
    <>
      <h1 className="mb-2 text-2xl">{session.factorId ? "Enter your code" : "Set up two-step verification"}</h1>
      <p className="mb-6">{session.factorId ? "Open your authenticator app and enter the current CareSync code." : "Your role can see resident information, so it needs a second step at sign-in. You’ll use an authenticator app on your phone."}</p>
      {session.factorId ? <CodeForm factorId={session.factorId} next={next} submit="Continue" /> : <EnrolForm next={next} />}
      <form action={signOut.bind(null, undefined)} className="mt-6"><Button type="submit" variant="quiet" className="-ml-4">Use a different account</Button></form>
    </>
  );
}
