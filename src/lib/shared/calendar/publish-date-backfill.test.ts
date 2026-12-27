import { PGlite } from "@electric-sql/pglite";
import { citext } from "@electric-sql/pglite/contrib/citext";
import { pgcrypto } from "@electric-sql/pglite/contrib/pgcrypto";
import { readFileSync, readdirSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const BACKFILL = "20261230100000_content_publish_date_derived.sql";
const MANAGER = "00000000-0000-0000-0000-0000000000b1";

const read = (path: string) => readFileSync(path, "utf8");
const db = new PGlite({ extensions: { citext, pgcrypto } });

type Item = { title: string; publish_date: string | null; version: number; updated_at: string };

const items = async () => {
  const found = await db.query<Item>(
    "select title, publish_date::text, version, updated_at::text from public.content_items order by title",
  );
  return new Map(found.rows.map((row) => [row.title, row]));
};

let before: Map<string, Item>;
let after: Map<string, Item>;

beforeAll(async () => {
  const migrations = readdirSync("supabase/migrations")
    .filter((name) => name.endsWith(".sql"))
    .sort();
  await db.exec(read("scripts/db-verify/stubs.sql"));
  for (const name of migrations.filter((name) => name < BACKFILL)) {
    await db.exec(read(`supabase/migrations/${name}`));
  }
  await db.exec(`
    insert into auth.users (id, email) values ('${MANAGER}', 'manager1@example.test');
    insert into public.profiles (id, full_name, email, status, kind, role_id)
    select '${MANAGER}', 'Manager One', 'manager1@example.test', 'approved', 'internal', r.id
    from public.roles r where r.key = 'manager';
    select set_config('request.jwt.claims', '{"sub":"${MANAGER}","role":"authenticated"}', false);
    select public.client_save('{"name":"Cafe Aurora"}'::jsonb, true);
    select public.channel_save(format(
      '{"brand_id":"%s","platform":"instagram","profile_name":"aurora.cafe"}', b.id
    )::jsonb) from public.brands b;
    select public.content_item_save(format(
      '{"brand_id":"%s","title":"Com horario","publish_date":"2026-05-30","channels":[{"channel_id":"%s","format":"image","planned_at":"2026-05-11T01:00:00+09:00","planned_timezone":"Asia/Tokyo"},{"channel_id":"%s","format":"story","planned_at":"2026-05-20T12:00:00-03:00","planned_timezone":"America/Sao_Paulo"}]}',
      c.brand_id, c.id, c.id
    )::jsonb) from public.channels c;
    select public.content_item_save(format(
      '{"brand_id":"%s","title":"Sem horario","publish_date":"2026-05-30","channels":[{"channel_id":"%s","format":"image"}]}',
      c.brand_id, c.id
    )::jsonb) from public.channels c;
    select public.content_item_save(format(
      '{"brand_id":"%s","title":"Sem canal","publish_date":"2026-05-30"}', b.id
    )::jsonb) from public.brands b;
  `);
  before = await items();
  await db.exec(read(`supabase/migrations/${BACKFILL}`));
  after = await items();
}, 120_000);

afterAll(async () => {
  await db.close();
});

describe("publish date backfill", () => {
  it("starts from a stored day that differs from the rows", () => {
    expect(before.get("Com horario")?.publish_date).toBe("2026-05-30");
  });

  it("takes the earliest local day of the existing rows", () => {
    expect(after.get("Com horario")?.publish_date).toBe("2026-05-11");
  });

  it("clears the day of rows without a time", () => {
    expect(after.get("Sem horario")?.publish_date).toBeNull();
  });

  it("keeps the day of an idea without channels", () => {
    expect(after.get("Sem canal")?.publish_date).toBe("2026-05-30");
  });

  it("does not bump the version or the update time of any content", () => {
    for (const [title, row] of after) {
      expect(row.version).toBe(before.get(title)?.version);
      expect(row.updated_at).toBe(before.get(title)?.updated_at);
    }
  });
});
