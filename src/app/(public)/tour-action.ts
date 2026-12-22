"use server";
import { z } from "zod";
import { fieldErrors } from "@/lib/schemas";
import { supabase } from "@/lib/supabase/server";
import { friendlyError, type FormState } from "@/lib/util";
const schema = z.object({ slug: z.string().max(60), contact: z.string().trim().min(2, "Enter your name").max(160), phone: z.string().trim().max(40), email: z.union([z.literal(""), z.email("Enter a valid email address")]), message: z.string().trim().max(2000) }).refine((v) => v.phone || v.email, { path: ["phone"], message: "Enter a phone number or an email" });
export async function requestTour(data: FormData): Promise<FormState> {
  const ok = "Thank you. The home has your request and will contact you.";
  if (data.get("website")) return { ok }; // hidden field that only bots fill in
  const v = schema.safeParse(Object.fromEntries(data)); if (!v.success) return { fields: fieldErrors(v.error) };
  const { error } = await (await supabase()).rpc("request_tour", { p_slug: v.data.slug, p_contact: v.data.contact, p_phone: v.data.phone, p_email: v.data.email, p_message: v.data.message });
  return error ? { error: friendlyError(error) } : { ok };
}
