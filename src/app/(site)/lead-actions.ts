"use server";
import { z } from "zod";
import { fieldErrors, leadSchemas } from "@/lib/schemas";
import { sendEmail } from "@/lib/email";
import { emailEnv } from "@/lib/env";
import { supabase } from "@/lib/supabase/server";
import type { FormState } from "@/lib/util";

const done = {
  demo: "Thanks. We have your request and will email you to agree a time.",
  contact: "Thanks. Your message has been sent, and we’ll reply by email.",
  newsletter: "You’re on the list.",
};
export async function sendLead(data: FormData): Promise<FormState> {
  const kind = z.enum(["demo", "contact", "newsletter"]).safeParse(data.get("kind"));
  if (!kind.success) return { error: "Reload the page and try again." };
  if (data.get("website")) return { ok: done[kind.data] }; // hidden field that only bots fill in
  const input = leadSchemas[kind.data].safeParse(Object.fromEntries(data));
  if (!input.success) return { fields: fieldErrors(input.error) };
  const { email, name, ...details } = input.data as { email: string; name?: string } & Record<string, unknown>;
  const { error } = await (await supabase()).rpc("submit_lead", { p_kind: kind.data, p_email: email, p_name: name ?? null, p_details: details });
  if (error) return { error: /Too many/.test(error.message) ? "We’ve had several requests from you already. Try again later." : "Not sent. Your entries are still here, so please try again." };
  const inbox = emailEnv()?.SALES_NOTIFY_EMAIL;
  if (inbox && kind.data !== "newsletter") await sendEmail(inbox, `New ${kind.data} request`, [`${name} (${email}) sent a ${kind.data} request.`, "Open Website requests in the Super Admin console to read it."]);
  return { ok: done[kind.data] };
}
