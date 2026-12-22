import type { Metadata } from "next";
import { Button } from "@/components/ui";
import { requireUser } from "@/lib/session";
import { signOut } from "../actions";
import { OrganisationForm } from "../forms";
export const metadata: Metadata = { title: "Create workspace" };
export default async function Start() {
  const { user } = await requireUser("/start");
  const saved = (user.user_metadata.signup ?? {}) as Record<string, unknown>;
  const initial = Object.fromEntries(Object.entries(saved).filter(([, v]) => typeof v === "string")) as Record<string, string>;
  return <><h1 className="mb-2 text-2xl">Create your workspace</h1><p className="mb-6">{user.user_metadata.invited ? "Invited to join a team? Open the link in your invitation instead of filling this in." : "Joining an existing organization? Ask its administrator to invite you instead."}</p><OrganisationForm initial={initial} /><form action={signOut.bind(null, undefined)} className="mt-6"><Button type="submit" variant="quiet" className="-ml-4">Use a different account</Button></form></>;
}
