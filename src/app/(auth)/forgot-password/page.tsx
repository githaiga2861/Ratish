import type { Metadata } from "next";
import Link from "next/link";
import { ResetRequestForm } from "../forms";
export const metadata: Metadata = { title: "Reset password" };
export default function Forgot() {
  return <><h1 className="mb-2 text-2xl">Reset your password</h1><p className="mb-6">Enter your work email and we’ll send you a link.</p><ResetRequestForm /><p className="mt-6 text-sm"><Link className="font-medium text-blue-600 underline underline-offset-2" href="/login">Back to sign in</Link></p></>;
}
