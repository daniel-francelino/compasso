import { afterEach, describe, expect, it, vi } from "vitest";
import { ContentFormat } from "@/lib/shared/enums";
import { classifyFailure } from "@/lib/shared/social/graph.server";
import {
  fetchAccountDay,
  fetchAudience,
  fetchPostMetrics,
} from "@/lib/shared/social/instagram-insights.server";
import { getPublishingQuota, startPublication } from "@/lib/shared/social/instagram-publish.server";
import {
  exchangeCode,
  getGrantedScopes,
  getProfile,
  instagramAuthorizeUrl,
  listAccounts,
} from "@/lib/shared/social/instagram.server";
import { PublishErrorCode } from "@/lib/shared/social/publish-codes";

type Call = { url: string; body: string | null; authorization: string | null };

const respondWith = (...replies: { status?: number; body: unknown }[]): Call[] => {
  const calls: Call[] = [];
  const queue = [...replies];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: URL | string, init?: RequestInit) => {
      calls.push({
        url: String(input),
        body: init?.body?.toString() ?? null,
        authorization: new Headers(init?.headers).get("authorization"),
      });
      const reply = queue.shift() ?? { status: 500, body: {} };
      return new Response(JSON.stringify(reply.body), { status: reply.status ?? 200 });
    }),
  );
  return calls;
};

const image = { mimeType: "image/jpeg", url: "https://signed.example/a.jpg" };
const video = { mimeType: "video/quicktime", url: "https://signed.example/v.mov" };
const config = {
  appId: "app",
  appSecret: "secret",
  configId: "cfg",
  redirectUri: "https://app.example/cb",
  tokenKey: "key",
};

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("classifyFailure", () => {
  it("maps an invalid token to a lost connection", () => {
    expect(classifyFailure(400, { error: { code: 190, message: "expired" } })).toMatchObject({
      code: PublishErrorCode.ConnectionExpired,
      transient: false,
    });
    expect(classifyFailure(401, null).code).toBe(PublishErrorCode.ConnectionExpired);
  });

  it("maps the daily post limit", () => {
    expect(classifyFailure(400, { error: { code: 9, error_subcode: 2207042 } }).code).toBe(
      PublishErrorCode.LimitReached,
    );
  });

  it("treats throttling and server errors as transient", () => {
    expect(classifyFailure(400, { error: { code: 4 } })).toMatchObject({
      code: PublishErrorCode.Unavailable,
      transient: true,
    });
    expect(classifyFailure(503, null).transient).toBe(true);
  });

  it("flags permission and object access errors", () => {
    const denied = [{ code: 10 }, { code: 200 }, { code: 299 }, { code: 100, error_subcode: 33 }];
    for (const error of denied) {
      expect(classifyFailure(400, { error }).accessDenied).toBe(true);
    }
    for (const error of [{ code: 100 }, { code: 300 }, { code: 4 }, { code: 190 }]) {
      expect(classifyFailure(400, { error }).accessDenied).toBe(false);
    }
  });

  it("maps a download failure to media not ready", () => {
    expect(classifyFailure(400, { error: { code: 9004 } }).code).toBe(
      PublishErrorCode.MediaNotReady,
    );
  });

  it("falls back to a rejection and keeps the provider text short", () => {
    const failure = classifyFailure(400, { error: { code: 100, message: "x".repeat(500) } });
    expect(failure.code).toBe(PublishErrorCode.Rejected);
    expect(failure.provider.length).toBeLessThanOrEqual(200);
  });
});

describe("startPublication", () => {
  it("creates an image container with the caption", async () => {
    const calls = respondWith({ body: { id: "c1" } });
    const result = await startPublication("tok", "ig1", {
      format: ContentFormat.Image,
      caption: "Legenda",
      media: [image],
    });
    expect(result).toEqual({ ok: true, data: { id: "c1" } });
    expect(calls).toHaveLength(1);
    expect(calls[0]?.url).toContain("/ig1/media");
    expect(calls[0]?.body).toContain("image_url=");
    expect(calls[0]?.body).toContain("caption=Legenda");
    expect(calls[0]?.authorization).toBe("Bearer tok");
    expect(calls[0]?.body).not.toContain("access_token");
  });

  it("marks a video item of a carousel as a video", async () => {
    const calls = respondWith(
      { body: { id: "k1" } },
      { body: { id: "k2" } },
      { body: { id: "parent" } },
    );
    await startPublication("tok", "ig1", {
      format: ContentFormat.Carousel,
      caption: "x",
      media: [image, video],
    });
    expect(calls[0]?.body).not.toContain("media_type");
    expect(calls[1]?.body).toContain("media_type=VIDEO");
    expect(calls[1]?.body).toContain("video_url=");
    expect(calls[1]?.body).toContain("is_carousel_item=true");
  });

  it("creates children first and then the carousel container", async () => {
    const calls = respondWith(
      { body: { id: "k1" } },
      { body: { id: "k2" } },
      { body: { id: "parent" } },
    );
    const result = await startPublication("tok", "ig1", {
      format: ContentFormat.Carousel,
      caption: "x",
      media: [image, image],
    });
    expect(result).toEqual({ ok: true, data: { id: "parent" } });
    expect(calls[0]?.body).toContain("is_carousel_item=true");
    expect(calls[2]?.body).toContain("media_type=CAROUSEL");
    expect(calls[2]?.body).toContain("children=k1%2Ck2");
  });

  it("creates a reel container from a video", async () => {
    const calls = respondWith({ body: { id: "r1" } });
    await startPublication("tok", "ig1", {
      format: ContentFormat.Reel,
      caption: "r",
      media: [video],
    });
    expect(calls[0]?.body).toContain("media_type=REELS");
    expect(calls[0]?.body).toContain("video_url=");
  });

  it("stops at the first child that fails", async () => {
    const calls = respondWith({ status: 400, body: { error: { code: 9004 } } });
    const result = await startPublication("tok", "ig1", {
      format: ContentFormat.Carousel,
      caption: "x",
      media: [image, image],
    });
    expect(result).toMatchObject({ ok: false, code: PublishErrorCode.MediaNotReady });
    expect(calls).toHaveLength(1);
  });

  it("reports a network failure as transient", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("offline")));
    const result = await startPublication("tok", "ig1", {
      format: ContentFormat.Image,
      caption: "",
      media: [image],
    });
    expect(result).toMatchObject({ ok: false, transient: true });
  });
});

describe("quota and profile", () => {
  it("reads the publishing quota", async () => {
    respondWith({ body: { data: [{ quota_usage: 12, config: { quota_total: 100 } }] } });
    expect(await getPublishingQuota("tok", "ig1")).toEqual({
      ok: true,
      data: { used: 12, total: 100 },
    });
  });

  it("reads the profile of the chosen account", async () => {
    const calls = respondWith({ body: { username: "aurora", followers_count: 10 } });
    expect(await getProfile("tok", "17841")).toEqual({
      ok: true,
      data: { accountId: "17841", username: "aurora", displayName: null, followersCount: 10 },
    });
    expect(calls[0]?.url).toContain("https://graph.facebook.com/v27.0/17841?");
  });
});

describe("oauth", () => {
  it("builds the authorization URL from the configuration, without scopes", () => {
    const url = new URL(instagramAuthorizeUrl(config, "signed"));
    expect(`${url.origin}${url.pathname}`).toBe("https://www.facebook.com/dialog/oauth");
    expect(Object.fromEntries(url.searchParams)).toEqual({
      client_id: "app",
      config_id: "cfg",
      redirect_uri: "https://app.example/cb",
      response_type: "code",
      override_default_response_type: "true",
      state: "signed",
    });
  });

  it("exchanges the code in one call for a token with no expiry", async () => {
    const calls = respondWith({ body: { access_token: "system" } });
    expect(await exchangeCode(config, "code123")).toEqual({
      ok: true,
      data: { token: "system", expiresAt: null },
    });
    expect(calls).toHaveLength(1);
    expect(calls[0]?.url).toContain("https://graph.facebook.com/v27.0/oauth/access_token?");
    expect(calls[0]?.url).toContain("code=code123");
    expect(calls[0]?.url).not.toContain("access_token=");
  });

  it("accepts a null expiry", async () => {
    respondWith({ body: { access_token: "system", expires_in: null } });
    expect(await exchangeCode(config, "c")).toEqual({
      ok: true,
      data: { token: "system", expiresAt: null },
    });
  });

  it("fails when the account list cannot be read to the end", async () => {
    respondWith({ body: { data: [{ id: "1" }], paging: { next: "https://graph.example/n" } } });
    expect(await listAccounts("tok")).toMatchObject({ ok: false });
    const page = { body: { data: [], paging: { cursors: { after: "a" }, next: "n" } } };
    const calls = respondWith(page, page, page, page, page);
    expect(await listAccounts("tok")).toMatchObject({ ok: false });
    expect(calls).toHaveLength(5);
  });

  it("keeps the expiry when the exchange returns one", async () => {
    respondWith({ body: { access_token: "system", expires_in: 5184000 } });
    const result = await exchangeCode(config, "c");
    expect(result.ok && result.data.expiresAt?.getTime()).toBeGreaterThan(
      Date.now() + 5_000_000_000,
    );
  });

  it("fails when the code is refused", async () => {
    respondWith({ status: 400, body: { error: { code: 100, message: "bad code" } } });
    expect(await exchangeCode(config, "c")).toMatchObject({ ok: false });
  });

  it("lists the granted accounts across pages", async () => {
    const calls = respondWith(
      {
        body: {
          data: [{ id: "1", username: "a" }],
          paging: { cursors: { after: "next-page" }, next: "https://graph.example/next" },
        },
      },
      { body: { data: [{ id: "2" }], paging: { cursors: { after: "end" } } } },
    );
    expect(await listAccounts("tok")).toEqual({
      ok: true,
      data: [
        { id: "1", username: "a" },
        { id: "2", username: null },
      ],
    });
    expect(calls[1]?.url).toContain("after=next-page");
  });

  it("keeps only the granted permissions", async () => {
    respondWith({
      body: {
        data: [
          { permission: "instagram_basic", status: "granted" },
          { permission: "instagram_manage_insights", status: "declined" },
        ],
      },
    });
    expect(await getGrantedScopes("tok")).toEqual(["instagram_basic"]);
  });

  it("treats the permissions as unknown when they cannot be trusted", async () => {
    respondWith(
      { status: 400, body: { error: { code: 100 } } },
      { body: { data: [{ permission: "public_profile", status: "granted" }] } },
    );
    expect(await getGrantedScopes("tok")).toEqual([]);
    expect(await getGrantedScopes("tok")).toEqual([]);
  });
});

describe("insights", () => {
  it("maps the account totals of a day to the stored metrics", async () => {
    respondWith({
      body: {
        data: [
          { name: "reach", total_value: { value: 120 } },
          { name: "total_interactions", total_value: { value: 30 } },
          { name: "unknown_metric", total_value: { value: 1 } },
        ],
      },
    });
    expect(await fetchAccountDay("tok", "ig1", "2026-10-01", "America/Sao_Paulo")).toEqual({
      ok: true,
      data: {
        values: [
          { day: "2026-10-01", metric: "reach", value: 120 },
          { day: "2026-10-01", metric: "interactions", value: 30 },
        ],
        refused: [],
      },
    });
  });

  it("reads post metrics one by one when one of them is refused", async () => {
    const refused = { status: 400, body: { error: { code: 100 } } };
    const one = (name: string, value: number) => ({
      body: { data: [{ name, values: [{ value }] }] },
    });
    respondWith(
      refused,
      one("reach", 500),
      refused,
      one("likes", 4),
      one("comments", 2),
      one("saved", 7),
      one("shares", 1),
      one("total_interactions", 14),
    );
    expect(await fetchPostMetrics("tok", "m1")).toEqual({
      ok: true,
      data: {
        values: { reach: 500, likes: 4, comments: 2, saves: 7, shares: 1, interactions: 14 },
        refused: ["views"],
      },
    });
  });

  it("builds the audience from the breakdowns that answer", async () => {
    const breakdown = (key: string, value: number) => ({
      body: {
        data: [
          {
            name: "follower_demographics",
            total_value: { breakdowns: [{ results: [{ dimension_values: [key], value }] }] },
          },
        ],
      },
    });
    respondWith(
      breakdown("BR", 90),
      { status: 400, body: {} },
      breakdown("25-34", 40),
      breakdown("F", 60),
    );
    const result = await fetchAudience("tok", "ig1");
    expect(result.ok && result.data.map((row) => row.dimension)).toEqual(["country", "age_gender"]);
  });
});

describe("startPublication by format", () => {
  const send = async (format: string, media: typeof image) => {
    const calls = respondWith({ body: { id: "c1" } });
    await startPublication("tok", "ig1", { format, caption: "Legenda", media: [media] });
    return new URLSearchParams(calls[0]?.body ?? "");
  };

  it.each([
    [image, "image_url"],
    [video, "video_url"],
  ])("sends a story without a caption", async (media, field) => {
    const params = await send(ContentFormat.Story, media);
    expect(params.get("media_type")).toBe("STORIES");
    expect(params.get(field)).toBe(media.url);
    expect(params.has("caption")).toBe(false);
  });

  it("publishes a video post as a Reel", async () => {
    const params = await send(ContentFormat.Image, video);
    expect(params.get("media_type")).toBe("REELS");
    expect(params.get("video_url")).toBe(video.url);
    expect(params.get("caption")).toBe("Legenda");
  });
});
