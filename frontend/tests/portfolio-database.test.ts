// @vitest-environment node
import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { afterAll, beforeAll, expect, it } from "vitest";

let db: PGlite;
const owner = "00000000-0000-4000-8000-000000000001";
const reviewer = "00000000-0000-4000-8000-000000000002";
const outsider = "00000000-0000-4000-8000-000000000003";
const submitter = "00000000-0000-4000-8000-000000000004";
let workspace: string, otherWorkspace: string, assessment: string, legacyWorkspace: string;
let legacyVersion: string;
const sql = readFileSync(
  new URL("../../backend/app/register/portfolio.sql", import.meta.url),
  "utf8",
).replaceAll("%(workspace_id)s", "$1").replaceAll("%(max_rows)s", "$2");
const rows = (id = workspace, maxRows = 1001) =>
  db.query<{ id: string; version: number; owner_email: string | null }>(sql, [id, maxRows]);

async function asUser(id: string) {
  await db.exec("reset role; set role register_api;");
  await db.query("select set_config('app.user_id',$1,false)", [id]);
}
async function save(id?: string) {
  const parent =
    id ??
    (
      await db.query<{ id: string }>(
        "insert into register.assessments default values returning id",
      )
    ).rows[0].id;
  const result = {
    score: 20,
    level: "LOW",
    factors: [],
    recommendations: [],
    schemaVersion: "3.0",
    rulesVersion: "2.0",
    mappingVersion: "2.0",
    apiVersion: "0.1.0",
  };
  return (
    await db.query<{ id: string; assessment_id: string }>(
      "insert into register.assessment_versions(assessment_id,version,answers,result) select $1,coalesce(max(version),0)+1,$2,$3 from register.assessment_versions where assessment_id=$1 returning *",
      [
        parent,
        JSON.stringify({ purpose: "analytics", dataTypes: [] }),
        JSON.stringify(result),
      ],
    )
  ).rows[0];
}
async function submit(id: string, space = workspace) {
  await db.query(
    "select register.transition_review($1,$2,'in_review','Ready','draft')",
    [id, space],
  );
}

beforeAll(async () => {
  db = new PGlite();
  await db.exec(`create role anon; create role authenticated; create schema auth;
    create table auth.users(id uuid primary key, email text);
    create function auth.jwt() returns jsonb language sql stable as $$ select current_setting('request.jwt.claims',true)::jsonb $$;
    create function auth.uid() returns uuid language sql stable as $$ select (auth.jwt()->>'sub')::uuid $$;
    grant usage on schema auth to authenticated, anon;
    insert into auth.users select id, 'user-' || right(id::text, 1) || '@example.test'
      from unnest(array['${owner}','${reviewer}','${outsider}','${submitter}']::uuid[]) id;`);
  for (const name of [
    "20261112183848_create_assessments.sql",
    "20261112183910_tune_assessment_policies.sql",
    "20261115120000_register_service.sql",
    "20261118090000_review_workflow.sql",
    "20261127090000_portfolio_owners.sql",
  ]) {
    if (name === "20261118090000_review_workflow.sql") {
      await asUser(owner);
      legacyVersion = (await save()).id;
      await db.query("update register.assessment_versions set status='in_review' where id=$1", [legacyVersion]);
      await db.exec("reset role");
    }
    await db.exec(
      readFileSync(
        new URL(`../../supabase/migrations/${name}`, import.meta.url),
        "utf8",
      ),
    );
  }
  await asUser(owner);
  workspace = (
    await db.query<{ id: string }>(
      "select register.create_review_workspace('Team one') as id",
    )
  ).rows[0].id;
  otherWorkspace = (
    await db.query<{ id: string }>(
      "select register.create_review_workspace('Team two') as id",
    )
  ).rows[0].id;
  await db.query("select register.set_review_member($1,$2,'reviewer')", [
    workspace,
    reviewer,
  ]);
  await db.query("select register.set_review_member($1,$2,'submitter')", [
    workspace,
    submitter,
  ]);
  legacyWorkspace = (await db.query<{ id: string }>(
    "select register.create_review_workspace('Legacy team') as id",
  )).rows[0].id;
  await db.exec("reset role");
  await db.query("insert into register.version_reviews(version_id,workspace_id) values($1,$2)", [legacyVersion, legacyWorkspace]);
  await asUser(owner);
  const first = await save();
  assessment = first.assessment_id;
  await submit(first.id);
  const second = await save(assessment);
  await submit(second.id);
  await save(assessment); // A later private draft must not become the portfolio's latest version.
  await submit((await save()).id, otherWorkspace);
}, 30000);
afterAll(async () => {
  await db?.close();
});

it("returns shared history and authorized owner labels, excluding private drafts and other workspaces", async () => {
  for (const user of [owner, reviewer]) {
    await asUser(user);
    const result = (await rows()).rows;
    expect(result.map((r) => r.version)).toEqual([1, 2]);
    expect(result.every((r) => r.owner_email === "user-1@example.test")).toBe(
      true,
    );
  }
  await asUser(reviewer);
  expect((await rows(otherWorkspace)).rows).toEqual([]);
});

it("resolves migrated owners without inventing audit actors or falling back to UUID emails", async () => {
  await asUser(owner);
  const events = await db.query<{actor_id: string | null}>("select actor_id from register.review_events where version_id=$1", [legacyVersion]);
  expect(events.rows).toEqual([{actor_id: null}]);
  expect((await rows(legacyWorkspace)).rows[0].owner_email).toBe("user-1@example.test");
});

it("bounds the SQL read deterministically and detects the extra row", async () => {
  await asUser(owner);
  expect((await rows(workspace, 1)).rows.map(r => r.version)).toEqual([1]);
  expect((await rows(workspace, 2)).rows.map(r => r.version)).toEqual([1, 2]);
});

it("keeps owner lookup scoped and represents missing email explicitly", async () => {
  await asUser(reviewer);
  const email = async (space: string, user: string) => (await db.query<{email: string | null}>(
    "select register.portfolio_owner_email($1,$2) as email", [space,user],
  )).rows[0].email;
  expect(await email(workspace, owner)).toBe("user-1@example.test");
  expect(await email(otherWorkspace, owner)).toBeNull();
  expect(await email(workspace, outsider)).toBeNull();
  await expect(db.query("select email from auth.users")).rejects.toThrow();
  await db.exec("reset role");
  await db.query("update auth.users set email=null where id=$1", [owner]);
  await asUser(reviewer);
  expect((await rows()).rows[0].owner_email).toBeNull();
  await db.exec("reset role");
  await db.query("update auth.users set email='user-1@example.test' where id=$1", [owner]);
});

it("denies ordinary submitters, outsiders and revoked members even when they know workspace IDs", async () => {
  await asUser(submitter);
  await submit((await save()).id);
  for (const user of [submitter, outsider]) {
    await asUser(user);
    expect((await rows()).rows).toEqual([]);
    expect((await db.query<{email: string | null}>("select register.portfolio_owner_email($1,$2) as email", [workspace,owner])).rows[0].email).toBeNull();
  }
  await asUser(owner);
  await db.query("select register.set_review_member($1,$2,null)", [
    workspace,
    reviewer,
  ]);
  await asUser(reviewer);
  expect((await rows()).rows).toEqual([]);
});

it("does not allow browser roles to query the private portfolio", async () => {
  for (const role of ["anon", "authenticated"]) {
    await db.exec(`reset role; set role ${role};`);
    await expect(rows()).rejects.toThrow();
    await expect(db.query("select register.portfolio_owner_email($1,$2)", [workspace,owner])).rejects.toThrow();
  }
});
