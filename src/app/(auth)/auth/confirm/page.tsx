import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { safePath } from "@/lib/util";
import { ConfirmForm } from "../../forms";
export const metadata: Metadata = { title: "Continue" };
/** Where the links in confirmation and password emails lead. */
export default async function Confirm({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const { code, token_hash, type, next } = await searchParams;
  if (!code && !(token_hash && type)) redirect("/login?reason=link");
  const to = safePath(next), reset = to === "/reset-password";
  return <><h1 className="mb-2 text-2xl">{reset ? "Reset your password" : "Confirm your email"}</h1><p className="mb-6">{reset ? "Continue to choose a new password." : "One more step and your account is ready."}</p><ConfirmForm submit={reset ? "Continue" : "Confirm my email"} values={{ next: to, ...(code ? { code } : { token_hash: token_hash!, type: type! }) }} /></>;
}
