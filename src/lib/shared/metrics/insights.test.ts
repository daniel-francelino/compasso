import { describe, expect, it } from "vitest";
import type { BreakdownRow, TopPost } from "@/lib/shared/metrics/dto";
import { bestFormatOf, bestHourOf, bestPostOf, bestWeekdayOf } from "@/lib/shared/metrics/insights";

const row = (key: string, posts: number, average: number): BreakdownRow => ({
  key,
  posts,
  average,
  total: posts * average,
});

const post = (id: string, reach: number): TopPost => ({
  external_media_id: id,
  permalink: null,
  media_type: "IMAGE",
  product_type: "FEED",
  posted_at: "2026-10-12T15:00:00Z",
  caption_excerpt: null,
  metrics: { reach },
  age_bucket: "h24",
  content_channel_id: null,
  item_id: null,
  item_title: null,
});

describe("bestFormatOf", () => {
  it("compares the two best medians among groups with enough posts", () => {
    const best = bestFormatOf([row("REELS", 5, 90), row("IMAGE", 8, 30), row("STORY", 1, 500)]);
    expect(best).toEqual({
      label: "Reels",
      median: 90,
      otherLabel: "Posts de imagem",
      otherMedian: 30,
    });
  });

  it("needs eight posts in the period and three per group", () => {
    expect(bestFormatOf([row("REELS", 4, 90), row("IMAGE", 3, 30)])).toBeNull();
    expect(bestFormatOf([row("REELS", 6, 90), row("IMAGE", 2, 30)])).toBeNull();
    expect(bestFormatOf([row("REELS", 5, 90), row("IMAGE", 3, 30)])).not.toBeNull();
  });

  it("says nothing when the difference is below ten percent", () => {
    expect(bestFormatOf([row("REELS", 5, 32), row("IMAGE", 5, 30)])).toBeNull();
  });
});

describe("best weekday and hour", () => {
  it("are stated separately, never combined", () => {
    expect(bestWeekdayOf([row("4", 4, 50), row("2", 6, 20)])).toBe("quintas");
    expect(bestHourOf([row("19", 5, 60), row("9", 4, 20)])).toBe("19h");
    expect(bestHourOf([row("19", 8, 60)])).toBeNull();
  });
});

describe("bestPostOf", () => {
  it("describes the top post by the chosen metric in the brand zone", () => {
    expect(bestPostOf([post("m1", 4820)], "reach", "America/Sao_Paulo")).toEqual({
      externalMediaId: "m1",
      postedLabel: "12/10",
      value: 4820,
    });
  });

  it("ignores a post without the metric or without result", () => {
    expect(bestPostOf([], "reach", "UTC")).toBeNull();
    expect(bestPostOf([post("m1", 0)], "reach", "UTC")).toBeNull();
    expect(bestPostOf([post("m1", 10)], "saves", "UTC")).toBeNull();
  });
});
