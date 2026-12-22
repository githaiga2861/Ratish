import type { Metadata } from "next";
import { EmptyState, PageHeader, Status, Table } from "@/components/ui";
import { Modal } from "@/components/ui/confirm";
import { orgTypes } from "@/lib/options";
import { requirePlatformAdmin } from "@/lib/session";
import { supabase } from "@/lib/supabase/server";
import { formatTime } from "@/lib/util";
import { BaaForm, OrgStatusForm } from "./form";

export const metadata: Metadata = { title: "Super Admin" };
type Org = { id: string; name: string; org_type: keyof typeof orgTypes; state: string; status: string; is_demo: boolean; plan: string; subscription_status: string; trial_ends_at: string | null; facility_count: number; active_staff: number; baa_signed: boolean };

export default async function Platform() {
  await requirePlatformAdmin();
  const { data, error } = await (await supabase()).rpc("platform_organisations");
  if (error) throw new Error("Organisation query failed");
  const orgs = data as Org[];
  return (
    <>
        <PageHeader title="Organizations" description="Account and subscription details only. This console has no access to resident or staff records." />
        {orgs.length === 0 ? <EmptyState title="No organizations yet">They appear here as soon as someone creates a workspace.</EmptyState> : (
          <Table label="Organizations" head={["Organization", "Type", "Facilities", "Staff", "Plan", "Trial ends", "Agreement", "Status", "Change"]}>
            {orgs.map((o) => {
              const active = o.status === "active";
              return (
                <tr key={o.id}>
                  <td>{o.name}</td><td>{orgTypes[o.org_type]}, {o.state}</td><td>{o.facility_count}</td><td>{o.active_staff}</td>
                  <td className="capitalize">{o.plan}, {o.subscription_status.replace("_", " ")}</td><td className="whitespace-nowrap">{o.trial_ends_at ? formatTime(o.trial_ends_at, "UTC") : "None"}</td>
                  <td>{o.baa_signed ? <Status tone="success">Signed</Status> : o.is_demo ? "Demo" : <Modal trigger="Record" title={`Agreement with ${o.name}`}><p className="mb-5">Record this only when both sides have signed the business associate agreement. It lets them use real resident information.</p><BaaForm id={o.id} /></Modal>}</td>
                  <td><Status tone={active ? "success" : "critical"}>{active ? "Active" : "Suspended"}</Status></td>
                  <td><Modal trigger={active ? "Suspend" : "Reactivate"} title={`${active ? "Suspend" : "Reactivate"} ${o.name}?`}>
                    <p className="mb-5">{active ? "The organization becomes read-only. Its staff can still view every record." : "Its staff can make changes again."} Their administrators will see your reason in their audit log.</p>
                    <OrgStatusForm id={o.id} status={active ? "suspended" : "active"} />
                  </Modal></td>
                </tr>
              );
            })}
          </Table>
        )}
    </>
  );
}
