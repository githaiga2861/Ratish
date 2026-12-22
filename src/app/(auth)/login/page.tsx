import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Alert } from "@/components/ui";
import { getSession } from "@/lib/session";
import { safePath } from "@/lib/util";
import { LoginForm } from "../forms";

export const metadata: Metadata = { title: "Sign in" };
const notices: Record<string, string> = { idle: "You were signed out because this device was inactive.", link: "We couldn’t use that link. If you have already confirmed your email, sign in. Otherwise ask for a new link." };

export default async function Login({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const { reason, next } = await searchParams;
  if (await getSession()) redirect(safePath(next));
  const notice = reason && notices[reason];
  return (
    <>
      <h1 className="mb-6 text-2xl">Sign in to CareSync</h1>
      {notice && <div className="mb-5"><Alert>{notice}</Alert></div>}
      <LoginForm next={safePath(next)} />
      <p className="mt-6 text-sm"><Link className="font-medium text-blue-600 underline underline-offset-2" href="/forgot-password">Forgot your password?</Link></p>
    </>
  );
}
