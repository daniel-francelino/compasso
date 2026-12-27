import { createClient } from "@supabase/supabase-js";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { automaticDraftProblem } from "@/lib/marketing/content/publish-media.server";
import { publishNow } from "@/lib/marketing/content/publishing.functions";
import { dbErrorMessage } from "@/lib/shared/auth/errors";
import { PublishErrorCode } from "@/lib/shared/social/publish-codes";
import type { Database } from "@/lib/shared/supabase/database.types";

const guard = vi.hoisted(() => ({ requireActionServer: vi.fn() }));

vi.mock("@tanstack/react-start", () => ({
  createServerFn: () => ({
    validator: () => ({ handler: (run: unknown) => run }),
  }),
}));
vi.mock("@/lib/shared/auth/server-guards.server", () => guard);
vi.mock("@/lib/shared/logger", () => ({ logError: vi.fn() }));

const rowId = "00000000-0000-4000-8000-000000000001";
const versionId = "00000000-0000-4000-8000-000000000002";

const jpeg = {
  mime_type: "image/jpeg",
  size_bytes: 10,
  width: 1080,
  height: 1080,
  duration_ms: null,
  publish_bytes: 0,
  status: "available",
  original_purged_at: null as string | null,
};

const database = (tables: Record<string, unknown>) => {
  const rpcCalls: string[] = [];
  const fakeFetch: typeof fetch = async (input) => {
    const url = new URL(String(input));
    const [kind, name = ""] = url.pathname.replace("/rest/v1/", "").split("/");
    if (kind === "rpc") rpcCalls.push(name);
    const body = kind === "rpc" ? null : (tables[kind ?? ""] ?? []);
    return new Response(JSON.stringify(body), { headers: { "content-type": "application/json" } });
  };
  const supabase = createClient<Database>("http://database.test", "key", {
    global: { fetch: fakeFetch },
  });
  return { supabase, rpcCalls };
};

const approved = ({
  format = "image",
  caption = "Legenda",
  rowCaption = null as { text: string } | null,
  version = jpeg as typeof jpeg | null,
} = {}) => ({
  content_channels: [
    {
      format,
      row_id: rowId,
      content_items: {
        content_revisions: {
          snapshot: {
            caption: { text: caption },
            channels: [{ row_id: rowId, caption: rowCaption }],
          },
          content_revision_media: [{ position: 0, media_versions: version }],
        },
      },
    },
  ],
});

const run = (): Promise<unknown> =>
  Reflect.apply(publishNow, undefined, [{ data: { rowId, expectedVersion: 1 } }]);

const askNow = async (tables: Record<string, unknown>) => {
  const db = database(tables);
  guard.requireActionServer.mockResolvedValue({ supabase: db.supabase });
  const result = await run();
  return { result, rpcCalls: db.rpcCalls };
};

const refusedWith = (code: string) =>
  expect.objectContaining({ ok: false, message: dbErrorMessage({ message: code }) });

beforeEach(() => {
  vi.clearAllMocks();
});

describe("publishNow", () => {
  it("asks the database when the approved version is publishable", async () => {
    const { result, rpcCalls } = await askNow(approved());

    expect(result).toEqual({ ok: true });
    expect(rpcCalls).toEqual(["channel_row_publish_now"]);
  });

  it.each([
    [
      "a PNG without its JPEG copy",
      approved({ version: { ...jpeg, mime_type: "image/png" } }),
      PublishErrorCode.MediaNotReady,
    ],
    [
      "a purged original",
      approved({ version: { ...jpeg, original_purged_at: "2026-12-01T00:00:00Z" } }),
      PublishErrorCode.MediaNotReady,
    ],
    ["a file it cannot read", approved({ version: null }), PublishErrorCode.MediaNotReady],
    [
      "a caption above the limit",
      approved({ caption: "a".repeat(2201) }),
      PublishErrorCode.CaptionTooLong,
    ],
    [
      "too many hashtags in the caption of the channel",
      approved({ rowCaption: { text: "#tag ".repeat(31) } }),
      PublishErrorCode.TooManyHashtags,
    ],
  ])("refuses %s before asking the database", async (_case, tables, code) => {
    const { result, rpcCalls } = await askNow(tables);

    expect(result).toEqual(refusedWith(code));
    expect(rpcCalls).toEqual([]);
  });

  it("refuses a row the caller cannot see", async () => {
    const { result, rpcCalls } = await askNow({ content_channels: [] });

    expect(result).toEqual(refusedWith("not_found"));
    expect(rpcCalls).toEqual([]);
  });

  it("refuses a caller without the permission", async () => {
    guard.requireActionServer.mockResolvedValue(null);

    const result = await run();

    expect(result).toMatchObject({ ok: false });
  });
});

describe("automaticDraftProblem", () => {
  const draft = ({
    mode = "automatic",
    status = "planned",
    media = [versionId],
    platform = "instagram",
    publishBytes = 0,
  } = {}) => ({
    content_items: [
      {
        caption: { text: "Legenda" },
        working_media: media.map((id) => ({ media_version_id: id })),
        content_channels: [
          {
            format: "image",
            caption: null,
            publish_mode: mode,
            publication_status: status,
            channels: { platform },
          },
        ],
      },
    ],
    media_versions: [
      { ...jpeg, id: versionId, mime_type: "image/png", publish_bytes: publishBytes },
    ],
  });

  const problemOf = (tables: Record<string, unknown>) =>
    automaticDraftProblem(database(tables).supabase, rowId);

  it("blocks sending an automatic row that Instagram would refuse", async () => {
    expect(await problemOf(draft())).toEqual(refusedWith(PublishErrorCode.MediaNotReady));
  });

  it("asks for the copy of a manual Instagram row too, before the approval", async () => {
    expect(await problemOf(draft({ mode: "manual" }))).toEqual(refusedWith("publish_copy_missing"));
  });

  it.each([
    ["a manual row with its copy", draft({ mode: "manual", publishBytes: 500 })],
    ["a manual row of another platform", draft({ mode: "manual", platform: "linkedin" })],
    ["a row already published", draft({ status: "published_manually" })],
    ["a cancelled row", draft({ status: "cancelled" })],
  ])("does not block %s", async (_case, tables) => {
    expect(await problemOf(tables)).toEqual({ ok: true });
  });

  it("blocks when a chosen file cannot be read", async () => {
    expect(await problemOf({ ...draft(), media_versions: [] })).toEqual(
      refusedWith("media_not_ready"),
    );
  });
});
