import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createDatabase } from "../support/database.mjs";
import { as, refused } from "./helpers";

let db: pg.Client;
type Person = "admin" | "manager" | "nurse" | "caregiver" | "billing" | "other" | "platform";
const user = {} as Record<Person, string>;
let orgA: string, orgB: string, f1: string, f2: string, fB: string;
let walter: string, rosa: string, june: string, edith: string;

beforeAll(async () => {
  db = new pg.Client(await createDatabase("caresync_test"));
  await db.connect();
  for (const r of (await db.query("select split_part(email,'@',1) k, id from auth.users")).rows) user[r.k as Person] = r.id;
  const one = async (sql: string) => (await db.query(sql)).rows[0].id as string;
  orgA = await one("select id from organisations where name like '%Cedar%'");
  orgB = await one("select id from organisations where name like '%Birchwood%'");
  f1 = await one("select id from facilities where name='Cedar Grove House'");
  f2 = await one("select id from facilities where name='Alder Court'");
  fB = await one("select id from facilities where name='Birchwood One'");
  walter = await one("select id from residents where first_name='Walter'");
  rosa = await one("select id from residents where first_name='Rosa'");
  june = await one("select id from residents where first_name='June'");
  edith = await one("select id from residents where first_name='Edith'");
});
afterAll(() => db?.end());

const names = (r: pg.QueryResult) => r.rows.map((x) => x.first_name).sort();
const roleId = "(select id from roles where key=$1 and organisation_id is null)";

describe("schema rules that every future table must follow", () => {
  it("has row-level security on every table", async () => {
    const { rows } = await db.query(`select n.nspname||'.'||relname t from pg_class c join pg_namespace n on n.oid=relnamespace
      where nspname in ('public','app') and relkind in ('r','p') and not relrowsecurity`);
    expect(rows).toEqual([]);
  });
  it("has organisation_id NOT NULL on every tenant table", async () => {
    const exempt = ["vital_types", "organisations", "permissions", "roles", "role_permissions", "audit_log"];
    const { rows } = await db.query(`select relname from pg_class c where relnamespace='public'::regnamespace and relkind in ('r','p')
      and relname <> all($1) and not exists (select 1 from pg_attribute a where a.attrelid=c.oid and attname='organisation_id' and attnotnull)`, [exempt]);
    expect(rows).toEqual([]);
  });
  it("audits every tenant table", async () => {
    const { rows } = await db.query(`select relname from pg_class c where relnamespace='public'::regnamespace and relkind='r'
      and relname <> all($1) and not exists (select 1 from pg_trigger t where t.tgrelid=c.oid and tgname='audit')`,
      [["permissions", "role_permissions", "audit_log", "vital_types"]]);
    expect(rows).toEqual([]);
  });
  it("never grants delete or truncate to app users (draft care plan lines aside), and grants anon nothing", async () => {
    const { rows } = await db.query(`select grantee, table_name, privilege_type from information_schema.role_table_grants
      where table_schema in ('public','app') and (grantee='anon' or (grantee='authenticated' and privilege_type in ('DELETE','TRUNCATE') and table_name<>'care_plan_items'))`);
    expect(rows).toEqual([]);
    const fns = await db.query(`select proname from pg_proc where pronamespace in ('public'::regnamespace,'app'::regnamespace)
      and has_function_privilege('anon', oid, 'execute') order by 1`);
    expect(fns.rows).toEqual(["preview_invitation", "public_facility", "request_tour", "submit_lead"].map((proname) => ({ proname }))); // invitation links and public forms
  });
  it("pins search_path on every privileged function", async () => {
    const { rows } = await db.query(`select proname from pg_proc where pronamespace in ('public'::regnamespace,'app'::regnamespace)
      and prosecdef and not coalesce(array_to_string(proconfig,','),'') like '%search_path=%'`);
    expect(rows).toEqual([]);
  });
});

describe("tenant isolation (workflow 18)", () => {
  const tables = ["organisations", "facilities", "memberships", "invitations", "subscriptions", "residents", "resident_assignments", "audit_log", "facility_settings", "subscription_payments",
    "resident_contacts", "resident_providers", "diagnoses", "allergies", "progress_notes", "vital_limits", "vital_sets", "vital_readings", "incidents", "incident_notices", "clinical_alerts"];
  it("an Org A admin sees no Org B row in any table, even by exact id", () =>
    as(db, user.admin, "aal2", async (q) => {
      for (const t of tables) {
        const cols = t === "invitations" ? "id" : "*";
        const col = t === "organisations" ? "id" : "organisation_id";
        expect((await q(`select ${cols} from ${t} where ${col}=$1`, [orgB])).rowCount, t).toBe(0);
      }
      expect((await q("select * from residents where id=$1", [edith])).rowCount).toBe(0);
      expect((await q("select * from open_resident($1)", [edith])).rowCount).toBe(0);
      expect((await q("select * from billing_residents($1)", [orgB])).rowCount).toBe(0);
      expect((await q("select * from workspace_summary($1)", [orgB])).rows[0]).toEqual({ facilities: "0", beds: "0", residents: "0", staff: "0" });
    }));
  it("an Org A admin cannot write into Org B", () =>
    as(db, user.admin, "aal2", async (q) => {
      await refused(q, "insert into residents (organisation_id,facility_id,first_name,last_name) values ($1,$2,'X','Y')", [orgB, fB]);
      await refused(q, "insert into facilities (organisation_id,name,capacity,state) values ($1,'Bad',6,'WA')", [orgB]);
      expect((await q("update residents set room='9' where id=$1", [edith])).rowCount).toBe(0);
      expect((await q("update organisations set name='Taken' where id=$1", [orgB])).rowCount).toBe(0);
      expect((await q("update memberships set status='deactivated' where organisation_id=$1", [orgB])).rowCount).toBe(0);
      await refused(q, "select create_invitation($1,'x@y.test','org_admin',true)", [orgB]);
    }));
  it("cannot link an Org A record to an Org B record", () =>
    as(db, user.admin, "aal2", async (q) => {
      expect(await refused(q, "insert into residents (organisation_id,facility_id,first_name,last_name) values ($1,$2,'X','Y')", [orgA, fB])).toMatch(/foreign key/);
      expect(await refused(q, "update memberships set facility_ids=array[$2::uuid] where user_id=$1", [user.caregiver, fB])).toMatch(/does not belong/);
      expect(await refused(q, "select create_invitation($1,'x@y.test','caregiver',false,array[$2::uuid])", [orgA, fB])).toMatch(/does not belong/);
    }));
  it("anonymous visitors can read nothing", () =>
    as(db, null, "aal1", async (q) => {
      for (const t of tables) expect(await refused(q, `select 1 from ${t}`)).toMatch(/permission denied/);
    }));
  it("a nurse serving two homes sees both, and only as a nurse", () =>
    as(db, user.nurse, "aal2", async (q) => {
      expect((await q("select 1 from my_workspaces()")).rowCount).toBe(2);
      expect(names(await q("select first_name from residents"))).toEqual(["Edith", "Harold", "June", "Rosa", "Walter"]);
      await refused(q, "insert into residents (organisation_id,facility_id,first_name,last_name) values ($1,$2,'X','Y')", [orgA, f1]);
    }));
});

describe("roles inside one organisation", () => {
  it("manager: own facility only", () =>
    as(db, user.manager, "aal2", async (q) => {
      expect(names(await q("select first_name from residents"))).toEqual(["Harold", "Rosa", "Walter"]);
      expect((await q("select 1 from facilities")).rowCount).toBe(1);
      await refused(q, "update residents set facility_id=$1 where id=$2", [f2, walter]);
      await refused(q, "insert into facilities (organisation_id,name,capacity,state) values ($1,'New',6,'WA')", [orgA]);
      expect((await q("select 1 from audit_log")).rowCount).toBe(0);
      expect((await q("select 1 from subscriptions")).rowCount).toBe(0);
      const staff = (await q("select display_name from memberships order by 1")).rows.map((r) => r.display_name);
      expect(staff).toEqual(["Lena Ortiz", "Marcus Hale"]);
      expect((await q("update memberships set status='deactivated' where user_id=$1", [user.caregiver])).rowCount).toBe(0);
    }));
  it("caregiver: assigned residents only, read-only", () =>
    as(db, user.caregiver, "aal1", async (q, root) => {
      expect(names(await q("select first_name from residents"))).toEqual(["Walter"]);
      expect((await q("select 1 from open_resident($1)", [rosa])).rowCount).toBe(0);
      expect((await q("update residents set room='9' where id=$1", [walter])).rowCount).toBe(0);
      await refused(q, "insert into resident_assignments (organisation_id,resident_id,membership_id) select $1,$2,id from memberships where user_id=$3", [orgA, rosa, user.caregiver]);
      await root("update resident_assignments set ended_at=now() where resident_id=$1", [walter]);
      expect((await q("select 1 from residents")).rowCount).toBe(0);
    }));
  it("billing: names, status and dates, never the resident record", () =>
    as(db, user.billing, "aal2", async (q) => {
      expect((await q("select 1 from residents")).rowCount).toBe(0);
      const r = await q("select * from billing_residents($1)", [orgA]);
      expect(r.rowCount).toBe(4);
      expect(r.fields.map((f) => f.name)).not.toContain("date_of_birth");
      expect((await q("select status from subscriptions")).rows).toEqual([{ status: "trialing" }]);
    }));
  it("family members see nothing until the portal exists", () =>
    as(db, user.caregiver, "aal1", async (q, root) => {
      await root(`update memberships set role_id=${roleId} where user_id=$2`, ["family_member", user.caregiver]);
      expect((await q("select 1 from residents")).rowCount).toBe(0);
    }));
  it("inspectors must have an end date, cannot write, and lose access when it passes", () =>
    as(db, user.caregiver, "aal1", async (q, root) => {
      await q("savepoint x");
      await expect(root(`update memberships set role_id=${roleId} where user_id=$2`, ["licensor", user.caregiver])).rejects.toThrow(/end date/);
      await q("rollback to x");
      await root(`update memberships set role_id=${roleId}, expires_at=now()+interval '2 hours' where user_id=$2`, ["licensor", user.caregiver]);
      expect((await q("select 1 from residents")).rowCount).toBe(3);
      expect((await q("update residents set room='9'")).rowCount).toBe(0);
      await root("update memberships set expires_at=now()-interval '1 second' where user_id=$1", [user.caregiver]);
      expect((await q("select 1 from residents")).rowCount).toBe(0);
      expect((await q("select 1 from my_workspaces()")).rowCount).toBe(0);
    }));
});

describe("second factor", () => {
  it.each(["admin", "manager", "nurse", "billing"] as const)("%s sees no tenant data until MFA is complete", (k) =>
    as(db, user[k], "aal1", async (q) => {
      for (const t of ["organisations", "facilities", "residents", "memberships", "audit_log"])
        expect((await q(`select 1 from ${t}`)).rowCount, t).toBe(0);
      expect((await q("select requires_mfa from my_workspaces()")).rows[0].requires_mfa).toBe(true);
    }));
  it("a caregiver who turned MFA on must use it", () =>
    as(db, user.caregiver, "aal1", async (q, root) => {
      expect((await q("select 1 from residents")).rowCount).toBe(1);
      await root("insert into auth.mfa_factors (id,user_id,status) values (gen_random_uuid(),$1,'verified')", [user.caregiver]);
      expect((await q("select 1 from residents")).rowCount).toBe(0);
    }));
});

describe("staff access changes", () => {
  it("deactivation takes effect on the next query with the same session", () =>
    as(db, user.caregiver, "aal1", async (q, root) => {
      expect((await q("select 1 from residents")).rowCount).toBe(1);
      await root("update memberships set status='deactivated' where user_id=$1", [user.caregiver]);
      expect((await q("select 1 from residents")).rowCount).toBe(0);
      expect((await q("select 1 from organisations")).rowCount).toBe(0);
    }));
  it("nobody can change their own access or remove the last administrator", () =>
    as(db, user.admin, "aal2", async (q, root) => {
      expect(await refused(q, "update memberships set status='deactivated' where user_id=$1", [user.admin])).toMatch(/your own access/);
      await q("savepoint x");
      await expect(root("update memberships set status='deactivated' where user_id=$1", [user.admin])).rejects.toThrow(/at least one administrator/);
      await q("rollback to x");
    }));
  it("nobody can add a member directly or hand out permissions", () =>
    as(db, user.admin, "aal2", async (q) => {
      await refused(q, `insert into memberships (organisation_id,user_id,role_id,display_name,email) select $1,$2,id,'x','x' from roles limit 1`, [orgA, user.other]);
      await refused(q, "update role_permissions set scope='organisation'");
      await refused(q, "insert into role_permissions select id,'audit.read','organisation' from roles where key='caregiver'");
      await refused(q, "update memberships set organisation_id=$1", [orgB]);
    }));
});

describe("invitations", () => {
  it("work once, only for the invited address, and never expose the token hash", () =>
    as(db, user.admin, "aal2", async (q, root) => {
      const token = (await q("select create_invitation($1,'OTHER@demo.caresync.test','caregiver',false,array[$2::uuid]) t", [orgA, f1])).rows[0].t;
      expect(await refused(q, "select token_hash from invitations")).toMatch(/permission denied/);
      expect(await refused(q, "select accept_invitation($1,'Me')", [token])).toMatch(/not valid/);
      const log = await root("select after from audit_log where table_name='invitations'");
      expect(log.rows[0].after).not.toHaveProperty("token_hash");
      await root("select 1");
      await q("select set_config('request.jwt.claims',$1,true)", [JSON.stringify({ sub: user.other, role: "authenticated", aal: "aal1" })]);
      expect((await q("select accept_invitation($1,'Ingrid') o", [token])).rows[0].o).toBe(orgA);
      expect(await refused(q, "select accept_invitation($1,'Ingrid')", [token])).toMatch(/not valid/);
    }));
  it("are for administrators only", () =>
    as(db, user.manager, "aal2", async (q) => {
      expect(await refused(q, "select create_invitation($1,'x@y.test','org_admin',true)", [orgA])).toMatch(/Not allowed/);
    }));
});

describe("lapsed subscription", () => {
  const add = "insert into residents (organisation_id,facility_id,first_name,last_name) values ($1,$2,'New','Person')";
  it.each([
    ["trialing", "trial_ends_at=now()+interval '1 day'", true],
    ["trialing", "trial_ends_at=now()-interval '1 day'", false],
    ["active", "trial_ends_at=null", true],
    ["past_due", "past_due_since=now()-interval '6 days'", true],
    ["past_due", "past_due_since=now()-interval '8 days'", false],
    ["paused", "trial_ends_at=null", false],
    ["canceled", "trial_ends_at=null", false],
  ])("%s with %s: writable=%s, always readable", (status, set, writable) =>
    as(db, user.admin, "aal2", async (q, root) => {
      await root(`update subscriptions set status=$2, ${set} where organisation_id=$1`, [orgA, status]);
      if (writable) await q(add, [orgA, f1]);
      else await refused(q, add, [orgA, f1]);
      expect((await q("select 1 from residents where id=$1", [june])).rowCount).toBe(1);
      expect((await q("update memberships set status='deactivated' where user_id=$1", [user.caregiver])).rowCount).toBe(1);
    }));
});

describe("audit log", () => {
  it("records who, what, before and after", () =>
    as(db, user.admin, "aal2", async (q) => {
      await q("select set_config('request.headers',$1,true)", ['{"x-caresync-client-ip":"203.0.113.7","user-agent":"test"}']);
      await q("update residents set room='5' where id=$1", [walter]);
      await q("select 1 from open_resident($1)", [walter]);
      const rows = (await q("select * from audit_log where record_id=$1 and actor_id is not null order by id", [walter])).rows;
      expect(rows.map((r) => r.action)).toEqual(["update", "view"]);
      expect(rows[0]).toMatchObject({ actor_id: user.admin, organisation_id: orgA, ip: "203.0.113.7", user_agent: "test" });
      expect([rows[0].before.room, rows[0].after.room]).toEqual(["1", "5"]);
    }));
  it("cannot be changed by users, the service key or the database owner", () =>
    as(db, user.admin, "aal2", async (q, root) => {
      expect(await refused(q, "update audit_log set action='view'")).toMatch(/permission denied/);
      expect(await refused(q, "insert into audit_log (actor_role,action,table_name) values ('x','view','x')")).toMatch(/permission denied/);
      await q("savepoint a");
      await expect(root("set local role service_role; delete from audit_log")).rejects.toThrow(/permission denied/);
      await q("rollback to a");
      await expect(root("delete from audit_log")).rejects.toThrow(/append-only/);
      await q("rollback to a");
      await expect(root("truncate audit_log")).rejects.toThrow(/append-only/);
      await q("rollback to a");
    }));
});

describe("Super Admin", () => {
  it("lists organisations but cannot reach any tenant record", () =>
    as(db, user.platform, "aal2", async (q) => {
      expect((await q("select 1 from platform_organisations()")).rowCount).toBe(2);
      for (const t of ["organisations", "facilities", "residents", "memberships", "audit_log"])
        expect((await q(`select 1 from ${t}`)).rowCount, t).toBe(0);
    }));
  it("needs MFA, and tenants cannot use the console", async () => {
    await as(db, user.platform, "aal1", (q) => refused(q, "select * from platform_organisations()"));
    await as(db, user.admin, "aal2", (q) => refused(q, "select * from platform_organisations()"));
  });
  it("suspending makes an organisation read-only and is logged with a reason", () =>
    as(db, user.platform, "aal2", async (q, root) => {
      expect(await refused(q, "select platform_set_organisation_status($1,'suspended','')", [orgA])).toMatch(/reason/);
      await q("select platform_set_organisation_status($1,'suspended','Non-payment review')", [orgA]);
      expect((await root("select app.org_writable($1) w", [orgA])).rows[0].w).toBe(false);
      const log = await root("select after from audit_log where action='platform'");
      expect(log.rows[0].after).toEqual({ status: "suspended", reason: "Non-payment review" });
    }));
});

describe("website requests", () => {
  const send = "select submit_lead('demo',$1,'Pat','{}')";
  it("a visitor can send one but never read any", () =>
    as(db, null, "aal1", async (q, root) => {
      await q(send, ["Pat@Example.test"]);
      expect((await root("select email from app.sales_leads")).rows).toEqual([{ email: "pat@example.test" }]);
      expect(await refused(q, "select * from app.sales_leads")).toMatch(/permission denied/);
      await refused(q, "select * from platform_leads()");
      await refused(q, "select submit_lead('spam','a@b.test')");
    }));
  it("are limited per email and per address", () =>
    as(db, null, "aal1", async (q) => {
      await q("select set_config('request.headers','{\"x-caresync-client-ip\":\"203.0.113.9\"}',true)");
      for (let i = 0; i < 5; i++) await q(send, ["same@example.test"]);
      expect(await refused(q, send, ["same@example.test"])).toMatch(/Too many/);
      for (let i = 0; i < 5; i++) await q(send, [`p${i}@example.test`]);
      expect(await refused(q, send, ["new@example.test"])).toMatch(/Too many/);
    }));
  it("reach Super Admins only", async () => {
    await as(db, user.admin, "aal2", (q) => refused(q, "select * from platform_leads()"));
    await as(db, user.platform, "aal2", async (q) => {
      await q(send, ["lead@example.test"]);
      const id = (await q("select id from platform_leads()")).rows[0].id;
      await q("select platform_set_lead_status($1,'contacted')", [id]);
      expect((await q("select status from platform_leads()")).rows[0].status).toBe("contacted");
    });
  });
});

describe("starting an organisation", () => {
  it("creates the org, a 30-day trial and one administrator", () =>
    as(db, user.other, "aal2", async (q, root) => {
      const id = (await q("select create_organisation('Fir House','adult_family_home','WA','America/Los_Angeles','Ingrid') id")).rows[0].id;
      const s = (await root("select status, trial_ends_at-now() > interval '29 days' ok from subscriptions where organisation_id=$1", [id])).rows[0];
      expect(s).toEqual({ status: "trialing", ok: true });
      expect((await q("select 1 from memberships where organisation_id=$1", [id])).rowCount).toBe(1);
      expect(await refused(q, "select create_organisation('Fir House','adult_family_home','WA','Mars/Base','I')")).toMatch(/time zone/);
    }));
});

describe("password lockout", () => {
  it("locks after 5 failures, holds against the right password, then clears", () =>
    as(db, user.admin, "aal1", async (q, root) => {
      const attempt = async (valid: boolean) =>
        (await root("select app.hook_password_verification($1) d", [{ user_id: user.admin, valid }])).rows[0].d.decision;
      for (let i = 0; i < 4; i++) expect(await attempt(false)).toBe("continue");
      expect(await attempt(false)).toBe("reject");
      expect(await attempt(true)).toBe("reject");
      await root("update app.password_failures set locked_until=now()-interval '1 second'");
      expect(await attempt(false)).toBe("continue");
      expect(await attempt(true)).toBe("continue");
      expect((await root("select 1 from app.password_failures")).rowCount).toBe(0);
      expect(await refused(q, "select app.hook_password_verification('{}')")).toMatch(/permission denied/);
    }));
});
