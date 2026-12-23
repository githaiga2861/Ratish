import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createDatabase } from "../support/database.mjs";
import { as, refused, type Query } from "./helpers";

let db: pg.Client;
type P = "admin" | "manager" | "nurse" | "caregiver" | "billing" | "other" | "platform";
const user = {} as Record<P, string>, member = {} as Record<P, string>, r = {} as Record<"Walter" | "Rosa" | "June" | "Edith" | "Harold", string>;
let org: string, f1: string;
beforeAll(async () => {
  db = new pg.Client(await createDatabase("caresync_test"));
  await db.connect();
  org = (await db.query("select id from organisations where name like '%Cedar%'")).rows[0].id;
  for (const x of (await db.query("select split_part(u.email,'@',1) k, u.id, m.id mid from auth.users u left join memberships m on m.user_id=u.id and m.organisation_id=$1", [org])).rows) { user[x.k as P] = x.id; member[x.k as P] = x.mid; }
  for (const x of (await db.query("select first_name k, id from residents")).rows) r[x.k as keyof typeof r] = x.id;
  f1 = (await db.query("select id from facilities where name='Cedar Grove House'")).rows[0].id;
});
afterAll(() => db?.end());
const become = (q: Query, who: P) => q("select set_config('request.jwt.claims',$1,true)", [JSON.stringify({ sub: user[who], role: "authenticated", aal: who === "caregiver" ? "aal1" : "aal2" })]);
const one = async (q: Query, sql: string, p: unknown[] = []) => (await q(sql, p)).rows[0];
const soon = "(now() at time zone 'America/Los_Angeles' + interval '5 minutes')::time(0)"; // a dose due in five minutes
const insert = (o: Record<string, unknown>) => {
  const v = { organisation_id: org, resident_id: r.Walter, drug: "Lisinopril", strength: "10 mg", form: "tablet", route: "by mouth", dose: "1 tablet", dose_quantity: 1, indication: "Blood pressure", prescriber: "Dr. Osei", help_level: "assist", start_on: "2026-01-01", ...o } as Record<string, unknown>;
  if (!v.prn && !v.times) v.times = ["TIME"];
  const keys = Object.keys(v), args = Object.values(v).filter((x) => !(Array.isArray(x) && x[0] === "TIME"));
  let n = 0;
  return [`insert into medication_orders (${keys}) values (${keys.map((k) => (Array.isArray(v[k]) && (v[k] as string[])[0] === "TIME" ? `array[${soon}]` : `$${++n}`))}) returning id`, args] as const;
};
/** Entered by the nurse, verified by the administrator, then viewed as `who`. */
async function order(q: Query, o: Record<string, unknown> = {}, who: P = "caregiver") {
  await become(q, "nurse");
  const [sql, args] = insert(o);
  const id = (await one(q, sql, args)).id as string;
  await become(q, "admin");
  await q("select verify_order($1)", [id]);
  await become(q, who);
  const at = (await q("select scheduled_at from doses_for_day($1) where order_id=$2", [org, id])).rows[0]?.scheduled_at;
  return { id, at };
}
const CHART = "select chart_dose($1,$2,$3,$4,$5) id";
const count = (q: Query, id: string) => one(q, "select on_hand::float n from medication_orders where id=$1", [id]).then((x) => x.n);

describe("medication orders", () => {
  it("reach the med pass only after a second person verifies them", () =>
    as(db, user.nurse, "aal2", async (q) => {
      const [sql, args] = insert({});
      const { id } = await one(q, sql, args);
      expect((await q("select 1 from doses_for_day($1)", [org])).rowCount).toBe(0);
      expect(await refused(q, CHART, [id, new Date(), "given", null, true])).toMatch(/not active/);
      expect(await refused(q, "select verify_order($1)", [id])).toMatch(/second person/);
      await become(q, "manager");
      expect(await refused(q, "select verify_order($1)", [id])).toMatch(/Not allowed/);
      await become(q, "admin");
      await q("select verify_order($1)", [id]);
      expect((await q("select state from doses_for_day($1)", [org])).rows).toEqual([{ state: "due" }]);
      expect(await refused(q, "update medication_orders set dose='2 tablets'")).toMatch(/permission denied/);
    }));
  it("stop on a recorded allergy until the prescriber's answer is written down", () =>
    as(db, user.nurse, "aal2", async (q) => {
      const [sql, args] = insert({ drug: "Penicillin V potassium" });
      expect(await refused(q, sql, args)).toMatch(/Allergy on record: Penicillin/);
      const [sql2, args2] = insert({ drug: "Penicillin V potassium", allergy_override: "Dr. Osei confirmed a past skin test was negative" });
      await q(sql2, args2);
      const [dup, dupArgs] = insert({ drug: "penicillin v potassium ", allergy_override: "Same answer as before" });
      expect(await refused(q, dup, dupArgs)).toMatch(/already has an order/);
    }));
  it("a change keeps the old order until the new one is verified", () =>
    as(db, user.nurse, "aal2", async (q) => {
      const old = await order(q, {}, "nurse");
      const [sql, args] = insert({ strength: "20 mg", replaces_id: old.id });
      const next = (await one(q, sql, args)).id;
      const status = async (id: string) => (await one(q, "select status from medication_orders where id=$1", [id])).status;
      expect([await status(old.id), await status(next)]).toEqual(["active", "entered"]);
      await become(q, "admin");
      await q("select verify_order($1)", [next]);
      expect([await status(old.id), await status(next)]).toEqual(["stopped", "active"]);
    }));
});

describe("charting a dose", () => {
  it("needs the five checks, happens once, and lowers the count", () =>
    as(db, user.nurse, "aal2", async (q) => {
      const o = await order(q, { on_hand: 10 });
      expect(await refused(q, CHART, [o.id, o.at, "given", null, false])).toMatch(/right resident, drug, dose, route and time/);
      await q(CHART, [o.id, o.at, "given", null, true]);
      expect(await count(q, o.id)).toBe(9);
      expect(await refused(q, CHART, [o.id, o.at, "given", null, true])).toMatch(/already charted/);
      const d = await one(q, "select state, charted_by from doses_for_day($1)", [org]);
      expect(d).toEqual({ state: "given", charted_by: "Lena Ortiz, Caregiver" });
      await refused(q, "update dose_records set outcome='refused'");
    }));
  it("a refusal needs a reason and alerts the nurse", () =>
    as(db, user.nurse, "aal2", async (q) => {
      const o = await order(q, { on_hand: 10 });
      expect(await refused(q, CHART, [o.id, o.at, "refused", "", false])).toMatch(/reason/);
      await q(CHART, [o.id, o.at, "refused", "Nausea", false]);
      expect(await count(q, o.id)).toBe(10);
      await become(q, "nurse");
      expect((await one(q, "select summary from clinical_alerts")).summary).toBe("Lisinopril refused: Nausea");
    }));
  it("outside the time window needs a reason, and made-up times are refused", () =>
    as(db, user.nurse, "aal2", async (q, root) => {
      const o = await order(q, {});
      await root("update medication_orders set verified_at=now()-interval '3 days', times=array[(now() at time zone 'America/Los_Angeles' - interval '2 hours')::time(0)]");
      const day = (await q("select scheduled_at, state from doses_for_day($1)", [org])).rows[0] ?? (await q("select scheduled_at, state from doses_for_day($1,(now() at time zone 'America/Los_Angeles')::date-1)", [org])).rows[0];
      expect(day.state).toBe("late");
      expect(await refused(q, CHART, [o.id, day.scheduled_at, "given", null, true])).toMatch(/outside the time window/);
      expect(await refused(q, CHART, [o.id, new Date(), "given", null, true])).toMatch(/no dose at that time/);
      await q(CHART, [o.id, day.scheduled_at, "given", "Was in the shower", true]);
    }));
  it("asks for the vital sign first when the order says so", () =>
    as(db, user.nurse, "aal2", async (q) => {
      const o = await order(q, { vital_key: "systolic" });
      expect(await refused(q, CHART, [o.id, o.at, "given", null, true])).toMatch(/Take this first: systolic/);
      await q("select record_vitals($1,now(),'{\"systolic\":130,\"diastolic\":80}')", [r.Walter]);
      await q(CHART, [o.id, o.at, "given", null, true]);
    }));
  it("can't be given to someone in the hospital, or by someone not assigned", () =>
    as(db, user.nurse, "aal2", async (q, root) => {
      const o = await order(q, {});
      await root("update residents set status='hospital' where id=$1", [r.Walter]);
      expect(await refused(q, CHART, [o.id, o.at, "given", null, true])).toMatch(/away/);
      await q(CHART, [o.id, o.at, "away", null, false]);
      await root("update residents set status='active' where id=$1", [r.Walter]);
      await root("update resident_assignments set ended_at=now()");
      expect(await refused(q, CHART, [o.id, o.at, "given", null, true])).toMatch(/Not allowed/);
      await become(q, "other");
      expect(await refused(q, CHART, [o.id, o.at, "given", null, true])).toMatch(/Not allowed/);
    }));
  it("a mistake is struck out, the count goes back, and the dose can be charted again", () =>
    as(db, user.nurse, "aal2", async (q) => {
      const o = await order(q, { on_hand: 5 });
      const { id } = await one(q, CHART, [o.id, o.at, "given", null, true]);
      await q("select void_dose($1,'Wrong resident on screen')", [id]);
      expect(await count(q, o.id)).toBe(5);
      await q(CHART, [o.id, o.at, "given", null, true]);
      expect((await q("select 1 from dose_records")).rowCount).toBe(2);
    }));
});

describe("as-needed medication", () => {
  const prn = { prn: true, times: [] as string[], prn_reason: "Pain", prn_max_24h: 2, prn_min_hours: 4, drug: "Acetaminophen", strength: "500 mg", indication: "Pain" };
  it("holds the gap and the daily limit, then asks how it worked", () =>
    as(db, user.nurse, "aal2", async (q, root) => {
      const o = await order(q, prn);
      expect(await refused(q, CHART, [o.id, null, "given", null, true])).toMatch(/why it is needed/);
      const { id } = await one(q, CHART, [o.id, null, "given", "Back pain 6/10", true]);
      expect(await refused(q, CHART, [o.id, null, "given", "Still sore", true])).toMatch(/Too soon/);
      await root("update dose_records set charted_at=now()-interval '5 hours'");
      await q(CHART, [o.id, null, "given", "Back pain", true]);
      await root("update dose_records set charted_at=charted_at-interval '5 hours'");
      expect(await refused(q, CHART, [o.id, null, "given", "Back pain", true])).toMatch(/limit for 24 hours/);
      await q("select follow_up_dose($1,false,'Pain still 6/10')", [id]);
      await become(q, "nurse");
      expect((await one(q, "select summary from clinical_alerts")).summary).toMatch(/did not help/);
    }));
});

describe("controlled drugs", () => {
  it("need two people for every count and every change", () =>
    as(db, user.nurse, "aal2", async (q) => {
      const o = await order(q, { controlled: true, on_hand: 30, drug: "Oxycodone" }, "nurse");
      const { id } = await one(q, "select record_stock($1,'count',30) id", [o.id]);
      expect(await refused(q, "select witness_stock($1)", [id])).toMatch(/second person/);
      await become(q, "caregiver");
      await q("select witness_stock($1)", [id]);
      const bad = (await one(q, "select record_stock($1,'count',28) id", [o.id])).id;
      await become(q, "nurse");
      expect((await q("select 1 from clinical_alerts")).rowCount).toBe(0);
      await q("select witness_stock($1)", [bad]);
      expect((await one(q, "select severity, summary from clinical_alerts"))).toEqual({ severity: "critical", summary: "Controlled drug count is wrong: Oxycodone, counted 28, expected 30" });
      expect(await count(q, o.id)).toBe(30); // stays until someone explains it
      expect(await refused(q, "select record_stock($1,'destroyed',2,'')", [o.id])).toMatch(/reason/);
      const gone = (await one(q, "select record_stock($1,'destroyed',2,'Dropped') id", [o.id])).id;
      expect(await count(q, o.id)).toBe(30);
      await become(q, "admin");
      await q("select witness_stock($1)", [gone]);
      expect(await count(q, o.id)).toBe(28);
    }));
  it("can't be charted when the count says none are left", () =>
    as(db, user.nurse, "aal2", async (q) => {
      const o = await order(q, { controlled: true, on_hand: 0, drug: "Oxycodone" });
      expect(await refused(q, CHART, [o.id, o.at, "given", null, true])).toMatch(/none left/);
    }));
});

describe("nurse delegation (workflow 7)", () => {
  const insulin = { drug: "Insulin glargine", strength: "100 units/mL", form: "pen", route: "under the skin", dose: "10 units", indication: "Diabetes", help_level: "administer", delegation_task: "insulin" };
  const delegate = "select create_delegation($1,$2,$3,'Give ten units at bedtime, rotate sites','Stable and predictable condition','Walter Finch',current_date,$4,$5,current_date,current_date+$6::int) id";
  it("only the caregiver the nurse chose can chart insulin, and only while it lasts", () =>
    as(db, user.nurse, "aal2", async (q) => {
      const o = await order(q, insulin);
      expect(await refused(q, CHART, [o.id, o.at, "given", null, true])).toMatch(/nurse must delegate/);
      await become(q, "admin");
      expect(await refused(q, CHART, [o.id, o.at, "given", null, true])).toMatch(/nurse must delegate/);
      expect(await refused(q, delegate, [r.Walter, member.caregiver, "insulin", "2026-01-05", "2026-01-06", 14])).toMatch(/Not allowed/); // not even an administrator
      await become(q, "nurse");
      const { id } = await one(q, delegate, [r.Walter, member.caregiver, "insulin", "2026-01-05", "2026-01-06", 14]);
      await become(q, "manager");
      expect(await refused(q, CHART, [o.id, o.at, "given", null, true])).toMatch(/nurse must delegate/);
      await become(q, "caregiver");
      const dose = (await one(q, CHART, [o.id, o.at, "given", null, true])).id;
      expect((await one(q, "select delegation_id from dose_records where id=$1", [dose])).delegation_id).toBe(id);
      await q("select void_dose($1,'Testing the next step')", [dose]);
      await become(q, "nurse");
      await q("select rescind_delegation($1,'Resident is no longer stable')", [id]);
      await become(q, "caregiver");
      expect(await refused(q, CHART, [o.id, o.at, "given", null, true])).toMatch(/nurse must delegate/);
    }));
  it("checks training, and visits insulin within two weeks for the first four", () =>
    as(db, user.nurse, "aal2", async (q, root) => {
      const args = (task: string, core: string | null, diabetes: string | null, next: number) => [r.Walter, member.caregiver, task, core, diabetes, next];
      expect(await refused(q, delegate, args("insulin", null, null, 14))).toMatch(/Core delegation training/);
      expect(await refused(q, delegate, args("insulin", "2026-01-05", null, 14))).toMatch(/diabetes training/);
      expect(await refused(q, delegate, args("insulin", "2026-01-05", "2026-01-06", 15))).toMatch(/two weeks/);
      expect(await refused(q, delegate, args("topical", "2026-01-05", null, 91))).toMatch(/90 days/);
      await q(delegate, args("topical", "2026-01-05", null, 90));
      const { id } = await one(q, delegate, args("insulin", "2026-01-05", "2026-01-06", 14));
      const visit = "select record_delegation_visit($1,current_date,'Good technique',current_date+$2::int)";
      expect(await refused(q, visit, [id, 15])).toMatch(/too far/);
      await root("alter table delegations disable trigger all; update delegations set started_on=current_date-28 where task='insulin'; alter table delegations enable trigger all");
      expect(await refused(q, visit, [id, 91])).toMatch(/too far/);
      await q(visit, [id, 90]); // after four weeks the 90-day rule applies
      expect(await refused(q, delegate, args("topical", "2026-01-05", null, 90))).toMatch(/already delegated/);
    }));
});

describe("care plans and tasks (workflow 5)", () => {
  const item = "insert into care_plan_items (organisation_id,plan_id,resident_id,section,need,intervention,shifts) values ($1,$2,$3,'bathing','Needs help washing','Help with a morning shower','{day,evening,night}') returning id";
  it("an active plan creates tasks, and a new version replaces them", () =>
    as(db, user.nurse, "aal2", async (q) => {
      const plan = (await one(q, "select revise_care_plan($1) id", [r.Walter])).id;
      expect(await refused(q, "select activate_care_plan($1,current_date+300)", [plan])).toMatch(/at least one need/);
      await q(item, [org, plan, r.Walter]);
      expect(await refused(q, "select activate_care_plan($1,current_date+400)", [plan])).toMatch(/within 12 months/);
      await q("select activate_care_plan($1,current_date+300)", [plan]);
      expect(await refused(q, "update care_plan_items set need='Changed it'")).toMatch(/Only a draft/);
      expect(await refused(q, "delete from care_plan_items")).toMatch(/Only a draft/);
      await q("select sign_record('care_plan',$1,'Claire Finch','representative')", [plan]);
      await become(q, "caregiver");
      const t = (await q("select * from shift_tasks($1)", [org])).rows;
      expect(t.map((x) => x.title)).toEqual(["Help with a morning shower"]);
      const done = "select complete_task($1,$2,$3,$4,$5)", at = [t[0].task_id, t[0].on_date, t[0].shift];
      expect(await refused(q, done, [...at, "not_done", ""])).toMatch(/why/);
      await q(done, [...at, "done", null]);
      expect(await refused(q, done, [...at, "done", null])).toMatch(/already charted/);
      await become(q, "nurse");
      const v2 = (await one(q, "select revise_care_plan($1) id", [r.Walter])).id;
      await q("update care_plan_items set intervention='Help with an evening bath' where plan_id=$1", [v2]);
      await q("select activate_care_plan($1,current_date+300)", [v2]);
      expect((await q("select title from shift_tasks($1)", [org])).rows).toEqual([{ title: "Help with an evening bath" }]);
      expect((await q("select version, status from care_plans order by 1")).rows).toEqual([{ version: 1, status: "superseded" }, { version: 2, status: "active" }]);
    }));
  it("dates tasks, delegations and discharges by the home's clock, not the server's", () =>
    as(db, user.manager, "aal2", async (q, root) => {
      const zone = new Date().getUTCHours() < 12 ? "Etc/GMT+12" : "Pacific/Kiritimati"; // a place where it is another day right now
      await root("update facilities set timezone=$1", [zone]);
      const local = (await one(q, "select (now() at time zone $1)::date::text d", [zone])).d;
      expect(local).not.toBe((await one(q, "select current_date::text d")).d);
      await q("insert into tasks (organisation_id,facility_id,resident_id,title,shifts) values ($1,$2,null,'Check fridge','{day,evening,night}')", [org, f1]);
      expect((await q("select title from shift_tasks($1)", [org])).rows).toEqual([{ title: "Check fridge" }]);
      await q("update residents set status='discharged' where id=$1", [r.Rosa]);
      expect((await one(q, "select discharged_on::text d from residents where id=$1", [r.Rosa])).d).toBe(local);
    }));
  it("caregivers can't write plans or chart for residents who aren't theirs", () =>
    as(db, user.manager, "aal2", async (q) => {
      await q("insert into tasks (organisation_id,facility_id,resident_id,title,shifts) values ($1,$2,$3,'For Rosa','{day,evening,night}'),($1,$2,null,'Check fridge','{day,evening,night}')", [org, f1, r.Rosa]);
      const rosa = (await q("select * from shift_tasks($1) where title='For Rosa'", [org])).rows[0];
      await become(q, "caregiver");
      expect(await refused(q, "select revise_care_plan($1)", [r.Walter])).toMatch(/Not allowed/);
      const mine = (await q("select * from shift_tasks($1)", [org])).rows;
      expect(mine.map((x) => x.title)).toEqual(["Check fridge"]);
      expect(await refused(q, "select complete_task($1,$2,$3,'done')", [rosa.task_id, rosa.on_date, rosa.shift])).toMatch(/Not allowed/);
      await q("select complete_task($1,$2,$3,'done')", [mine[0].task_id, mine[0].on_date, mine[0].shift]);
      await become(q, "billing");
      expect(await refused(q, "select complete_task($1,$2,$3,'done')", [mine[0].task_id, mine[0].on_date, mine[0].shift])).toMatch(/Not allowed/);
    }));
});

describe("documents", () => {
  const add = "select add_document($1,$2,null,null,'physician_orders','Orders','orders.pdf',$3,$4) id", pdf = Buffer.from("%PDF-1.4 test").toString("base64");
  it("are checked by content, versioned, and opened only by those allowed", () =>
    as(db, user.nurse, "aal2", async (q) => {
      expect(await refused(q, add, [org, r.Rosa, "application/pdf", Buffer.from("<script>").toString("base64")])).toMatch(/not the type/);
      const { id } = await one(q, add, [org, r.Rosa, "application/pdf", pdf]);
      expect(Buffer.from((await one(q, "select base64 from open_document($1)", [id])).base64, "base64").toString()).toBe("%PDF-1.4 test");
      expect(await refused(q, "select * from app.document_files")).toMatch(/permission denied/);
      for (const who of ["caregiver", "billing", "other"] as const) { await become(q, who); expect((await q("select 1 from open_document($1)", [id])).rowCount, who).toBe(0); expect((await q("select 1 from documents")).rowCount, who).toBe(0); }
      await become(q, "caregiver");
      expect(await refused(q, add, [org, r.Walter, "application/pdf", pdf])).toMatch(/Not allowed/);
    }));
});
