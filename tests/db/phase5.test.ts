import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createDatabase } from "../support/database.mjs";
import { as, refused, type Query } from "./helpers";

let db: pg.Client;
type P = "admin" | "manager" | "nurse" | "caregiver" | "billing" | "other" | "platform";
const user = {} as Record<P, string>, member = {} as Record<P, string>, r = {} as Record<"Walter" | "Rosa" | "June" | "Edith" | "Harold", string>;
let org: string, orgB: string, f1: string, f2: string;
beforeAll(async () => {
  db = new pg.Client(await createDatabase("caresync_test"));
  await db.connect();
  org = (await db.query("select id from organisations where name like '%Cedar%'")).rows[0].id;
  orgB = (await db.query("select id from organisations where name like '%Birch%'")).rows[0].id;
  for (const x of (await db.query("select split_part(u.email,'@',1) k, u.id, m.id mid from auth.users u left join memberships m on m.user_id=u.id and m.organisation_id=$1", [org])).rows) { user[x.k as P] = x.id; member[x.k as P] = x.mid; }
  for (const x of (await db.query("select first_name k, id from residents")).rows) r[x.k as keyof typeof r] = x.id;
  f1 = (await db.query("select id from facilities where name='Cedar Grove House'")).rows[0].id;
  f2 = (await db.query("select id from facilities where name='Alder Court'")).rows[0].id;
});
afterAll(() => db?.end());
const become = (q: Query, who: P) => q("select set_config('request.jwt.claims',$1,true)", [JSON.stringify({ sub: user[who], role: "authenticated", aal: who === "caregiver" ? "aal1" : "aal2" })]);
const one = async (q: Query, sql: string, p: unknown[] = []) => (await q(sql, p)).rows[0];

describe("schedule and time (workflow 8)", () => {
  const save = "select save_shift(null,$1,$2,now()+$3::interval,now()+$4::interval) w";
  it("stops double booking and lapsed credentials, and warns about overtime", () =>
    as(db, user.manager, "aal2", async (q) => {
      expect((await one(q, save, [f1, member.caregiver, "10 days", "10 days 8 hours"])).w).toEqual([]);
      expect(await refused(q, save, [f1, member.caregiver, "10 days 7 hours", "10 days 9 hours"])).toMatch(/already has a shift/);
      await q("insert into credentials (organisation_id,membership_id,kind,expires_on,blocks_work) values ($1,$2,'CPR',current_date+5,true),($1,$2,'Food card',current_date-1,false)", [org, member.caregiver]);
      expect(await refused(q, save, [f1, member.caregiver, "20 days", "20 days 8 hours"])).toMatch(/not cleared to work. Expired: CPR/);
      expect((await one(q, save, [f1, member.caregiver, "2 hours", "10 hours"])).w).toEqual(["Expired: Food card"]);
      expect(await refused(q, save, [f2, member.caregiver, "2 days", "2 days 8 hours"])).toMatch(/Not allowed/);
    }));
  it("staff see published shifts only, and can offer to take one", () =>
    as(db, user.admin, "aal2", async (q) => {
      await q(save, [f1, null, "3 days", "3 days 8 hours"]);
      const { id } = await one(q, "select id from shifts");
      await become(q, "caregiver");
      expect((await q("select 1 from shifts")).rowCount).toBe(0);
      expect(await refused(q, "select shift_action($1,'publish')", [id])).toMatch(/Not allowed/);
      await become(q, "manager");
      await q("select publish_shifts($1,now(),now()+interval '7 days')", [f1]);
      await become(q, "caregiver");
      await q("select shift_action($1,'ask')", [id]);
      expect(await refused(q, "select shift_action($1,'approve')", [id])).toMatch(/Not allowed/);
      await become(q, "manager");
      await q("select shift_action($1,'approve')", [id]);
      expect((await one(q, "select membership_id from shifts")).membership_id).toBe(member.caregiver);
    }));
  it("nobody approves their own hours, and changed times need a reason", () =>
    as(db, user.caregiver, "aal1", async (q, root) => {
      expect((await one(q, "select clock($1,$2) c", [org, f1])).c).toBe("in");
      await root("update time_entries set clock_in=now()-interval '8 hours'");
      expect((await one(q, "select clock($1,$2) c", [org, f1])).c).toBe("out");
      const e = await one(q, "select * from time_entries");
      const review = "select review_time($1,$2,$3,$4)";
      expect(await refused(q, review, [e.id, e.clock_in, e.clock_out, null])).toMatch(/Not allowed/);
      await become(q, "manager");
      const at = "select review_time(id,clock_in,clock_out-interval '1 hour',$1) from time_entries";
      expect(await refused(q, at, [""])).toMatch(/why/);
      await q(at, ["Left early, told me"]);
      expect((await one(q, "select approved_by_name n from time_entries")).n).toMatch(/Marcus/);
    }));
  it("the handover includes concerns, and someone else must receive it (workflow 11)", () =>
    as(db, user.caregiver, "aal1", async (q) => {
      await q("insert into progress_notes (organisation_id,resident_id,flag,body) values ($1,$2,'concern','Ate little')", [org, r.Walter]);
      const { id } = await one(q, "select sign_handover($1,'All calm') id", [f1]);
      expect((await one(q, "select summary from handovers")).summary.notes).toEqual([{ who: "Walt Demo-Finch", flag: "concern", text: "Ate little" }]);
      expect(await refused(q, "select receive_handover($1)", [id])).toMatch(/coming on shift/);
      await become(q, "manager");
      await q("select receive_handover($1)", [id]);
    }));
});

describe("billing and funds (workflow 13)", () => {
  const rate = "insert into rates (organisation_id,resident_id,payer_type,payer_name,basis,cents,from_on) values ($1,$2,$3,'Payer',$4,$5,'2026-01-01')";
  const stays = (root: Query, id: string, rows: [string, string, string | null][]) => root(`delete from resident_stays where resident_id='${id}'; insert into resident_stays (organisation_id,resident_id,facility_id,status,from_at,to_at) values ${rows.map(([s, a, b]) => `('${org}','${id}','${f1}','${s}','${a}',${b ? `'${b}'` : "null"})`).join(",")}`);
  it("prorates for the hospital, admission and discharge, to the cent", () =>
    as(db, user.billing, "aal2", async (q, root) => {
      await root("alter table resident_stays disable trigger all");
      await stays(root, r.Walter, [["active", "2026-01-01", "2026-11-10 12:00-08"], ["hospital", "2026-11-10 12:00-08", "2026-11-14 09:00-08"], ["active", "2026-11-14 09:00-08", null]]);
      await stays(root, r.Rosa, [["active", "2026-11-12 10:00-08", "2026-11-20 10:00-08"], ["discharged", "2026-11-20 10:00-08", null]]);
      await q(rate, [org, r.Walter, "private", "monthly", 600000]);
      await q(rate, [org, r.Rosa, "medicaid", "daily", 13500]);
      expect((await one(q, "select create_invoices($1,'2026-11-01') n", [org])).n).toBe(2);
      expect((await one(q, "select create_invoices($1,'2026-11-01') n", [org])).n).toBe(0); // never twice
      const rows = (await q("select payer_type, total_cents::int c, number from receivables($1) order by 1", [org])).rows;
      expect(rows).toEqual([{ payer_type: "medicaid", c: 13500 * 8, number: expect.stringMatching(/-INV-202611-0001|-INV-202611-0002/) }, { payer_type: "private", c: 520000, number: expect.any(String) }]); // 26 of 30 nights
    }));
  it("numbers receipts in order, refuses overpayment, and keeps voided ones", () =>
    as(db, user.billing, "aal2", async (q) => {
      await q("update organisations set receipt_prefix='CGC' where id=$1", [org]);
      await become(q, "admin");
      await q("update organisations set receipt_prefix='CGC' where id=$1", [org]);
      await become(q, "billing");
      await q("insert into rates (organisation_id,resident_id,payer_type,payer_name,basis,cents,from_on) values ($1,$2,'private','Family','once',10000,'2026-11-05')", [org, r.Walter]);
      await q("select create_invoices($1,'2026-11-01')", [org]);
      const { invoice_id: id } = await one(q, "select * from receivables($1)", [org]);
      const pay = "select record_payment($1,$2,'check','101','2026-11-20') n";
      expect(await refused(q, pay, [id, 5000])).toMatch(/Send the invoice/);
      await q("select invoice_action($1,'send')", [id]);
      expect((await one(q, pay, [id, 4000])).n).toBe("CGC-202611-0001");
      expect(await refused(q, pay, [id, 6001])).toMatch(/more than the balance/);
      expect((await one(q, pay, [id, 6000])).n).toBe("CGC-202611-0002");
      expect(await refused(q, "select invoice_action($1,'void','Mistake')", [id])).toMatch(/has a payment/);
    }));
  it("resident money never goes below zero, never changes, and stays private", () =>
    as(db, user.billing, "aal2", async (q, root) => {
      const move = "select move_funds($1,$2,$3,current_date,'Haircut','Walter Finch') n";
      await q(move, [r.Walter, "deposit", 5000]);
      expect(await refused(q, move, [r.Walter, "withdrawal", 5001])).toMatch(/not enough money/);
      await q(move, [r.Walter, "withdrawal", 2000]);
      expect((await q("select balance_cents::int b from fund_entries order by b")).rows).toEqual([{ b: 3000 }, { b: 5000 }]);
      await q("savepoint s");
      await expect(root("update fund_entries set cents=1")).rejects.toThrow(/Signed records/);
      await q("rollback to s");
      for (const who of ["nurse", "manager", "caregiver", "other"] as const) { await become(q, who); for (const t of ["fund_entries", "rates", "invoices", "payments"]) expect((await q(`select 1 from ${t}`)).rowCount, `${who} ${t}`).toBe(0); }
    }));
});

describe("family portal", () => {
  const invite = async (q: Query, categories: string[]) => {
    const { t } = await one(q, "select invite_family($1,'other@demo.caresync.test','Daughter',$2,'Walter Finch') t", [r.Walter, categories]);
    await become(q, "other");
    await q("select accept_invitation($1,'Ingrid')", [t]);
  };
  it("shows one resident and only what was agreed", () =>
    as(db, user.manager, "aal2", async (q) => {
      const pdf = Buffer.from("%PDF-1.4").toString("base64");
      const add = "select add_document($1,$2,null,null,'admission_agreement',$3,'a.pdf','application/pdf',$4) id";
      const shared = (await one(q, add, [org, r.Walter, "Shared", pdf])).id, secret = (await one(q, add, [org, r.Walter, "Private", pdf])).id;
      await q("update documents set shared_family=true, family_must_sign=true where id=$1", [shared]);
      await q("insert into family_updates (organisation_id,resident_id,body) values ($1,$2,'Enjoyed the garden')", [org, r.Walter]);
      await q("insert into messages (organisation_id,facility_id,body) values ($1,$2,'Team only')", [org, f1]);
      await invite(q, ["documents"]);
      expect((await q("select resident_name from family_home($1)", [org])).rows).toEqual([{ resident_name: "Walt Demo-Finch" }]);
      for (const t of ["residents", "progress_notes", "vital_sets", "allergies", "messages", "family_updates", "medication_orders", "invoices", "tasks", "care_plans"]) expect((await q(`select 1 from ${t} where organisation_id=$1`, [org])).rowCount, t).toBe(0);
      expect((await q("select title from documents where organisation_id=$1", [org])).rows).toEqual([{ title: "Shared" }]);
      expect((await q("select 1 from open_document($1)", [secret])).rowCount).toBe(0);
      expect(await refused(q, "select sign_record('document',$1,'Ingrid Foss','staff')", [secret])).toMatch(/Not allowed/);
      await q("select sign_record('document',$1,'Ingrid Foss','staff')", [shared]);
      expect((await one(q, "select signer_role, method from signatures"))).toEqual({ signer_role: "family", method: "portal" });
      await become(q, "manager");
      await q("update family_access set ended_at=now()");
      await become(q, "other");
      expect((await q("select 1 from documents where organisation_id=$1", [org])).rowCount).toBe(0);
    }));
  it("needs the resident's consent, and staff with that email can't be family", () =>
    as(db, user.manager, "aal2", async (q) => {
      expect(await refused(q, "select invite_family($1,'a@b.test','Son','{updates}','')", [r.Walter])).toMatch(/permission to share/);
      expect(await refused(q, "select invite_family($1,'caregiver@demo.caresync.test','Son','{updates}','Walter')", [r.Walter])).toMatch(/already works here/);
      expect(await refused(q, "select invite_family($1,'a@b.test','Son','{updates}','June')", [r.June])).toMatch(/Not allowed/);
    }));
});

describe("compliance, tours and visits", () => {
  it("lists real gaps, and closes them when the work is done (workflow 14)", () =>
    as(db, user.manager, "aal2", async (q, root) => {
      await root("update facilities set created_at=now()-interval '3 months'");
      const gaps = async () => (await q("select item, facility_name f from compliance_gaps($1)", [org])).rows;
      let g = await gaps();
      expect(new Set(g.map((x) => x.f))).toEqual(new Set(["Cedar Grove House"]));
      expect(g.map((x) => x.item)).toEqual(expect.arrayContaining(["Walt Demo-Finch: no care plan in use", "Partial evacuation drill"]));
      await q("insert into drills (organisation_id,facility_id,kind,held_at,seconds,led_by,residents_present,staff_present) values ($1,$2,'full',now(),200,'Marcus','All','Lena')", [org, f1]);
      g = await gaps();
      expect(g.map((x) => x.item)).not.toContain("Partial evacuation drill");
      await become(q, "caregiver");
      expect(await gaps()).toEqual([]);
    }));
  it("a visitor can ask for a tour without seeing anything (workflow 4)", () =>
    as(db, null, "aal1", async (q, root) => {
      await root("update facilities set public_slug='cedar-grove' where id=$1", [f1]);
      expect((await q("select name from public_facility('cedar-grove')")).rows).toEqual([{ name: "Cedar Grove House" }]);
      await q("select request_tour('cedar-grove','Ann','253-555-0100','','My mother needs a home')");
      expect(await refused(q, "select 1 from inquiries")).toMatch(/permission denied/);
      await become(q, "manager"); await q("set local role authenticated");
      const { id } = await one(q, "select id from inquiries");
      expect(await refused(q, "update inquiries set stage='lost' where id=$1", [id])).toMatch(/check/);
      const res = (await one(q, "select admit_inquiry($1,'Mary','New') id", [id])).id;
      expect((await one(q, "select status from residents where id=$1", [res])).status).toBe("pre_admission");
    }));
  it("a home visit records the six facts, and exceptions need a reason", () =>
    as(db, user.manager, "aal2", async (q, root) => {
      await q("insert into visits (organisation_id,facility_id,resident_id,membership_id,service,starts_at,ends_at) values ($1,$2,$3,$4,'Personal care',now()-interval '1 hour',now()+interval '1 hour')", [org, f1, r.Walter, member.caregiver]);
      const { id } = await one(q, "select id from visits");
      expect(await refused(q, "select visit_check($1,47.2,-122.4)", [id])).toMatch(/Not allowed/);
      await become(q, "caregiver");
      await q("select visit_check($1,47.2,-122.4)", [id]);
      await root("update visits set in_at=now()-interval '1 hour'");
      await q("select visit_check($1,47.2,-122.4,'Went well')", [id]);
      const v = await one(q, "select * from visit_list($1,now()-interval '1 day',now()+interval '1 day')", [org]);
      expect(v).toMatchObject({ client: "Walter Demo-Finch", caregiver: "Lena Ortiz", service: "Personal care", problem: "Length differs" });
      await become(q, "manager");
      expect(await refused(q, "select approve_visit($1,'')", [id])).toMatch(/reason/);
      await q("select approve_visit($1,'Client asked to finish early')", [id]);
    }));
});

it("no new table shows anything to another organisation, billing-only staff or a signed-out visitor", async () => {
  const { rows } = await db.query("select relname t from pg_class c where relnamespace='public'::regnamespace and relkind='r' and exists (select 1 from pg_attribute where attrelid=c.oid and attname='organisation_id') and relname not in ('roles')");
  expect(rows.length).toBeGreaterThan(50);
  await as(db, user.manager, "aal2", async (q, root) => { // put something in the main tables first
    await root(`insert into messages (organisation_id,facility_id,body) values ('${org}','${f1}','x'); insert into credentials (organisation_id,membership_id,kind) values ('${org}','${member.caregiver}','CPR');
      insert into behavior_logs (organisation_id,resident_id,occurred_at,before_it,behavior,response,result) values ('${org}','${r.Walter}',now(),'a','b','c','d'); insert into tasks (organisation_id,facility_id,title,shifts) values ('${org}','${f1}','Task','{day}')`);
    await become(q, "other");
    for (const { t } of rows) expect((await q(`select ${t === "invitations" ? "id" : "*"} from ${t} where organisation_id=$1`, [org])).rowCount, t).toBe(0);
    expect(orgB).not.toBe(org);
  });
  await as(db, null, "aal1", async (q) => { for (const { t } of rows) expect(await refused(q, `select 1 from ${t}`), t).toMatch(/permission denied/); });
});

describe("forms, names and downloads", () => {
  it("keeps completed forms permanent and inside the home, and lets only administrators publish", () =>
    as(db, user.manager, "aal2", async (q) => {
      const make = "insert into form_templates (organisation_id,title,about,fields) values ($1,'Room check','facility','[{\"label\":\"Clean\"}]') returning id";
      expect(await refused(q, make, [org])).toMatch(/row-level/);
      await become(q, "admin"); const t = (await one(q, make, [org])).id;
      await become(q, "caregiver"); const fill = "insert into form_entries (organisation_id,template_id,facility_id,answers,signer_name) values ($1,$2,$3,'[]','Lena') returning id, author_name";
      expect((await one(q, fill, [org, t, f1])).author_name).toMatch(/Lena Ortiz/);
      expect(await refused(q, fill, [org, t, f2])).toMatch(/row-level/);
      expect(await refused(q, "update form_entries set signer_name='Someone else'")).toMatch(/denied/);
      await become(q, "other"); expect((await q("select 1 from form_entries")).rowCount).toBe(0);
      expect(await refused(q, fill, [orgB, t, f1])).toMatch(/row-level|foreign key/);
    }));
  it("shares coworkers' names only between people who share a home, and never with other organizations", () =>
    as(db, user.caregiver, "aal1", async (q) => {
      const names = async () => (await q("select display_name n from team($1)", [org])).rows.map((x) => x.n);
      expect(await names()).toContain("Marcus Hale");
      await become(q, "billing"); expect(await names()).toEqual([]);
      await become(q, "other"); expect(await names()).toEqual([]);
    }));
  it("logs every download and refuses people who can't see reports", () =>
    as(db, user.caregiver, "aal1", async (q) => {
      expect(await refused(q, "select log_download($1,'doses')", [org])).toMatch(/Not allowed/);
      await become(q, "admin"); await q("select log_download($1,'doses')", [org]);
      expect((await one(q, "select count(*)::int n from audit_log where table_name='download_doses'")).n).toBe(1);
    }));
});
