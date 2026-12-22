import type { Metadata } from "next";
import Link from "next/link";
import { PageHeader, Status, Table } from "@/components/ui";
import { Modal } from "@/components/ui/confirm";
import { permissions, requireWorkspace } from "@/lib/session";
import { formatTime } from "@/lib/util";
import { BulkInviteForm, InviteForm, MemberStatusForm, RevokeForm } from "./form";

export const metadata: Metadata = { title: "Staff access" };

export default async function Staff() {
  const { db, workspace, session } = await requireWorkspace();
  const can = await permissions();
  const org = workspace.organisation_id;
  const [members, roles, facilities, home, invites] = await Promise.all([
    db.from("memberships").select("id, user_id, role_id, display_name, email, all_facilities, facility_ids, status, expires_at").eq("organisation_id", org).order("display_name").limit(500),
    db.from("roles").select("id, name"),
    db.from("facilities").select("id, name").eq("organisation_id", org),
    db.from("organisations").select("timezone").eq("id", org).single<{ timezone: string }>(),
    db.from("invitations").select("id, email, role_id, expires_at").eq("organisation_id", org).is("accepted_at", null).is("revoked_at", null).order("created_at", { ascending: false }).limit(200),
  ]);
  if (members.error || roles.error || facilities.error || home.error || invites.error) throw new Error("Staff query failed");
  const role = new Map(roles.data.map((r) => [r.id, r.name as string]));
  const place = new Map(facilities.data.map((f) => [f.id, f.name as string]));
  const manages = workspace.role_key === "org_admin";
  return (
    <>
      <PageHeader title="Staff access" description="Who can sign in to this workspace, and what they can reach.">
        {manages && workspace.writable && <div className="flex flex-wrap gap-2"><Modal trigger="Invite several" title="Invite from a spreadsheet"><BulkInviteForm /></Modal><Modal trigger="Invite" title="Invite someone" variant="primary"><InviteForm facilities={facilities.data} /></Modal></div>}
      </PageHeader>
      <Table label="Staff access" head={["Name", "Role", "Facilities", "Status", ...(manages ? ["Change"] : [])]}>
        {members.data.map((m) => {
          const active = m.status === "active";
          return (
            <tr key={m.id}>
              <td>{manages || can.has("staff.manage") ? <Link className="text-blue-600 underline underline-offset-2" href={`/app/staff/${m.id}`}>{m.display_name}</Link> : m.display_name}<span className="block font-normal text-slate-500">{m.email}</span></td>
              <td>{role.get(m.role_id)}</td>
              <td>{m.all_facilities ? "All" : (m.facility_ids as string[]).map((f) => place.get(f) ?? "Another facility").join(", ") || "None"}</td>
              <td><Status tone={active ? "success" : "neutral"}>{active ? "Active" : "Deactivated"}</Status>{m.expires_at && <span className="mt-1 block text-slate-500">Until {formatTime(m.expires_at, home.data.timezone)}</span>}</td>
              {manages && <td>{m.user_id === session.user.id ? "You" : (
                <Modal trigger={active ? "Deactivate" : "Restore"} title={active ? `Deactivate ${m.display_name}?` : `Restore access for ${m.display_name}?`}>
                  <p className="mb-5">{active ? "They lose access immediately on every device. Everything they recorded is kept." : "They get back the same role and facilities they had before."}</p>
                  <MemberStatusForm id={m.id} status={active ? "deactivated" : "active"} />
                </Modal>)}</td>}
            </tr>
          );
        })}
      </Table>
      {invites.data.length > 0 && <section className="mt-8"><h2 className="mb-3 text-lg">Waiting to join</h2><Table label="Open invitations" head={["Email", "Role", "Link expires", "Change"]}>{invites.data.map((i) => <tr key={i.id}><td>{i.email}</td><td>{role.get(i.role_id)}</td><td className="whitespace-nowrap">{formatTime(i.expires_at, home.data.timezone)}</td><td><Modal trigger="Withdraw" title={`Withdraw the invitation for ${i.email}?`}><p className="mb-5">Their link stops working right away. You can invite them again later.</p><RevokeForm id={i.id} /></Modal></td></tr>)}</Table></section>}
    </>
  );
}
