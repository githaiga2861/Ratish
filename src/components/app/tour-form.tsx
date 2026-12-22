"use client";
import { requestTour } from "@/app/(public)/tour-action";
import { Field } from "@/components/ui";
import { ActionForm } from "@/components/ui/action-form";
export const TourForm = ({ slug }: { slug: string }) => <div className="relative"><ActionForm action={requestTour} submit="Send request" pendingLabel="Sending…" resetOnSuccess>{(e) => <><input type="hidden" name="slug" value={slug} /><div className="absolute -left-[9999px]" aria-hidden><label>Website<input name="website" tabIndex={-1} autoComplete="off" /></label></div><Field label="Your name" name="contact" required autoComplete="name" error={e.contact} /><Field label="Phone" name="phone" type="tel" autoComplete="tel" error={e.phone} /><Field label="Email" name="email" type="email" autoComplete="email" error={e.email} /><Field label="Message" name="message" rows={4} error={e.message} /></>}</ActionForm></div>;
