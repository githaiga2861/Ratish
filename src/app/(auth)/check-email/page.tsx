import type { Metadata } from "next";
import { cookies } from "next/headers";
import Link from "next/link";
import { ResendForm } from "../forms";
export const metadata: Metadata = { title: "Check your email" };
export default async function CheckEmail() {
  const email = (await cookies()).get("cs_pending_email")?.value;
  return <><h1 className="mb-2 text-2xl">Check your email</h1><p className="mb-6">We sent a link to {email ? <strong className="text-navy-900">{email}</strong> : "your address"}. Open it to confirm your account.</p><ResendForm /><p className="mt-6 text-sm">Already have an account? <Link className="font-medium text-blue-600 underline underline-offset-2" href="/login">Sign in</Link></p></>;
}
