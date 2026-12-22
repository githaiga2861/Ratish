"use client";
import { Field } from "@/components/ui";
import { ActionForm } from "@/components/ui/action-form";
import { recordBaa, setLeadStatus, setOrganisationStatus } from "./actions";

export function OrgStatusForm({ id, status }: { id: string; status: "active" | "suspended" }) {
  const off = status === "suspended";
  return (
    <ActionForm action={setOrganisationStatus} submit={off ? "Suspend" : "Reactivate"} variant={off ? "danger" : "primary"}>
      {(e) => <><input type="hidden" name="id" value={id} /><input type="hidden" name="status" value={status} /><Field label="Reason" name="reason" required error={e.reason} /></>}
    </ActionForm>
  );
}

export function LeadStatusForm({ id, status }: { id: string; status: string }) {
  return <ActionForm action={setLeadStatus} submit="Save status" guard={false}>{() => <><input type="hidden" name="id" value={id} /><Field label="Status" name="status" required defaultValue={status} options={{ new: "New", contacted: "Contacted", closed: "Closed" }} /></>}</ActionForm>;
}

export function BaaForm({ id }: { id: string }) {
  return <ActionForm action={recordBaa} submit="Record signed agreement">{(e) => <><input type="hidden" name="id" value={id} /><Field label="Where is the signed copy kept?" name="reference" required error={e.reference} /></>}</ActionForm>;
}
