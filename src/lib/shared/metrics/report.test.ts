import { describe, expect, it } from "vitest";
import { alignSeries, bucketStarts } from "@/lib/shared/metrics/compute";
import { reportSnapshotSchema } from "@/lib/shared/metrics/report";

const publishedBefore = {
  version: 1,
  generatedAt: "2026-11-01T00:00:00Z",
  account: { username: "aurora", followers: 1000 },
  periodLabel: "Em outubro",
  compare: "previous",
  summary: null,
  highlights: [{ id: "reach", text: "O alcance cresceu 50%.", tone: "good" }],
  analysis: {
    overview: {
      timezone: "America/Sao_Paulo",
      from: "2026-10-01",
      to: "2026-10-31",
      previous_from: null,
      previous_to: null,
      granularity: "week",
      first_day: null,
      last_day: null,
      totals: {},
      previous_totals: null,
      series: {},
      previous_series: null,
      posts_published: 1,
      previous_posts_published: null,
    },
    topPosts: [
      {
        external_media_id: "m1",
        permalink: null,
        media_type: "IMAGE",
        product_type: "FEED",
        posted_at: "2026-10-12T15:00:00Z",
        caption_excerpt: null,
        metrics: { reach: 10 },
        age_bucket: "d7",
      },
    ],
    formats: [{ key: "FEED", posts: 1, average: 10, total: 10 }],
    weekdays: [],
    hours: [],
    audience: [],
    plan: { planned: 0, published: 0, automatic: 0, published_automatically: 0, failed: 0 },
    marks: [],
  },
};

describe("reportSnapshotSchema", () => {
  it("reads a published snapshot without the newer fields and without internal ids", () => {
    const parsed = reportSnapshotSchema.parse(publishedBefore);
    expect(parsed.analysis.topPosts[0]).toMatchObject({ item_id: null, item_title: null });
  });

  it("keeps the title and the origin that the portal receives", () => {
    const post = { ...publishedBefore.analysis.topPosts[0], item_title: "Post", from_app: true };
    const parsed = reportSnapshotSchema.parse({
      ...publishedBefore,
      analysis: { ...publishedBefore.analysis, topPosts: [post] },
    });
    expect(parsed.analysis.topPosts[0]).toMatchObject({ item_title: "Post", from_app: true });
  });
});

describe("curated snapshot", () => {
  it("reads marks that arrive from the portal without ids", () => {
    const parsed = reportSnapshotSchema.parse({
      ...publishedBefore,
      version: 2,
      sentences: { summary: "", improved: [], dropped: [] },
      analysis: {
        ...publishedBefore.analysis,
        marks: [{ kind: "event", label: "Feira", starts_on: "2026-10-01", ends_on: null }],
      },
    });
    expect(parsed.analysis.marks[0]).toMatchObject({ id: "", channel_id: null });
  });
});

describe("chart buckets", () => {
  it("leaves a gap, never a zero, for a day without data", () => {
    const starts = bucketStarts("2026-10-01", "2026-10-03", "day");
    expect(alignSeries([{ start: "2026-10-02", value: 7 }], starts)).toEqual([
      { start: "2026-10-01", value: null },
      { start: "2026-10-02", value: 7 },
      { start: "2026-10-03", value: null },
    ]);
  });

  it("starts weeks on Monday and months on the first day", () => {
    expect(bucketStarts("2026-10-01", "2026-10-06", "week")).toEqual(["2026-09-28", "2026-10-05"]);
    expect(bucketStarts("2026-10-20", "2026-11-02", "month")).toEqual(["2026-10-01", "2026-11-01"]);
  });
});
