"use client";
import { Field } from "@/components/ui";
import { ActionForm } from "@/components/ui/action-form";
import { timezones } from "@/lib/options";
import { addFacility } from "../actions";

export function FacilityForm({ next }: { next?: string }) {
  return (
    <ActionForm action={addFacility} submit="Add facility" resetOnSuccess>
      {(e) => (<>
        {next && <input type="hidden" name="next" value={next} />}
        <Field label="Facility name" name="name" required error={e.name} />
        <div className="grid gap-5 sm:grid-cols-2">
          <Field label="License number" name="licence_number" error={e.licence_number} />
          <Field label="Licensed beds" name="capacity" inputMode="numeric" required error={e.capacity} />
        </div>
        <Field label="Street address" name="address_line1" error={e.address_line1} />
        <div className="grid gap-5 sm:grid-cols-[1fr_5rem_7rem]">
          <Field label="City" name="city" error={e.city} />
          <Field label="State" name="state" defaultValue="WA" maxLength={2} required error={e.state} />
          <Field label="ZIP" name="postal_code" inputMode="numeric" error={e.postal_code} />
        </div>
        <Field label="Time zone" name="timezone" options={timezones} required error={e.timezone} />
      </>)}
    </ActionForm>
  );
}
