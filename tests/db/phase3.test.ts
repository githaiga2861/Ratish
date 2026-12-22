import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createDatabase } from "../support/database.mjs";
import { as, refused, type Query } from "./helpers";

let db: pg.Client;
type Person = "admin" | "manager" | "nurse" | "caregiver" | "billing" | "other" | "platform";
const user = {} as Record<Person, string>, r = {} as Record<"Walter" | "Rosa" | "June" | "Edith" | "Harold", string>;
let org: string, orgB: string, f1: string, f2: string;
beforeAll(async () => {
  db = new pg.Client(await createDatabase("caresync_test"));
  await db.connect();
  for (const x of (await db.query("select split_part(email,'@',1) k, id from auth.users")).rows) user[x.k as Person] = x.id;
  for (const x of (await db.query("select first_name k, id from residents")).rows) r[x.k as keyof typeof r] = x.id;
  org = (await db.query("select id from organisations where name like '%Cedar%'")).rows[0].id;
  orgB = (await db.query("select id from organisations where name like '%Birch%'")).rows[0].id;
  f1 = (await db.query("select id from facilities where name='Cedar Grove House'")).rows[0].id;
  f2 = (await db.query("select id from facilities where name='Alder Court'")).rows[0].id;
});
afterAll(() => db?.end());
const become = (q: Query, who: Person, aal = "aal2") => q("select set_config('request.jwt.claims',$1,true)", [JSON.stringify({ sub: user[who], role: "authenticated", aal })]);
const NOTE = "insert into progress_notes (organisation_id,resident_id,flag,body) values ($1,$2,$3,$4) returning *";
const vitals = (q: Query, id: string, readings: object, at = "now()") => q(`select record_vitals($1,${at},$2) a`, [id, readings]).then((x) => x.rows[0].a as string[]);
const incident = async (q: Query, kind: string, resident: string | null = r.Walter, facility = f1) =>
  (await q("insert into incidents (organisation_id,facility_id,resident_id,occurred_at,place,kind,injury,description,immediate_action) values ($1,$2,$3,now(),'Hallway',$4,'none','Found sitting on the floor','Helped up') returning *", [org, facility, resident, kind])).rows[0];
const notice = "insert into incident_notices (organisation_id,incident_id,party,outcome,method,notified_at,reason) values ($1,$2,$3,$4,$5,$6,$7)";
const told = (q: Query, id: string, party: string) => q(notice, [org, id, party, "notified", "phone", new Date(), null]);
const skip = [`not_needed`, null, null, "Resident is private pay"];

describe("progress notes", () => {
  it("are signed by the writer, whatever the request says, and can't be changed by anyone", () =>
    as(db, user.caregiver, "aal1", async (q, root) => {
      const n = (await q(NOTE, [org, r.Walter, "routine", "Slept well"])).rows[0];
      expect(n).toMatchObject({ author_id: user.caregiver, author_name: "Lena Ortiz, Caregiver", facility_id: f1 });
      expect(n.content_hash).toMatch(/^[0-9a-f]{64}$/);
      await refused(q, "insert into progress_notes (organisation_id,resident_id,body,author_name) values ($1,$2,'x','Someone else')", [org, r.Walter]);
      expect(await refused(q, "update progress_notes set body='changed'")).toMatch(/permission denied/);
      await q("savepoint s");
      await expect(root("update progress_notes set body='changed'")).rejects.toThrow(/Signed records/);
      await q("rollback to s");
      await expect(root("delete from progress_notes")).rejects.toThrow(/Signed records/);
      await q("rollback to s");
    }));
  it("have no limit per shift, and are amended with a reason", () =>
    as(db, user.caregiver, "aal1", async (q) => {
      const first = (await q(NOTE, [org, r.Walter, "routine", "One"])).rows[0];
      for (const t of ["Two", "Three", "Four"]) await q(NOTE, [org, r.Walter, "routine", t]);
      const amend = "insert into progress_notes (organisation_id,resident_id,body,amends_id,amendment_reason) values ($1,$2,'Fixed',$3,$4) returning id, shift_date";
      expect(await refused(q, amend, [org, r.Walter, first.id, " "])).toMatch(/reason/);
      const a = (await q(amend, [org, r.Walter, first.id, "Wrong time"])).rows[0];
      expect(await refused(q, amend, [org, r.Walter, a.id, "Again"])).toMatch(/Amend the original/);
      const line = (await q("select * from resident_timeline($1)", [r.Walter])).rows.find((x) => x.id === first.id);
      expect(line.data.amendments).toMatchObject([{ body: "Fixed", reason: "Wrong time" }]);
    }));
  it("follow resident assignment, facility and organisation", async () => {
    await as(db, user.caregiver, "aal1", (q) => refused(q, NOTE, [org, r.Rosa, "routine", "x"]));
    await as(db, user.manager, "aal2", (q) => refused(q, NOTE, [org, r.June, "routine", "x"]));
    await as(db, user.billing, "aal2", async (q) => { await refused(q, NOTE, [org, r.Walter, "routine", "x"]); expect((await q("select 1 from progress_notes")).rowCount).toBe(0); });
    await as(db, user.other, "aal2", async (q) => {
      expect(await refused(q, NOTE, [orgB, r.Walter, "routine", "x"])).toMatch(/not found/);
      await q(NOTE, [orgB, r.Edith, "critical", "Org B only"]);
      await vitals(q, r.Edith, { pulse: 150 });
      await become(q, "admin");
      for (const t of ["progress_notes", "vital_sets", "vital_readings", "clinical_alerts"]) expect((await q(`select 1 from ${t} where organisation_id=$1`, [orgB])).rowCount, t).toBe(0);
      expect((await q("select 1 from resident_timeline($1)", [r.Edith])).rowCount).toBe(0);
      expect(await refused(q, "select record_vitals($1,now(),'{\"pulse\":70}')", [r.Edith])).toMatch(/Not allowed/);
    });
  });
  it("put night notes on the day the shift began, in the home's time zone", async () => {
    const at = async (t: string) => (await db.query("select shift, shift_date::text d from app.shift_at($1,$2)", [f1, t])).rows[0];
    expect(await at("2026-12-22T10:00:00Z")).toEqual({ shift: "night", d: "2026-12-21" }); // 2 AM Pacific
    expect(await at("2026-12-22T15:00:00Z")).toEqual({ shift: "day", d: "2026-12-22" });
    expect(await at("2026-12-23T07:30:00Z")).toEqual({ shift: "night", d: "2026-12-22" });
    expect(await at("2026-07-01T14:00:00Z")).toEqual({ shift: "day", d: "2026-07-01" }); // 7 AM in summer time
  });
  it("are expected per shift or per day, as each organisation chooses", () =>
    as(db, user.admin, "aal2", async (q, root) => {
      const due = async () => (await q("select resident_name n from notes_expected($1)", [org])).rows.map((x) => x.n);
      expect(await due()).toEqual(["June Demo-Abbott", "Rosa Demo-Lind", "Walt Demo-Finch"]); // not Harold, who is in hospital
      await q(NOTE, [org, r.Walter, "routine", "Done"]);
      expect(await due()).not.toContain("Walt Demo-Finch");
      const now = (await root("select shift from app.shift_at($1,now())", [f1])).rows[0].shift;
      const other = now === "day" ? "evening" : "day";
      await q("insert into progress_notes (organisation_id,resident_id,body,shift) values ($1,$2,'Other shift',$3)", [org, r.Rosa, other]);
      expect(await due()).toContain("Rosa Demo-Lind");
      if (now !== "night") { // the same calendar day only when neither is a night shift
        await q("update organisations set note_expectation='per_day' where id=$1", [org]);
        expect(await due()).not.toContain("Rosa Demo-Lind");
      }
    }));
});

describe("vitals", () => {
  it("raise an alert outside the limits, using the resident's own limits when set", () =>
    as(db, user.nurse, "aal2", async (q) => {
      expect(await vitals(q, r.Walter, { systolic: 120, diastolic: 80 })).toEqual([]);
      expect(await vitals(q, r.Walter, { systolic: 165, diastolic: 95 })).toEqual(["Systolic blood pressure 165 mmHg, above 160"]);
      await q("select set_vital_limit($1,'systolic',null,170)", [r.Walter]);
      expect(await vitals(q, r.Walter, { systolic: 165, diastolic: 95 })).toEqual([]);
      expect(await vitals(q, r.Walter, { systolic: 85, diastolic: 55 })).toEqual([]); // no lower limit was set, on purpose
      expect(await vitals(q, r.Walter, { oxygen: 89 })).toHaveLength(1);
      expect(await vitals(q, r.Walter, { oxygen: 90 })).toEqual([]);
      expect((await q("select 1 from clinical_alerts")).rowCount).toBe(2);
    }));
  it("notice a 5% weight change within 30 days only, and ignore mistaken entries", () =>
    as(db, user.nurse, "aal2", async (q) => {
      expect(await vitals(q, r.Walter, { weight: 200 }, "now()-interval '40 days'")).toEqual([]);
      expect(await vitals(q, r.Walter, { weight: 160 }, "now()-interval '29 days'")).toEqual(["Weight changed from 200 to 160 lb within 30 days"]);
      expect(await vitals(q, r.Walter, { weight: 153 })).toEqual([]);
      expect(await vitals(q, r.Walter, { weight: 152 })).toHaveLength(1);
      await q("select void_vitals(id,'Wrong scale') from vital_sets where taken_at < now()-interval '20 days' and voided_at is null");
      expect(await vitals(q, r.Walter, { weight: 152 })).toEqual([]);
    }));
  it("refuse impossible numbers and half a blood pressure", () =>
    as(db, user.nurse, "aal2", async (q) => {
      const bad = (x: object, at = "now()") => refused(q, `select record_vitals($1,${at},$2)`, [r.Walter, x]);
      expect(await bad({ temperature: 986 })).toMatch(/typing mistake/);
      expect(await bad({ systolic: 120 })).toMatch(/both/);
      expect(await bad({ systolic: 80, diastolic: 120 })).toMatch(/higher/);
      expect(await bad({})).toMatch(/at least one/);
      expect(await bad({ made_up: 1 })).toMatch(/Unknown/);
      expect(await bad({ pulse: 70 }, "now()+interval '1 hour'")).toMatch(/future/);
      expect((await q("select 1 from vital_sets")).rowCount).toBe(0);
    }));
  it("are struck out with a reason, never erased, and only by the writer or a reviewer", () =>
    as(db, user.caregiver, "aal1", async (q) => {
      await vitals(q, r.Walter, { pulse: 150 });
      const id = (await q("select id from vital_sets")).rows[0].id;
      expect(await refused(q, "select void_vitals($1,'')", [id])).toMatch(/reason/);
      await q("select void_vitals($1,'Read the wrong line')", [id]);
      expect((await q("select value::int v from vital_readings where set_id=$1", [id])).rows).toEqual([{ v: 150 }]);
      await become(q, "nurse");
      expect((await q("select status, follow_up from clinical_alerts where vital_set_id=$1", [id])).rows[0]).toMatchObject({ status: "resolved" });
      await vitals(q, r.Walter, { pulse: 70 });
      await become(q, "caregiver", "aal1");
      expect(await refused(q, "select void_vitals(id,'Not mine') from vital_sets where voided_at is null")).toMatch(/Not allowed/);
      expect(await refused(q, "select set_vital_limit($1,'pulse',10,200)", [r.Walter])).toMatch(/Not allowed/);
    }));
});

describe("alerts", () => {
  it("reach reviewers, not caregivers, and stay until a follow-up is written", () =>
    as(db, user.caregiver, "aal1", async (q) => {
      await q(NOTE, [org, r.Walter, "critical", "Short of breath"]);
      expect((await q("select 1 from clinical_alerts")).rowCount).toBe(0);
      expect((await q("select email from reviewer_emails($1,$2) order by 1", [org, f1])).rows.map((x) => x.email.split("@")[0])).toEqual(["admin", "manager", "nurse"]);
      await become(q, "nurse");
      const id = (await q("select id from clinical_alerts")).rows[0].id;
      await q("select acknowledge_alert($1)", [id]);
      expect(await refused(q, "select resolve_alert($1,' ')", [id])).toMatch(/Write what was done/);
      await become(q, "caregiver", "aal1");
      expect(await refused(q, "select resolve_alert($1,'Fine now')", [id])).toMatch(/Not allowed/);
      await become(q, "nurse");
      await q("select resolve_alert($1,'Seen by doctor, new inhaler')", [id]);
      expect((await q("select status, resolved_by_name from clinical_alerts")).rows[0]).toEqual({ status: "resolved", resolved_by_name: "Priya Raman, RN, Registered Nurse" });
      expect(await refused(q, "update clinical_alerts set status='open'")).toMatch(/permission denied/);
    }));
  it("only reach the facility they belong to", () =>
    as(db, user.admin, "aal2", async (q) => {
      await q(NOTE, [org, r.June, "critical", "Alder Court"]);
      expect((await q("select 1 from reviewer_emails($1,$2)", [org, f2])).rowCount).toBe(1); // the nurse. The manager runs the other home.
      await become(q, "manager");
      expect((await q("select 1 from clinical_alerts")).rowCount).toBe(0);
    }));
});

describe("incidents", () => {
  it("a caregiver reports one, sees only their own, and can't investigate or close it", () =>
    as(db, user.caregiver, "aal1", async (q) => {
      const i = await incident(q, "fall");
      expect(i.author_name).toBe("Lena Ortiz, Caregiver");
      await told(q, i.id, "family");
      expect(await refused(q, "select close_incident($1)", [i.id])).toMatch(/Not allowed/);
      expect((await q("update incidents set investigation='x' where id=$1", [i.id])).rowCount).toBe(0);
      await expect(incident(q, "fall", r.Rosa)).rejects.toThrow(/not found/);
    }));
  it("a caregiver doesn't see a colleague's report", () =>
    as(db, user.manager, "aal2", async (q) => {
      const i = await incident(q, "fall");
      await become(q, "caregiver", "aal1");
      expect((await q("select 1 from incidents")).rowCount).toBe(0);
      await refused(q, notice, [org, i.id, "family", ...skip]);
    }));
  it("the original report can't be changed, even by the database owner", () =>
    as(db, user.manager, "aal2", async (q, root) => {
      const i = await incident(q, "fall");
      expect(await refused(q, "update incidents set description='Nothing happened at all'")).toMatch(/permission denied/);
      await q("savepoint s");
      await expect(root("update incidents set description='Nothing happened at all' where id=$1", [i.id])).rejects.toThrow(/original report/);
      await q("rollback to s");
    }));
  it("can't be closed until everyone is told and the follow-up is written, then is locked", () =>
    as(db, user.manager, "aal2", async (q) => {
      const { id } = await incident(q, "fall");
      const close = () => refused(q, "select close_incident($1)", [id]);
      expect(await close()).toMatch(/family.*provider.*case manager.*dshs|family/);
      for (const p of ["family", "provider"]) await told(q, id, p);
      for (const p of ["case_manager", "dshs"]) await q(notice, [org, id, p, ...skip]);
      expect(await close()).toMatch(/investigation/);
      await q("update incidents set investigation='Loose rug', corrective_action='Rug removed' where id=$1", [id]);
      await q("select close_incident($1)", [id]);
      expect(await refused(q, "update incidents set investigation='Other' where id=$1", [id])).toMatch(/closed/);
      expect(await refused(q, notice, [org, id, "family", ...skip])).toMatch(/closed/);
    }));
  it.each([
    ["sexual_assault", ["dshs", "law_enforcement"], []],
    ["abuse_or_neglect", ["dshs"], ["law_enforcement"]],
    ["physical_assault", ["dshs"], ["law_enforcement"]], // RCW 74.34.035 has a narrow exception, so a reason is accepted
    ["missing_resident", ["dshs"], ["law_enforcement"]],
    ["outbreak", ["dshs", "public_health"], []],
    ["death", [], ["dshs", "coroner", "law_enforcement"]],
  ])("%s: %j must be told, %j may be explained", (kind, must, may) =>
    as(db, user.manager, "aal2", async (q) => {
      const { id } = await incident(q, kind);
      for (const p of must) expect(await refused(q, notice, [org, id, p, ...skip])).toMatch(/required/);
      for (const p of may) await q(notice, [org, id, p, ...skip]);
      const all = (await q("select party from incident_requirements($1,true)", [kind])).rows.map((x) => x.party);
      expect(all).toEqual(expect.arrayContaining([...must, ...may, "family", "provider", "case_manager"]));
    }));
  it("can be about the home rather than a resident", () =>
    as(db, user.manager, "aal2", async (q) => {
      const { id } = await incident(q, "evacuation", null);
      expect((await q("select party from incident_requirements('evacuation',false)")).rows).toEqual([{ party: "dshs" }]);
      await told(q, id, "dshs");
      await expect(incident(q, "property", null, f2)).rejects.toThrow(/row-level/);
    }));
});

describe("resident record", () => {
  it("adding an allergy withdraws 'no known allergies'", () =>
    as(db, user.nurse, "aal2", async (q) => {
      await q("update residents set no_known_allergies=true where id=$1", [r.Rosa]);
      await q("insert into allergies (organisation_id,resident_id,substance,kind,severity) values ($1,$2,'Peanuts','food','severe')", [org, r.Rosa]);
      expect((await q("select no_known_allergies n from residents where id=$1", [r.Rosa])).rows[0].n).toBe(false);
      expect(await refused(q, "insert into allergies (organisation_id,resident_id,substance,kind,severity) values ($1,$2,'X','food','mild')", [orgB, r.Rosa])).toMatch(/row-level/);
    }));
  it("closes on discharge, keeps everything readable, and reopens only by readmission", () =>
    as(db, user.manager, "aal2", async (q, root) => {
      await q("update residents set status='discharged' where id=$1", [r.Walter]);
      expect((await q("select discharged_on from residents where id=$1", [r.Walter])).rows[0].discharged_on).not.toBeNull();
      expect(await refused(q, "update residents set room='9' where id=$1", [r.Walter])).toMatch(/record is closed/);
      expect((await q("update allergies set removed_at=now() where resident_id=$1", [r.Walter])).rowCount).toBe(0);
      await q(NOTE, [org, r.Walter, "routine", "Left with his daughter"]); // the last notes can still be finished
      await root("alter table residents disable trigger status_rules; update residents set discharged_on=current_date-4 where first_name='Walter'; alter table residents enable trigger status_rules");
      expect(await refused(q, NOTE, [org, r.Walter, "routine", "Too late"])).toMatch(/record is closed/);
      expect((await q("select 1 from resident_timeline($1)", [r.Walter])).rowCount).toBe(2);
      await q("update residents set status='active' where id=$1", [r.Walter]);
      expect((await q("select discharged_on from residents where id=$1", [r.Walter])).rows[0].discharged_on).toBeNull();
    }));
  it("a caregiver reads the profile but can't change it", () =>
    as(db, user.caregiver, "aal1", async (q) => {
      expect((await q("select substance from allergies")).rows).toEqual([{ substance: "Penicillin" }]);
      expect((await q("update allergies set removed_at=now()")).rowCount).toBe(0);
      expect((await q("update residents set code_status='full_code'")).rowCount).toBe(0);
    }));
  it("nothing can be added when the subscription has lapsed, but all of it can be read", () =>
    as(db, user.nurse, "aal2", async (q, root) => {
      await root("update subscriptions set status='canceled' where organisation_id=$1", [org]);
      await refused(q, NOTE, [org, r.Walter, "routine", "x"]);
      expect(await refused(q, "select record_vitals($1,now(),'{\"pulse\":70}')", [r.Walter])).toMatch(/Not allowed/);
      expect((await q("select 1 from progress_notes")).rowCount).toBe(1);
    }));
});

it("updating an existing project gives the same database as a new one", async () => {
  const shape = `select 'col' k, table_name||'.'||column_name||' '||data_type||coalesce(column_default,'') v from information_schema.columns where table_schema in ('public','app')
    union all select 'fn', oid::regprocedure::text||md5(prosrc)||coalesce(proacl::text,'') from pg_proc where pronamespace in ('public'::regnamespace,'app'::regnamespace)
    union all select 'pol', tablename||policyname||coalesce(qual,'')||coalesce(with_check,'') from pg_policies where schemaname='public'
    union all select 'trg', tgrelid::regclass||tgname from pg_trigger where not tgisinternal
    union all select 'grant', grantee||table_name||privilege_type||coalesce(column_name,'') from information_schema.column_privileges where table_schema='public' and grantee in ('anon','authenticated')
    union all select 'rp', r.key||p.permission_key||p.scope from public.role_permissions p join public.roles r on r.id=p.role_id order by 1,2`;
  const upgraded = new pg.Client(await createDatabase("caresync_upgrade", { upgrade: true }));
  await upgraded.connect();
  try { expect((await upgraded.query(shape)).rows).toEqual((await db.query(shape)).rows); } finally { await upgraded.end(); }
});
