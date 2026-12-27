import { createClient } from "@supabase/supabase-js";
import { describe, expect, it, vi } from "vitest";
import { lockPublishCopy } from "@/lib/shared/media/publish-copy.server";
import type { ServerStorage } from "@/lib/shared/storage/types";
import type { Database } from "@/lib/shared/supabase/database.types";

vi.mock("@/lib/shared/logger", () => ({ logError: vi.fn() }));

const jpeg = (width: number, height: number) =>
  new Uint8Array([
    0xff,
    0xd8,
    0xff,
    0xc0,
    0x00,
    0x11,
    0x08,
    height >> 8,
    height & 0xff,
    width >> 8,
    width & 0xff,
    0x03,
    0,
    0,
    0,
    0,
    0,
    0,
    0,
    0,
    0,
    0xff,
    0xd9,
  ]);

const bucket = (initial: Record<string, Uint8Array>) => {
  const objects = new Map(Object.entries(initial));
  const storage: ServerStorage = {
    createUploadTarget: async () => null,
    signUrls: async () => new Map(),
    stat: async (path) => {
      const found = objects.get(path);
      return found ? { size: found.length, contentType: "image/jpeg" } : null;
    },
    readRange: async (path, start, end) => objects.get(path)?.slice(start, end + 1) ?? null,
    sha256: async () => null,
    list: async () => null,
    remove: async (paths) => {
      for (const path of paths) objects.delete(path ?? "");
      return { ok: true };
    },
    copy: async (from, to) => {
      const found = objects.get(from);
      if (!found) return { ok: false, message: "missing" };
      objects.set(to, found);
      return { ok: true };
    },
    copyToPublic: async () => ({ ok: true }),
    removePublic: async () => ({ ok: true }),
  };
  return { storage, keys: () => [...objects.keys()] };
};

const database = (status = 200) => {
  const calls: Record<string, unknown>[] = [];
  const fakeFetch: typeof fetch = async (_input, init) => {
    calls.push(JSON.parse(String(init?.body ?? "{}")));
    return new Response(
      JSON.stringify(status === 200 ? true : { code: "XX000", message: "boom" }),
      {
        status,
        headers: { "content-type": "application/json" },
      },
    );
  };
  const client = createClient<Database>("http://database.test", "key", {
    global: { fetch: fakeFetch },
  });
  return { connect: () => client, calls };
};

const upload = {
  versionId: "00000000-0000-4000-8000-000000000001",
  stagingKey: "a-publish",
  spec: { width: 1080, height: 1080, maxWidth: 1440, maxBytes: 1000 },
};

describe("lockPublishCopy", () => {
  it("confirms a key that never had an upload URL and drops the uploaded one", async () => {
    const files = bucket({ "a-publish": jpeg(1080, 1080) });
    const db = database();

    expect(await lockPublishCopy(files.storage, upload, db.connect)).toEqual({ ok: true });

    const [kept] = files.keys();
    expect(files.keys()).toHaveLength(1);
    expect(kept).toMatch(/^a-publish-/);
    expect(db.calls).toEqual([expect.objectContaining({ p_key: kept })]);
  });

  it("leaves nothing behind when the copy is not acceptable", async () => {
    const files = bucket({ "a-publish": jpeg(1080, 200) });
    const db = database();

    expect(await lockPublishCopy(files.storage, upload, db.connect)).toMatchObject({ ok: false });

    expect(files.keys()).toEqual([]);
    expect(db.calls).toEqual([]);
  });

  it("keeps only the upload when the database refuses the confirmation", async () => {
    const files = bucket({ "a-publish": jpeg(1080, 1080) });

    const result = await lockPublishCopy(files.storage, upload, database(500).connect);

    expect(result).toMatchObject({ ok: false });
    expect(files.keys()).toEqual(["a-publish"]);
  });

  it("fails when nothing was uploaded", async () => {
    const db = database();

    const result = await lockPublishCopy(bucket({}).storage, upload, db.connect);

    expect(result).toMatchObject({ ok: false });
    expect(db.calls).toEqual([]);
  });
});
