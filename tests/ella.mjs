import { PGlite } from "@electric-sql/pglite";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const db = new PGlite();
const user = crypto.randomUUID(),
  employee = crypto.randomUUID(),
  job = crypto.randomUUID(),
  other = crypto.randomUUID();
await db.exec(`create role anon;create role authenticated;create role service_role;
create schema auth;
create function auth.uid() returns uuid language sql as $$select '${user}'::uuid$$;
create table profiles(id uuid,full_name text,is_active boolean,role text);
create function is_approver() returns bool language sql as $$select exists(select 1 from public.profiles where id=auth.uid() and role='approver' and is_active)$$;
create table jobs(id uuid,title text,address text,job_number text,status text,access_code text);
create table assignments(id uuid primary key,job_id uuid,employee_id uuid,work_date date,start_time text,end_time text,notes text,acknowledged_at timestamptz,created_at timestamptz);
insert into profiles values ('${employee}','Crew',true,'employee'),('${user}','Admin',true,'office');
insert into jobs values ('${job}','Job','Main','1','active','private'),('${other}','Other','Park','2','active','private');`);
await db.exec(
  readFileSync("supabase/migrations/202612220001_ella.sql", "utf8"),
);
await db.exec(readFileSync("supabase/migrations/202612230001_ella_scoped_updates.sql", "utf8"));
// Local PostgreSQL lacks the production API's safe-update guard.
const bodies = await db.query("select prosrc from pg_proc where proname in ('hp_ella_api','hp_ella_admin')");
for (const { prosrc } of bodies.rows) {
  for (const [statement] of prosrc.matchAll(/update\s+hp_ella\.settings\s+set\s+[^;]+;/gi)) {
    assert.match(statement, /\bwhere\s+singleton\s*=\s*true\b/i);
  }
}
const hash = "a".repeat(64),
  q = async (sql, ...args) => (await db.query(sql, args)).rows[0];
const admin = async (action = "status", args = {}) =>
  (await q("select hp_ella_admin($1,$2) r", action, args)).r;
const api = async (body = { action: "read" }, key = hash) =>
  (await q("select hp_ella_api($1,$2) r", key, body)).r;
await db.exec("set role authenticated");
await assert.rejects(admin(), /Approver required/);
await assert.rejects(api(), /permission denied/);
await db.exec(
  "reset role; update profiles set role='approver' where role='office'; set role authenticated",
);
await admin("issue", { hash, revision: 0 });
await db.exec("reset role; set role service_role");
await assert.rejects(api(), /Access denied/);
await assert.rejects(admin(), /permission denied/);
await db.exec("reset role");
const mode = async (mode) =>
  admin("mode", { revision: (await admin()).revision, mode });
await mode("read");
await assert.rejects(api(undefined, "b".repeat(64)), /denied/);
const initial = await api();
assert(!JSON.stringify(initial).includes("private"));
const create = {
  op: "create",
  employee_id: employee,
  job_id: job,
  work_date: initial.today,
  start_time: "7:30 AM",
  end_time: "4:00 PM",
};
const cmd = (...changes) => ({
  action: "change",
  request_id: crypto.randomUUID(),
  changes,
});
const one = cmd(create);
await assert.rejects(api(one), /disabled/);
await mode("write");
const applied = await api(one);
assert.equal(applied.status, "applied");
assert.deepEqual(await api(one), applied);
const row = (await api()).assignments[0];
const edit = { op: "edit", id: row.id, version: row.version, notes: "note" };
let next = await api(cmd(edit));
assert.equal(next.status, "pending");
await admin("approve", next);
assert.equal((await api()).assignments[0].notes, "note");
await assert.rejects(api(cmd(edit)), /Refresh/);
await admin("undo", next);
assert.equal((await api()).assignments[0].notes, null);
let invalid = await api(cmd({ ...create, job_id: other }));
await assert.rejects(admin("approve", invalid), /conflict/);
await admin("reject", invalid);
let bulk = await api(
  cmd(
    { ...create, job_id: other, start_time: "16:00", end_time: "18:00" },
    create,
  ),
);
await assert.rejects(admin("approve", bulk), /Duplicate/);
assert.equal((await api()).assignments.length, 1);
await mode("review");
let removal = await api(
  cmd({ op: "remove", id: row.id, version: row.version }),
);
assert.equal(removal.status, "pending");
await admin("approve", removal);
assert.equal((await api()).assignments.length, 0);
await admin("undo", removal);
assert.deepEqual((await api()).assignments, [row]);
await db.exec("update assignments set acknowledged_at=now()");
await assert.rejects(admin("undo", applied), /Schedule changed/);
await admin("revoke", { revision: (await admin()).revision });
await assert.rejects(api(), /Access denied/);
console.log("Ella scheduling and access checks passed");
await db.close();
