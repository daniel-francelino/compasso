import { describe, expect, it } from "vitest";
import { MetricKey } from "@/lib/shared/enums";
import { Trend, comparableGroups, compareTotals, deltaOf } from "@/lib/shared/metrics/comparison";
import type { MetricTotal, Overview } from "@/lib/shared/metrics/compute";
import { buildHighlights, summarySentence } from "@/lib/shared/metrics/highlights";

const total = (patch: Partial<MetricTotal> = {}): MetricTotal => ({
  sum: 100,
  avg: 10,
  days: 10,
  first: 1000,
  last: 1100,
  ...patch,
});

const overview = (patch: Partial<Overview> = {}): Overview => ({
  timezone: "America/Sao_Paulo",
  from: "2026-10-01",
  to: "2026-10-10",
  previous_from: "2026-09-21",
  previous_to: "2026-09-30",
  granularity: "day",
  first_day: "2026-09-01",
  last_day: "2026-10-10",
  totals: {
    [MetricKey.Reach]: total({ avg: 150 }),
    [MetricKey.FollowersTotal]: total({ first: 1000, last: 1214 }),
    [MetricKey.Interactions]: total({ sum: 300 }),
  },
  previous_totals: {
    [MetricKey.Reach]: total({ avg: 100 }),
    [MetricKey.FollowersTotal]: total({ first: 900, last: 1000 }),
    [MetricKey.Interactions]: total({ sum: 200 }),
  },
  series: {},
  previous_series: null,
  posts_published: 9,
  previous_posts_published: 14,
  ...patch,
});

const base = { bestPost: null, bestFormat: null, bestWeekday: null, bestHour: null };

const find = (current: Overview, id: string) =>
  buildHighlights({ ...base, overview: current }).find((item) => item.id === id);

const reachOf = (current: number, previous: number, days = 10) =>
  overview({
    totals: { [MetricKey.Reach]: total({ avg: current }) },
    previous_totals: { [MetricKey.Reach]: total({ avg: previous, days }) },
  });

describe("deltaOf", () => {
  it("treats a change below ten percent as stable", () => {
    expect(deltaOf(109, 100).trend).toBe(Trend.Flat);
    expect(deltaOf(110, 100)).toEqual({ absolute: 10, percent: 0.1, trend: Trend.Up });
    expect(deltaOf(90, 100).trend).toBe(Trend.Down);
  });

  it("gives a percent only from a previous value of thirty", () => {
    expect(deltaOf(58, 29)).toEqual({ absolute: 29, percent: null, trend: Trend.Up });
    expect(deltaOf(60, 30).percent).toBe(1);
    expect(deltaOf(5, 0)).toEqual({ absolute: 5, percent: null, trend: Trend.Up });
  });

  it("has no trend when a value is missing", () => {
    expect(deltaOf(undefined, 10).trend).toBe(Trend.None);
    expect(deltaOf(10, undefined).trend).toBe(Trend.None);
  });
});

describe("coverage", () => {
  it("needs eighty percent of the days of both periods", () => {
    expect(compareTotals(reachOf(150, 100, 8), MetricKey.Reach, "avg").trend).toBe(Trend.Up);
    expect(compareTotals(reachOf(150, 100, 7), MetricKey.Reach, "avg").trend).toBe(Trend.Blocked);
  });

  it("gives no percent for two days out of thirty and says why", () => {
    const thin = overview({
      from: "2026-11-01",
      to: "2026-11-30",
      previous_from: "2026-10-02",
      previous_to: "2026-10-31",
      totals: { [MetricKey.Reach]: total({ avg: 900, days: 30 }) },
      previous_totals: { [MetricKey.Reach]: total({ avg: 90, days: 2 }) },
    });
    const items = buildHighlights({ ...base, overview: thin });
    expect(items.map((item) => item.text)).toContain(
      "Ainda não dá para comparar: faltam dados do período anterior.",
    );
    expect(items.some((item) => item.text.includes("%"))).toBe(false);
    expect(summarySentence(thin, "Em novembro")).toBeNull();
  });
});

describe("posts", () => {
  it("compares groups only with eight posts in the period and three per group", () => {
    const row = (key: string, posts: number) => ({ key, posts, average: 1, total: posts });
    expect(comparableGroups([row("a", 4), row("b", 3)])).toEqual([]);
    expect(comparableGroups([row("a", 6), row("b", 2)]).map((item) => item.key)).toEqual(["a"]);
  });
});

describe("buildHighlights", () => {
  it("states the follower gain and the previous balance", () => {
    expect(find(overview(), "followers")?.text).toBe(
      "O perfil ganhou 214 seguidores. No período anterior, o saldo foi de +100.",
    );
  });

  it("states a follower gain only from max(5, 0.5%)", () => {
    const followers = (last: number) =>
      overview({ totals: { [MetricKey.FollowersTotal]: total({ first: 2000, last }) } });
    expect(find(followers(2009), "followers")).toBeUndefined();
    expect(find(followers(2011), "followers")).toBeDefined();
  });

  it("says a loss was a loss, without comparing it with a positive balance as less", () => {
    const loss = overview({
      totals: { [MetricKey.FollowersTotal]: total({ first: 1000, last: 980 }) },
    });
    expect(find(loss, "followers")?.text).toBe(
      "O perfil perdeu 20 seguidores. No período anterior, o saldo foi de +100.",
    );
  });

  it("groups what improved and what fell", () => {
    expect(find(reachOf(150, 100), "reach")).toMatchObject({
      text: "O alcance médio por dia subiu 50% em relação ao período anterior.",
      tone: "good",
    });
    expect(find(reachOf(79, 100), "reach")).toMatchObject({ tone: "bad", importance: 1 });
    expect(find(reachOf(85, 100), "reach")).toMatchObject({ tone: "bad", importance: 2 });
    expect(find(reachOf(105, 100), "reach")).toBeUndefined();
  });

  it("uses absolute values on a small base", () => {
    expect(find(reachOf(25, 12), "reach")?.text).toBe(
      "O alcance médio por dia passou de 12 para 25 em relação ao período anterior.",
    );
  });

  it("keeps at most three sentences in each group", () => {
    const items = buildHighlights({
      overview: overview(),
      bestPost: { externalMediaId: "m1", postedLabel: "12/10", value: 4820 },
      bestFormat: { label: "Reels", median: 90, otherLabel: "Posts de imagem", otherMedian: 30 },
      bestWeekday: "quintas",
      bestHour: "19h",
    });
    for (const tone of ["good", "bad", "neutral"]) {
      expect(items.filter((item) => item.tone === tone).length).toBeLessThanOrEqual(3);
    }
  });

  it("states the posting rhythm and no template states a cause", () => {
    const items = buildHighlights({
      overview: overview(),
      bestPost: { externalMediaId: "m1", postedLabel: "12/10", value: 4820 },
      bestFormat: { label: "Reels", median: 90, otherLabel: "Posts de imagem", otherMedian: 30 },
      bestWeekday: "quintas",
      bestHour: "19h",
    });
    const drop = buildHighlights({ ...base, overview: reachOf(50, 100) });
    expect(
      [...items, ...drop].every((item) => !/porque|devido|por causa|graças/i.test(item.text)),
    ).toBe(true);
    expect(buildHighlights({ ...base, overview: overview() }).map((item) => item.text)).toContain(
      "Foram 9 posts, contra 14 no período anterior.",
    );
  });

  it("asks for patience without any data", () => {
    const items = buildHighlights({ ...base, overview: overview({ totals: {} }) });
    expect(items.map((item) => item.id)).toEqual(["little-data"]);
  });
});

describe("summarySentence", () => {
  it("joins the follower gain and the reach change", () => {
    expect(summarySentence(overview(), "Em outubro")).toBe(
      "Em outubro, o perfil ganhou 214 seguidores e o alcance médio por dia subiu 50%.",
    );
  });

  it("is empty when nothing is worth saying", () => {
    const quiet = overview({
      totals: { [MetricKey.FollowersTotal]: total({ first: 1000, last: 1000 }) },
      previous_totals: null,
    });
    expect(summarySentence(quiet, "Em outubro")).toBeNull();
  });
});

describe("uneven coverage", () => {
  const flat = overview({
    totals: { [MetricKey.Interactions]: total({ sum: 80, days: 8 }) },
    previous_totals: { [MetricKey.Interactions]: total({ sum: 100, days: 10 }) },
  });

  it("shows no drop for a flat series with missing days", () => {
    expect(compareTotals(flat, MetricKey.Interactions, "sum")).toMatchObject({
      trend: Trend.Flat,
      perDay: true,
    });
    expect(find(flat, "interactions")).toBeUndefined();
  });
});

describe("summary wording", () => {
  it("does not name the profile before a reach only summary", () => {
    const reachOnly = reachOf(150, 100);
    expect(summarySentence(reachOnly, "Em outubro")).toBe(
      "Em outubro, o alcance médio por dia subiu 50%.",
    );
  });

  it("names last year in a year comparison", () => {
    const yearly = overview({ previous_from: "2025-10-01", previous_to: "2025-10-10" });
    expect(find(yearly, "interactions")?.text).toContain("mesmo período do ano passado");
  });
});
