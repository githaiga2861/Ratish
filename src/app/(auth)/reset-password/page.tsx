import type { Metadata } from "next";
import { requireUser } from "@/lib/session";
import { NewPasswordForm } from "../forms";
export const metadata: Metadata = { title: "New password" };
export default async function Reset() {
  await requireUser("/reset-password");
  return <><h1 className="mb-6 text-2xl">Choose a new password</h1><NewPasswordForm /></>;
}
