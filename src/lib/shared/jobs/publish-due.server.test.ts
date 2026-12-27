import { createClient } from "@supabase/supabase-js";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { runPublishDue } from "@/lib/shared/jobs/publish-due.server";
import { PublishErrorCode } from "@/lib/shared/social/publish-codes";
import type { Database } from "@/lib/shared/supabase/database.types";

const meta = vi.hoisted(() => ({
  startPublication: vi.fn(),
  getContainerStatus: vi.fn(),
  publishContainer: vi.fn(),
  getPermalink: vi.fn(),
  getPublishingQuota: vi.fn(),
  createCarouselItems: vi.fn(),
  createCarouselContainer: vi.fn(),
}));

vi.mock("@/lib/shared/social/instagram-publish.server", () => ({
  ContainerStatus: { Finished: "FINISHED", InProgress: "IN_PROGRESS", Published: "PUBLISHED" },
  ...meta,
}));
vi.mock("@/lib/shared/env.server", () => ({ instagramConfig: () => ({}) }));
vi.mock("@/lib/shared/logger", () => ({ logError: vi.fn() }));
vi.mock("@/lib/shared/jobs/connection-token.server", () => ({
  markConnectionLost: vi.fn(),
  readConnectionSecret: async () => ({ ok: true, secret: { token: "t", accountId: "17" } }),
}));
vi.mock("@/lib/shared/storage/server-storage.server", () => ({
  serverStorage: () => ({
    signUrls: async (paths: string[]) =>
      new Map(paths.map((path) => [path, `https://signed.example/${path}`])),
  }),
}));

const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

const item = (n: number, containerId: string | null = null) => ({
  row_id: uuid(n),
  brand_id: uuid(90),
  channel_id: uuid(91),
  item_id: uuid(92),
  format: "image",
  caption: "oi",
  external_account_id: "17",
  attempt: {
    id: uuid(100 + n),
    no: 1,
    status: containerId === null ? "claimed" : "container_created",
    container_id: containerId,
    created_at: new Date().toISOString(),
    child_container_ids: null as string[] | null,
  },
  media: [
    {
      media_version_id: uuid(93),
      position: 0,
      mime_type: "image/jpeg",
      storage_key: "a.jpg",
      size_bytes: 10,
      width: 1080,
      height: 1080,
      duration_ms: null as number | null,
      publish_key: null as string | null,
      publish_bytes: 0,
      available: true,
    },
  ],
});

type Call = { name: string; args: unknown };

const database = (claimed: object[], inflight: object[] = []) => {
  const calls: Call[] = [];
  const fakeFetch: typeof fetch = async (input, init) => {
    const name = String(input).split("/rpc/")[1] ?? "";
    calls.push({ name, args: JSON.parse(String(init?.body ?? "{}")) });
    const body = name === "publish_work" ? { claimed, inflight } : null;
    return new Response(JSON.stringify(body), { headers: { "content-type": "application/json" } });
  };
  const client = createClient<Database>("http://database.test", "key", {
    global: { fetch: fakeFetch },
  });
  const callsOf = (name: string) =>
    calls.filter((call) => call.name === name).map((call) => call.args);
  return { connect: () => client, callsOf };
};

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  meta.getPublishingQuota.mockResolvedValue({ ok: true, data: { used: 0, total: 100 } });
  meta.startPublication.mockResolvedValue({ ok: true, data: { id: "c1" } });
  meta.publishContainer.mockResolvedValue({ ok: true, data: { id: "m1" } });
  meta.getPermalink.mockResolvedValue({ ok: true, data: { permalink: "https://ig.example/p" } });
  meta.getContainerStatus.mockResolvedValue({ ok: true, data: { status: "FINISHED" } });
});

afterEach(() => {
  vi.useRealTimers();
  vi.clearAllMocks();
});

const takeNineSeconds = () => vi.setSystemTime(Date.now() + 9000);

describe("runPublishDue", () => {
  it("releases the claimed rows it has no time to start", async () => {
    const db = database([item(1), item(2)]);
    meta.startPublication.mockImplementation(async () => {
      takeNineSeconds();
      return { ok: true, data: { id: "c1" } };
    });

    const result = await runPublishDue(db.connect);

    expect(result.started).toBe(1);
    expect(meta.startPublication).toHaveBeenCalledTimes(1);
    expect(db.callsOf("publish_row_release")).toEqual([{ p_attempt: uuid(102), p_code: "" }]);
  });

  it("does not release an attempt that already has a container", async () => {
    const db = database([], [item(1, "c1"), item(2, "c2")]);
    meta.publishContainer.mockImplementation(async () => {
      takeNineSeconds();
      return { ok: true, data: { id: "m1" } };
    });

    await runPublishDue(db.connect);

    expect(db.callsOf("publish_row_release")).toEqual([]);
  });

  it("gives back the attempts it leaves open, so the next tick continues them", async () => {
    const db = database([item(1)], [item(2, "c2")]);
    meta.getContainerStatus.mockResolvedValue({ ok: true, data: { status: "IN_PROGRESS" } });

    await runPublishDue(db.connect);

    expect(db.callsOf("publish_attempt_yield")).toEqual([
      { p_attempt: uuid(102) },
      { p_attempt: uuid(101) },
    ]);
  });

  it("does not give back a published attempt", async () => {
    const db = database([], [item(1, "c1")]);

    await runPublishDue(db.connect);

    expect(db.callsOf("publish_attempt_yield")).toEqual([]);
  });

  it("publishes once after a crash that followed the container creation", async () => {
    await runPublishDue(database([item(1)]).connect);
    await runPublishDue(database([], [item(1, "c1")]).connect);

    expect(meta.startPublication).toHaveBeenCalledTimes(1);
    expect(meta.publishContainer).toHaveBeenCalledTimes(1);
  });

  it("ends uncertain, without publishing, when the container is already published", async () => {
    const db = database([], [item(1, "c1")]);
    meta.getContainerStatus.mockResolvedValue({ ok: true, data: { status: "PUBLISHED" } });

    await runPublishDue(db.connect);

    expect(meta.publishContainer).not.toHaveBeenCalled();
    expect(db.callsOf("publish_row_failed")).toEqual([
      expect.objectContaining({ p_code: PublishErrorCode.Uncertain, p_uncertain: true }),
    ]);
  });

  it("sends the JPEG copy of an original that is not a JPEG", async () => {
    const png = item(1);
    const [media] = png.media;
    Object.assign(media ?? {}, {
      mime_type: "image/png",
      storage_key: "a",
      publish_key: "a-publish",
      publish_bytes: 500,
    });

    await runPublishDue(database([png]).connect);

    expect(meta.startPublication).toHaveBeenCalledWith(
      "t",
      "17",
      expect.objectContaining({
        media: [{ mimeType: "image/png", url: "https://signed.example/a-publish" }],
      }),
    );
  });

  it("fails an original that still has no JPEG copy", async () => {
    const png = item(1);
    Object.assign(png.media[0] ?? {}, { mime_type: "image/png" });
    const db = database([png]);

    await runPublishDue(db.connect);

    expect(meta.startPublication).not.toHaveBeenCalled();
    expect(db.callsOf("publish_row_failed")).toEqual([
      expect.objectContaining({ p_code: PublishErrorCode.MediaNotReady }),
    ]);
  });
});

const videoCarousel = (children: string[] | null) => {
  const work = item(1);
  const [first] = work.media;
  const clip = {
    media_version_id: uuid(94),
    position: 1,
    mime_type: "video/quicktime",
    storage_key: "b.mov",
    size_bytes: 10,
    width: 1080,
    height: 1080,
    duration_ms: 5000,
    publish_key: null,
    publish_bytes: 0,
    available: true,
  };
  return {
    ...work,
    format: "carousel",
    attempt: { ...work.attempt, child_container_ids: children },
    media: [first, clip],
  };
};

describe("runPublishDue with a video in a carousel", () => {
  beforeEach(() => {
    meta.createCarouselItems.mockResolvedValue({ ok: true, data: { ids: ["k1", "k2"] } });
    meta.createCarouselContainer.mockResolvedValue({ ok: true, data: { id: "p1" } });
  });

  it("creates the items first and saves them without the carousel", async () => {
    const db = database([videoCarousel(null)]);

    await runPublishDue(db.connect);

    expect(meta.createCarouselContainer).not.toHaveBeenCalled();
    expect(db.callsOf("publish_attempt_children")).toEqual([
      { p_attempt: uuid(101), p_children: ["k1", "k2"] },
    ]);
  });

  it("waits while an item is still processing", async () => {
    const db = database([], [videoCarousel(["k1", "k2"])]);
    meta.getContainerStatus.mockResolvedValue({ ok: true, data: { status: "IN_PROGRESS" } });

    const result = await runPublishDue(db.connect);

    expect(result.waiting).toBe(1);
    expect(meta.createCarouselItems).not.toHaveBeenCalled();
    expect(meta.createCarouselContainer).not.toHaveBeenCalled();
  });

  it("creates the carousel once every item is finished", async () => {
    const db = database([], [videoCarousel(["k1", "k2"])]);

    await runPublishDue(db.connect);

    expect(meta.createCarouselContainer).toHaveBeenCalledWith("t", "17", ["k1", "k2"], "oi");
    expect(db.callsOf("publish_attempt_set")).toEqual([
      expect.objectContaining({ p_container: "p1" }),
    ]);
  });

  it("fails when an item is refused", async () => {
    const db = database([], [videoCarousel(["k1", "k2"])]);
    meta.getContainerStatus.mockResolvedValue({ ok: true, data: { status: "ERROR" } });

    await runPublishDue(db.connect);

    expect(db.callsOf("publish_row_failed")).toEqual([
      expect.objectContaining({ p_code: PublishErrorCode.MediaNotReady }),
    ]);
  });
});

describe("runPublishDue against a second post", () => {
  const unavailable = {
    ok: false,
    code: PublishErrorCode.Unavailable,
    provider: "503",
    transient: true,
  };

  it("ends uncertain, without a retry, when the publish call gives no answer", async () => {
    const db = database([], [item(1, "c1")]);
    meta.publishContainer.mockResolvedValue(unavailable);

    const result = await runPublishDue(db.connect);

    expect(result.failed).toBe(1);
    expect(meta.publishContainer).toHaveBeenCalledTimes(1);
    expect(db.callsOf("publish_row_failed")).toEqual([
      expect.objectContaining({ p_code: PublishErrorCode.Uncertain, p_uncertain: true }),
    ]);
    expect(db.callsOf("publish_row_release")).toEqual([]);
    expect(db.callsOf("publish_attempt_yield")).toEqual([]);
  });

  it("ends uncertain when the reply of the publish call cannot be read", async () => {
    const db = database([], [item(1, "c1")]);
    meta.publishContainer.mockResolvedValue({
      ok: false,
      code: PublishErrorCode.Rejected,
      provider: "invalid_response",
      transient: false,
    });

    await runPublishDue(db.connect);

    expect(db.callsOf("publish_row_failed")).toEqual([
      expect.objectContaining({ p_code: PublishErrorCode.Uncertain, p_uncertain: true }),
    ]);
  });

  it("waits, without publishing, while the container is processing", async () => {
    const db = database([], [item(1, "c1")]);
    meta.getContainerStatus.mockResolvedValue({ ok: true, data: { status: "IN_PROGRESS" } });

    const result = await runPublishDue(db.connect);

    expect(result.waiting).toBe(1);
    expect(meta.publishContainer).not.toHaveBeenCalled();
  });

  it("gives up as stuck after thirty minutes of processing", async () => {
    const stuck = item(1, "c1");
    stuck.attempt.created_at = new Date(Date.now() - 31 * 60 * 1000).toISOString();
    const db = database([], [stuck]);
    meta.getContainerStatus.mockResolvedValue({ ok: true, data: { status: "IN_PROGRESS" } });

    await runPublishDue(db.connect);

    expect(db.callsOf("publish_row_failed")).toEqual([
      expect.objectContaining({ p_code: PublishErrorCode.Stuck }),
    ]);
  });

  it("releases the claim, without a container, when the daily limit is used up", async () => {
    const db = database([item(1)]);
    meta.getPublishingQuota.mockResolvedValue({ ok: true, data: { used: 50, total: 50 } });

    await runPublishDue(db.connect);

    expect(meta.startPublication).not.toHaveBeenCalled();
    expect(db.callsOf("publish_row_release")).toEqual([
      { p_attempt: uuid(101), p_code: PublishErrorCode.LimitReached },
    ]);
  });

  it("does not send a file that is no longer available", async () => {
    const gone = item(1);
    Object.assign(gone.media[0] ?? {}, { available: false });
    const db = database([gone]);

    await runPublishDue(db.connect);

    expect(meta.startPublication).not.toHaveBeenCalled();
    expect(db.callsOf("publish_row_failed")).toEqual([
      expect.objectContaining({ p_code: PublishErrorCode.MediaNotReady }),
    ]);
  });
});
