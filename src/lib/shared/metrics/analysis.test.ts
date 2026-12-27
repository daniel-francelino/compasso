import { describe, expect, it } from "vitest";
import { MetricCompare, MetricKey } from "@/lib/shared/enums";
import { audienceSections } from "@/lib/shared/metrics/audience";
import {
  Standing,
  Trend,
  compareFollowers,
  comparePosts,
  compareTotals,
  standingOf,
} from "@/lib/shared/metrics/comparison";
import { type Overview, engagementRate } from "@/lib/shared/metrics/compute";
import {
  healthLine,
  missingDaysText,
  missingNotes,
  reportHealth,
} from "@/lib/shared/metrics/health";
import { reportSentencesSchema, reportSnapshotSchema } from "@/lib/shared/metrics/report";
import type { Analysis } from "@/lib/shared/metrics/report";
import { buildReportSnapshot, generatedSentences } from "@/lib/shared/metrics/snapshot";
import { buildSuggestions } from "@/lib/shared/metrics/suggestions";

const total = (sum: number, avg: number, days: number) => ({
  sum,
  avg,
  days,
  first: 0,
  last: 0,
});

const overview = (patch: Partial<Overview> = {}): Overview => ({
  timezone: "America/Sao_Paulo",
  from: "2026-11-01",
  to: "2026-11-30",
  previous_from: "2026-10-02",
  previous_to: "2026-10-31",
  granularity: "day",
  first_day: "2026-09-10",
  last_day: "2026-11-30",
  totals: { [MetricKey.Reach]: total(2800, 100, 28) },
  previous_totals: { [MetricKey.Reach]: total(6000, 200, 30) },
  series: { [MetricKey.Reach]: [{ start: "2026-11-01", value: 100 }] },
  previous_series: null,
  posts_published: 9,
  previous_posts_published: 14,
  ...patch,
});

const analysis: Analysis = {
  overview: overview(),
  topPosts: [],
  formats: [],
  weekdays: [],
  hours: [],
  audience: [],
  plan: { planned: 0, published: 0, automatic: 0, published_automatically: 0, failed: 0 },
  marks: [],
};

const range = { from: "2026-11-01", to: "2026-11-30" };

describe("data health", () => {
  it("counts the days with data and flags the last days as partial", () => {
    expect(healthLine(reportHealth(overview(), "2026-12-01"))).toBe(
      "Dados de 28 dos 30 dias. Dados a partir de 10/09/2026. Dados parciais: o Instagram ainda está atualizando os últimos dias.",
    );
    expect(reportHealth(overview(), "2026-12-05").partial).toBe(false);
  });

  it("ignores the follower snapshots when counting the days", () => {
    const only = overview({ totals: { [MetricKey.FollowersTotal]: total(0, 0, 30) } });
    expect(reportHealth(only, "2026-12-05").daysWithData).toBe(0);
  });

  it("says that missing days are not zero", () => {
    expect(missingNotes(reportHealth(overview(), "2026-12-05"))).toEqual([
      "2 dias do período estão sem dados. Eles não contam como zero.",
    ]);
    expect(missingDaysText(overview())).toContain("Sem alcance em: 02/11/2026");
  });
});

describe("suggestions", () => {
  const input = { overview: overview(), bestPost: null, bestWeekday: null, bestHour: null };

  it("offers at most three tests", () => {
    const found = buildSuggestions({
      ...input,
      bestFormat: { label: "Reels", median: 90, otherLabel: "Vídeos", otherMedian: 30 },
      bestWeekday: "quintas",
      bestHour: "19h",
    });
    expect(found).toHaveLength(3);
    expect(found.every((text) => text.startsWith("Teste "))).toBe(true);
  });

  it("suggests going back to the previous rhythm", () => {
    expect(buildSuggestions({ ...input, bestFormat: null })).toEqual([
      "Teste voltar ao ritmo de 14 posts no período e compare o resultado.",
    ]);
  });
});

describe("report snapshot", () => {
  const account = { username: "aurora", followers: null };

  it("freezes the generated sentences when the manager did not edit them", () => {
    const snapshot = buildReportSnapshot({
      analysis,
      range,
      compare: MetricCompare.Previous,
      sentences: null,
      account,
    });
    expect(snapshot.version).toBe(2);
    expect(snapshot.sentences).toEqual(generatedSentences(analysis, range));
    expect(snapshot.sentences?.dropped).toContain(
      "O alcance médio por dia caiu 50% em relação ao período anterior.",
    );
    expect(reportSnapshotSchema.parse(snapshot).health?.daysWithData).toBe(28);
  });

  it("keeps the text of the manager, including a removed line", () => {
    const edited = { summary: "Mês mais calmo.", improved: [], dropped: [] };
    const snapshot = buildReportSnapshot({
      analysis,
      range,
      compare: MetricCompare.Previous,
      sentences: edited,
      account,
    });
    expect(snapshot.sentences).toEqual(edited);
  });

  it("refuses a fourth sentence", () => {
    const four = ["a", "b", "c", "d"];
    expect(
      reportSentencesSchema.safeParse({ summary: "", improved: four, dropped: [] }).success,
    ).toBe(false);
  });
});

describe("plain figures", () => {
  it("compares a post with the typical one", () => {
    expect(standingOf(120, 100)).toBe(Standing.Above);
    expect(standingOf(95, 100)).toBe(Standing.Near);
    expect(standingOf(50, 100)).toBe(Standing.Below);
    expect(standingOf(50, null)).toBeNull();
  });

  it("translates the codes and shows the audience in percent", () => {
    const sections = audienceSections([
      {
        dimension: "age_gender",
        captured_on: "2026-11-01",
        breakdown: { age: { "18-24": 1, "65+": 3 }, gender: { F: 3, M: 1 } },
      },
      { dimension: "country", captured_on: "2026-11-01", breakdown: { BR: 9, PT: 1 } },
    ]);
    expect(sections.map((section) => section.title)).toEqual(["Países", "Idade", "Gênero"]);
    expect(sections[0]?.items[0]).toMatchObject({ label: "Brasil", share: 0.9 });
    expect(sections[1]?.items.map((item) => item.label)).toEqual([
      "65 anos ou mais",
      "18 a 24 anos",
    ]);
    expect(sections[2]?.items[0]).toMatchObject({ label: "Mulheres", share: 0.75 });
  });
});

describe("comparison without enough data", () => {
  const thin = overview({
    totals: {
      [MetricKey.Reach]: total(100, 50, 2),
      [MetricKey.FollowersTotal]: { ...total(0, 0, 2), first: 100, last: 900 },
    },
    previous_totals: {
      [MetricKey.Reach]: total(6000, 200, 30),
      [MetricKey.FollowersTotal]: { ...total(0, 0, 30), first: 0, last: 100 },
    },
    posts_published: 1,
  });

  it("blocks the followers and the posts too, not only the reach", () => {
    expect(compareFollowers(thin).trend).toBe(Trend.Blocked);
    expect(comparePosts(thin)).toEqual({ absolute: 0, percent: null, trend: Trend.Blocked });
  });

  it("suggests nothing from a comparison that is not fair", () => {
    expect(
      buildSuggestions({
        overview: thin,
        bestPost: null,
        bestFormat: null,
        bestWeekday: null,
        bestHour: null,
      }),
    ).toEqual([]);
  });

  it("keeps a metric that was never collected without a value or a trend", () => {
    expect(compareTotals(overview(), MetricKey.Saves, "sum").percent).toBeNull();
    expect(overview().totals[MetricKey.Saves]).toBeUndefined();
    expect(engagementRate(undefined, 100)).toBeNull();
  });
});
