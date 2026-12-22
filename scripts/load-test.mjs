// How the busiest screens' questions behave with 200 homes, 1,000 residents and 5,000 active medications.
// Run: node scripts/load-test.mjs. Uses a throwaway local database, never a live one.
import pg from "pg";
import { createDatabase } from "../tests/support/database.mjs";
const db = new pg.Client(await createDatabase("caresync_load")); await db.connect();
const { rows: [x] } = await db.query("select o.id org, (select user_id from memberships m join roles r on r.id=m.role_id where m.organisation_id=o.id and r.key='org_admin') admin, (select user_id from memberships m join roles r on r.id=m.role_id where m.organisation_id=o.id and r.key='caregiver') caregiver from organisations o where name like '%Cedar%'");
await db.query("update subscriptions set max_facilities=300, status='active'");
await db.query("alter table residents disable trigger user; alter table facilities disable trigger user");
await db.query(`insert into facilities (organisation_id,name,capacity,state) select $1,'Home '||g,6,'WA' from generate_series(1,200) g`, [x.org]);
await db.query("alter table facilities enable trigger user");
await db.query(`insert into facility_settings (organisation_id,facility_id) select organisation_id,id from facilities f where not exists (select 1 from facility_settings s where s.facility_id=f.id)`);
await db.query(`insert into residents (organisation_id,facility_id,first_name,last_name,status) select $1,f.id,'Test','Demo-'||g||f.name,'active' from facilities f, generate_series(1,5) g where f.name like 'Home %'`, [x.org]);
await db.query("alter table residents enable trigger user; alter table medication_orders disable trigger user");
await db.query(`insert into medication_orders (organisation_id,facility_id,resident_id,drug,strength,form,route,dose,dose_quantity,times,indication,prescriber,help_level,start_on,status,verified_at) select organisation_id,facility_id,id,'Drug '||g,'10 mg','Tablet','by mouth','1',1,'{08:00,20:00}','Test','Dr. Demo','assist',current_date-60,'active',now()-interval '60 days' from residents r, generate_series(1,5) g where last_name like 'Demo-_Home%' or last_name like 'Demo-%Home%'`);
await db.query("alter table medication_orders enable trigger user; alter table progress_notes disable trigger user");
await db.query(`insert into progress_notes (organisation_id,facility_id,resident_id,occurred_at,body,author_name,shift,shift_date,content_hash) select organisation_id,facility_id,id,now()-g*interval '8 hours','Test note','Test','day',(now()-g*interval '8 hours')::date,'test' from residents r, generate_series(1,100) g where last_name like 'Demo-%Home%'`);
await db.query("alter table progress_notes enable trigger user; analyze");
console.log((await db.query("select (select count(*) from residents) residents, (select count(*) from medication_orders) orders, (select count(*) from progress_notes) notes")).rows[0]);
let slow = 0;
for (const [who, user] of [["administrator of every home", x.admin], ["one caregiver", x.caregiver]]) for (const [name, sql] of Object.entries({ "med pass, one home": "select * from doses_for_day($1, null, null, (select id from facilities where name='Home 7'))", "counts for the dashboard": "select * from today_counts($1)", "shift tasks": "select * from shift_tasks($1)", "missing notes": "select * from notes_expected($1)", dashboard: "select * from workspace_summary($1)", "resident list": "select id from residents where organisation_id=$1 order by last_name limit 1000", "open alerts": "select id from clinical_alerts where organisation_id=$1 and status<>'resolved' limit 100", ...(user === x.admin && { compliance: "select * from compliance_gaps($1)", "monthly report": "select report_summary($1,current_date-30,current_date)" }) })) {
  await db.query("begin"); await db.query("select set_config('request.jwt.claims',$1,true)", [JSON.stringify({ sub: user, role: "authenticated", aal: "aal2" })]); await db.query("set local role authenticated");
  const t = performance.now(), n = (await db.query(sql, [x.org])).rowCount, ms = Math.round(performance.now() - t); await db.query("rollback"); if (ms > 5000) slow++;
  console.log(`${String(ms).padStart(6)} ms  ${name}, ${who} (${n} rows)`);
}
await db.end(); process.exitCode = slow ? 1 : 0;
