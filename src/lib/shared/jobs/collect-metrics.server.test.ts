import { createClient } from "@supabase/supabase-js";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { runCollectMetrics } from "@/lib/shared/jobs/collect-metrics.server";
import type { Database } from "@/lib/shared/supabase/database.types";

vi.mock("@/lib/shared/env.server", () => ({ instagramConfig: () => ({}) }));
vi.mock("@/lib/shared/logger", () => ({ logError: vi.fn() }));
vi.mock("@/lib/shared/jobs/connection-token.server", () => ({
  markConnectionLost: vi.fn(),
  dropUndecryptable: vi.fn(),
  readConnectionSecret: async () => ({
    ok: true,
    secret: { channelId: "c", token: "t", accountId: "17" },
  }),
}));
vi.mock("@/lib/shared/social/instagram.server", () => ({
  getProfile: async () => ({ ok: true, data: { followersCount: 50 } }),
}));

const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const ZONE = "America/Sao_Paulo";
const SINCE_27 = String(Date.parse("2026-12-27T00:00:00-03:00") / 1000);

type Call = { name: string; args: Record<string, unknown> };

const database = (channels: number, claim: boolean, due: object[] = [], broken = "") => {
  const calls: Call[] = [];
  const reply = (body: unknown) =>
    new Response(JSON.stringify(body), { headers: { "content-type": "application/json" } });
  const fakeFetch: typeof fetch = async (input, init) => {
    const url = String(input);
    const name = url.split("/rpc/")[1];
    if (name === undefined) {
      return reply(url.includes("channel_metric_daily") ? [{ day: "2026-12-27" }] : []);
    }
    calls.push({ name, args: JSON.parse(String(init?.body ?? "{}")) });
    if (name === broken) return new Response(JSON.stringify({ code: "XX000" }), { status: 500 });
    if (name === "metrics_collect_targets") {
      return reply(
        Array.from({ length: channels }, (_, index) => ({
          channel_id: uuid(index + 1),
          brand_id: uuid(90),
          last_metrics_at: null,
          timezone: ZONE,
        })),
      );
    }
    if (name === "metrics_collection_attempted") return reply(claim);
    if (name === "metrics_media_due") return reply(due);
    return reply(null);
  };
  const client = createClient<Database>("http://database.test", "key", {
    global: { fetch: fakeFetch },
  });
  const callsOf = (name: string) =>
    calls.filter((call) => call.name === name).map((call) => call.args);
  return { connect: () => client, callsOf };
};

type Answer = { status?: number; body: unknown };

const meta = (answer: (url: URL) => Answer) => {
  const asked: URL[] = [];
  vi.stubGlobal("fetch", async (input: URL) => {
    asked.push(input);
    const { status = 200, body } = answer(input);
    return new Response(JSON.stringify(body), { status });
  });
  return asked;
};

const refusal: Answer = { status: 400, body: { error: { code: 100, message: "bad metric" } } };

const healthy = (url: URL): Answer => {
  if (url.pathname.endsWith("/media") || url.pathname.endsWith("/stories")) {
    return { body: { data: [] } };
  }
  const names = (url.searchParams.get("metric") ?? "").split(",");
  return { body: { data: names.map((name) => ({ name, total_value: { value: 1 } })) } };
};

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-28T15:00:00Z"));
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("runCollectMetrics", () => {
  it("collects every due channel in the same run", async () => {
    meta(healthy);
    const db = database(3, true);

    const result = await runCollectMetrics(db.connect);

    expect(result).toMatchObject({ ok: true, channels: 3, days: 9, failed: 0 });
    expect(db.callsOf("metrics_collection_done")).toHaveLength(3);
  });

  it("leaves a channel claimed by another run alone", async () => {
    const asked = meta(healthy);

    const result = await runCollectMetrics(database(2, false).connect);

    expect(result.channels).toBe(0);
    expect(asked).toEqual([]);
  });

  it("stops at the time budget", async () => {
    meta((url) => {
      if (url.pathname.endsWith("/insights")) vi.setSystemTime(Date.now() + 9000);
      return healthy(url);
    });
    const db = database(3, true);

    const result = await runCollectMetrics(db.connect);

    expect(result).toMatchObject({ channels: 1, days: 1 });
    expect(db.callsOf("metrics_collection_done")).toEqual([]);
  });

  it("cuts the day in the brand zone", async () => {
    const asked = meta(healthy);

    await runCollectMetrics(database(1, true).connect);

    expect(
      asked.some(
        (url) =>
          url.searchParams.get("since") === SINCE_27 &&
          url.searchParams.get("until") === String(Number(SINCE_27) + 86400),
      ),
    ).toBe(true);
  });

  it("asks one by one when a metric is refused and records which one", async () => {
    meta((url) => {
      const names = (url.searchParams.get("metric") ?? "").split(",");
      return names.includes("views") ? refusal : healthy(url);
    });
    const db = database(1, true);

    await runCollectMetrics(db.connect);

    const rows = db.callsOf("metrics_store_daily").flatMap((args) => args["p_rows"]);
    expect(rows).toContainEqual({ day: "2026-12-27", metric: "reach", value: 1 });
    expect(rows).not.toContainEqual(expect.objectContaining({ metric: "views" }));
    expect(db.callsOf("metrics_collection_note")).toEqual([
      { p_channel: uuid(1), p_error: "refused:views" },
    ]);
  });

  it("follows the pages of the media list", async () => {
    const asked = meta((url) => {
      if (!url.pathname.endsWith("/media")) return healthy(url);
      const first = url.searchParams.get("after") === null;
      const id = first ? "m1" : "m2";
      return {
        body: {
          data: [{ id, timestamp: "2026-12-01T12:00:00+0000" }],
          paging: first ? { next: "more", cursors: { after: "p2" } } : {},
        },
      };
    });
    const db = database(1, true);

    await runCollectMetrics(db.connect);

    expect(asked.filter((url) => url.pathname.endsWith("/media"))).toHaveLength(2);
    expect(db.callsOf("metrics_store_media")[0]?.["p_rows"]).toHaveLength(2);
  });

  it("cuts the caption excerpt without splitting a character", async () => {
    const caption = `${"a".repeat(199)}\u{1F600}tail`;
    meta((url) =>
      url.pathname.endsWith("/media")
        ? { body: { data: [{ id: "m1", caption, timestamp: "2026-12-01T12:00:00+0000" }] } }
        : healthy(url),
    );
    const db = database(1, true);

    await runCollectMetrics(db.connect);

    expect(db.callsOf("metrics_store_media")[0]?.["p_rows"]).toEqual([
      expect.objectContaining({ caption_excerpt: `${"a".repeat(199)}\u{1F600}` }),
    ]);
  });

  it("records an empty measurement for a post whose metrics are all refused", async () => {
    meta((url) => (url.pathname.includes("/m1/") ? refusal : healthy(url)));
    const db = database(1, true, [{ external_media_id: "m1", bucket: "d7" }]);

    await runCollectMetrics(db.connect);

    expect(db.callsOf("metrics_store_post")).toEqual([
      { p_channel: "c", p_external: "m1", p_bucket: "d7", p_metrics: {} },
    ]);
  });

  it.each(["metrics_store_daily", "metrics_store_media"])(
    "shows a problem and does not mark as collected when %s fails",
    async (step) => {
      meta(healthy);
      const db = database(1, true, [], step);

      const result = await runCollectMetrics(db.connect);

      expect(result).toMatchObject({ ok: false, failed: 1 });
      expect(db.callsOf("metrics_collection_note")).toEqual([
        { p_channel: uuid(1), p_error: "storage" },
      ]);
      expect(db.callsOf("metrics_collection_done")).toEqual([]);
    },
  );

  const withStory = (url: URL): Answer =>
    url.pathname.endsWith("/stories")
      ? {
          body: {
            data: [{ id: "s1", media_type: "IMAGE", timestamp: "2026-12-28T10:00:00+0000" }],
          },
        }
      : healthy(url);

  it("reads the live stories and keeps the reading as the story measurement", async () => {
    const asked = meta((url) => {
      if (!url.pathname.includes("/s1/")) return withStory(url);
      const names = (url.searchParams.get("metric") ?? "").split(",");
      return { body: { data: names.map((name) => ({ name, values: [{ value: 3 }] })) } };
    });
    const db = database(1, true);

    await runCollectMetrics(db.connect);

    const insights = asked.find((url) => url.pathname.includes("/s1/"));
    expect(insights?.searchParams.get("metric")).toBe(
      "reach,views,replies,shares,total_interactions,navigation,follows,profile_visits",
    );
    expect(db.callsOf("metrics_store_media")[0]?.["p_rows"]).toEqual([
      expect.objectContaining({ external_media_id: "s1", product_type: "STORY" }),
    ]);
    expect(db.callsOf("metrics_store_post")).toEqual([
      {
        p_channel: "c",
        p_external: "s1",
        p_bucket: "story_final",
        p_metrics: expect.objectContaining({ replies: 3, navigation: 3, profile_views: 3 }),
      },
    ]);
  });

  it("does not treat a story with too few viewers as a denied access", async () => {
    const asked = meta((url) =>
      url.pathname.includes("/s1/")
        ? {
            status: 400,
            body: {
              error: {
                code: 10,
                message: "(#10) Not enough viewers for the media to show insights",
              },
            },
          }
        : withStory(url),
    );
    const db = database(1, true);

    const result = await runCollectMetrics(db.connect);

    expect(result).toMatchObject({ ok: true, failed: 0 });
    expect(asked.filter((url) => url.pathname.includes("/s1/"))).toHaveLength(1);
    expect(db.callsOf("metrics_store_post")).toEqual([]);
    expect(db.callsOf("metrics_collection_note")).toEqual([{ p_channel: uuid(1), p_error: null }]);
    expect(db.callsOf("metrics_collection_done")).toHaveLength(1);
  });

  it("stores nothing and retries later when Meta does not answer", async () => {
    meta((url) => (url.pathname.endsWith("/insights") ? { status: 500, body: {} } : healthy(url)));
    const db = database(1, true);

    const result = await runCollectMetrics(db.connect);

    expect(result).toMatchObject({ ok: true, failed: 1 });
    expect(db.callsOf("metrics_collection_done")).toEqual([]);
    expect(db.callsOf("metrics_collection_note")).toEqual([
      { p_channel: uuid(1), p_error: "unavailable" },
    ]);
  });
});
