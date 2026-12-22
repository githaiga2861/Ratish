import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createDatabase } from "../support/database.mjs";
import { as, refused, type Query } from "./helpers";

let db: pg.Client;
let org: string, f1: string, admin: string, caregiver: string, other: string, platform: string;
beforeAll(async () => {
  db = new pg.Client(await createDatabase("caresync_test"));
  await db.connect();
  const one = async (sql: string) => (await db.query(sql)).rows[0].id as string;
  org = await one("select id from organisations where name like '%Cedar%'");
  f1 = await one("select id from facilities where name='Cedar Grove House'");
  const person = (k: string) => one(`select id from auth.users where email='${k}@demo.caresync.test'`);
  [admin, caregiver, other, platform] = [await person("admin"), await person("caregiver"), await person("other"), await person("platform")];
});
afterAll(() => db?.end());

const add = "insert into residents (organisation_id,facility_id,first_name,last_name,status) values ($1,$2,'New','Person',$3)";

describe("plan limits", () => {
  it("stop extra facilities, but archived ones don't count", () =>
    as(db, admin, "aal2", async (q) => {
      const f = "insert into facilities (organisation_id,name,capacity,state) values ($1,'Third',6,'WA')";
      await q(f, [org]);
      expect(await refused(q, f, [org])).toMatch(/covers 3 facilities/);
      await q("update facilities set archived_at=now() where name='Third'");
      await q(f, [org]);
      expect(await refused(q, "update facilities set archived_at=null where archived_at is not null")).toMatch(/covers 3/);
    }));
  it("stop extra residents, but never block work on current ones", () =>
    as(db, admin, "aal2", async (q, root) => {
      await root("update subscriptions set max_residents_per_facility=3 where organisation_id=$1", [org]);
      expect(await refused(q, add, [org, f1, "active"])).toMatch(/covers 3 residents/);
      await q("update residents set status='active', room='9' where first_name='Harold'");
      await q("update residents set status='discharged' where first_name='Rosa'");
      await q(add, [org, f1, "active"]);
      expect(await refused(q, "update residents set status='active' where first_name='Rosa'")).toMatch(/covers 3/);
      expect(await refused(q, "update residents set facility_id=$1 where first_name='June'", [f1])).toMatch(/covers 3/);
    }));
});

describe("facility settings", () => {
  it("exist for every facility, and must make sense", () =>
    as(db, admin, "aal2", async (q) => {
      expect((await q("select 1 from facility_settings")).rowCount).toBe(2);
      await q("update facility_settings set evening_start=null where facility_id=$1", [f1]);
      await refused(q, "update facility_settings set night_start='06:00' where facility_id=$1", [f1]);
      await refused(q, "update facility_settings set med_pass_times='{}'");
    }));
});

describe("invitations", () => {
  it("a second invitation replaces the first, and members can't be invited again", () =>
    as(db, admin, "aal2", async (q) => {
      const make = async () => (await q("select create_invitation($1,'new@example.test','caregiver',true) t", [org])).rows[0].t;
      const first = await make(), second = await make();
      expect((await q("select * from preview_invitation($1)", [first])).rowCount).toBe(0);
      expect((await q("select * from preview_invitation($1)", [second])).rows[0]).toEqual({ organisation_name: "Demo: Cedar Grove Care", role_name: "Caregiver", email: "new@example.test" });
      await q("select revoke_invitation(id) from invitations");
      expect((await q("select * from preview_invitation($1)", [second])).rowCount).toBe(0);
      expect(await refused(q, "select create_invitation($1,'caregiver@demo.caresync.test','caregiver',true)", [org])).toMatch(/already has access/);
    }));
  it("only an administrator of that organisation can revoke", async () => {
    await as(db, admin, "aal2", async (q) => {
      await q("select create_invitation($1,'new@example.test','caregiver',true)", [org]);
      const id = (await q("select id from invitations")).rows[0].id;
      await q("select set_config('request.jwt.claims',$1,true)", [JSON.stringify({ sub: other, role: "authenticated", aal: "aal2" })]);
      expect(await refused(q, "select revoke_invitation($1)", [id])).toMatch(/Not allowed/);
    });
  });
});

describe("Paddle events", () => {
  const event = (root: Query, id: string, at: string, sub: object | null, extra: { subId?: string; org?: string | null; payment?: object } = {}) =>
    root("select apply_billing_event($1,'test',$2,$3,$4,$5,$6) o", [id, at, extra.org === undefined ? org : extra.org, extra.subId ?? "sub_1", sub, extra.payment ?? null]).then((r) => r.rows[0].o);
  const active = { plan: "essentials", status: "active", facilities: 2, period_end: "2027-02-01T00:00:00Z", customer_id: "ctm_1" };
  const state = (root: Query) => root("select plan, status, max_facilities, max_residents_per_facility, past_due_since, features from subscriptions where organisation_id=$1", [org]).then((r) => r.rows[0]);

  it("activate the plan once, and ignore repeats and late arrivals", () =>
    as(db, admin, "aal2", async (_, root) => {
      expect(await event(root, "e1", "2027-01-01T00:00:00Z", active)).toBe("applied");
      expect(await state(root)).toMatchObject({ plan: "essentials", status: "active", max_facilities: 2, max_residents_per_facility: 6, features: [] });
      expect(await event(root, "e1", "2027-01-01T00:00:00Z", { ...active, status: "canceled" })).toBe("duplicate");
      expect(await event(root, "e0", "2026-12-31T00:00:00Z", { ...active, status: "canceled" })).toMatch(/older/);
      expect((await state(root)).status).toBe("active");
    }));
  it("follow a known subscription even when the event names another organisation", () =>
    as(db, admin, "aal2", async (_, root) => {
      const orgB = (await root("select id from organisations where name like '%Birch%'")).rows[0].id;
      await event(root, "e1", "2027-01-01T00:00:00Z", active);
      await event(root, "e2", "2027-01-02T00:00:00Z", { ...active, status: "canceled" }, { org: orgB });
      expect((await state(root)).status).toBe("canceled");
      expect((await root("select status from subscriptions where organisation_id=$1", [orgB])).rows[0].status).toBe("trialing");
      // After a cancellation the organisation can subscribe again.
      expect(await event(root, "e3", "2027-01-03T00:00:00Z", active, { subId: "sub_2" })).toBe("applied");
      expect(await event(root, "e4", "2027-01-04T00:00:00Z", { ...active, status: "canceled" }, { subId: "sub_9" })).toMatch(/another subscription/);
      expect((await state(root)).status).toBe("active");
      expect(await event(root, "e5", "2027-01-05T00:00:00Z", active, { subId: "sub_x", org: null })).toBe("unmatched");
    }));
  it("keep the first past-due date, clear it on payment, and record payments", () =>
    as(db, admin, "aal2", async (q, root) => {
      await event(root, "e1", "2027-01-01T00:00:00Z", active);
      await event(root, "e2", "2027-01-02T00:00:00Z", { ...active, status: "past_due" }, { payment: { id: "txn_1", status: "payment_failed", amount: "9800", currency: "USD" } });
      await event(root, "e3", "2027-01-04T00:00:00Z", { ...active, status: "past_due" });
      expect((await state(root)).past_due_since.toISOString()).toBe("2027-01-02T00:00:00.000Z");
      await event(root, "e4", "2027-01-05T00:00:00Z", active, { payment: { id: "txn_1", status: "completed", amount: "9800", currency: "USD", invoice_number: "1-1" } });
      expect((await state(root)).past_due_since).toBeNull();
      expect((await q("select status, invoice_number from subscription_payments")).rows).toEqual([{ status: "completed", invoice_number: "1-1" }]);
    }));
  it("can't be sent by any signed-in person", () =>
    as(db, admin, "aal2", async (q) => {
      for (const f of ["apply_billing_event('e','t',now(),null,'s')", "claim_trial_reminders()", "release_trial_reminder(null,1)"])
        expect(await refused(q, `select ${f}`)).toMatch(/permission denied/);
      await refused(q, "update subscriptions set status='active'");
      await refused(q, "update organisations set baa_signed_at=now()");
    }));
});

it("trial reminders go out on days 23, 27 and 30, once each", () =>
  as(db, admin, "aal2", async (_, root) => {
    await root("update organisations set is_demo=false where id=$1", [org]);
    const on = async (day: number) => {
      await root("update subscriptions set trial_ends_at=now()+make_interval(days=>30-$2::int)-interval '1 minute' where organisation_id=$1", [org, day]);
      return (await root("select day, days_left, emails from claim_trial_reminders()")).rows;
    };
    expect(await on(22)).toEqual([]);
    expect(await on(23)).toEqual([{ day: 23, days_left: 7, emails: ["admin@demo.caresync.test"] }]);
    expect(await on(23)).toEqual([]);
    expect(await on(27)).toMatchObject([{ day: 27, days_left: 3 }]);
    expect(await on(30)).toMatchObject([{ day: 30, days_left: 0 }]);
    await root("select release_trial_reminder($1,30)", [org]);
    expect(await on(30)).toHaveLength(1);
  }));

it("onboarding progress follows the records, and practice mode ends only when an agreement is recorded", async () => {
  await as(db, other, "aal2", async (q, root) => {
    const id = (await q("select create_organisation('Fir House','adult_family_home','WA','America/Los_Angeles','Ingrid',5,12) id")).rows[0].id;
    const st = async () => (await q("select * from onboarding_state($1)", [id])).rows[0];
    expect(await st()).toMatchObject({ organisation: false, facility: false, staff: false, residents: false, settings: false });
    expect((await root("select max_facilities m from subscriptions where organisation_id=$1", [id])).rows[0].m).toBe(5);
    await q("insert into facilities (organisation_id,name,capacity,state) values ($1,'Fir',6,'WA')", [id]);
    await q("update organisations set legal_name='Fir LLC' where id=$1", [id]);
    expect(await st()).toMatchObject({ organisation: true, facility: true, residents: false });
    expect((await q("select practice_mode from my_workspaces() where organisation_id=$1", [id])).rows[0].practice_mode).toBe(true);
    await refused(q, "select platform_record_baa($1,'Shared drive')", [id]);
  });
  await as(db, platform, "aal2", async (q, root) => {
    await q("select platform_record_baa($1,'Contracts folder')", [org]);
    expect((await root("select baa_signed_at is not null b from organisations where id=$1", [org])).rows[0].b).toBe(true);
  });
});
it("only administrators can export, and exports are logged", async () => {
  await as(db, caregiver, "aal1", (q) => refused(q, "select record_export($1)", [org]));
  await as(db, admin, "aal2", async (q) => {
    await q("select record_export($1)", [org]);
    expect((await q("select 1 from audit_log where table_name='full_export'")).rowCount).toBe(1);
  });
});
