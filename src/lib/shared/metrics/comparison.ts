import { DAY_MS, addMonthsToDate, daysBetweenDates, isOlderThan } from "@/lib/shared/dates";
import { MetricKey } from "@/lib/shared/enums";
import type { MetricTotal, Overview } from "@/lib/shared/metrics/compute";
import type { BreakdownRow } from "@/lib/shared/metrics/dto";

export const COVERAGE_MIN = 0.8;
export const PERCENT_BASE_MIN = 30;
export const RELEVANT_CHANGE = 0.1;
export const STRONG_DROP = 0.2;
export const FOLLOWERS_MIN_CHANGE = 5;
export const FOLLOWERS_MIN_SHARE = 0.005;
export const POST_MIN_AGE_DAYS = 7;
export const MIN_POSTS_PER_GROUP = 3;
export const MIN_POSTS_IN_PERIOD = 8;

export const Trend = {
  Up: "up",
  Down: "down",
  Flat: "flat",
  None: "none",
  Blocked: "blocked",
} as const;
export type Trend = (typeof Trend)[keyof typeof Trend];

export type Delta = {
  absolute: number;
  percent: number | null;
  trend: Trend;
  perDay?: boolean;
};

export const Comparability = {
  Ok: "ok",
  None: "none",
  CurrentMissing: "current_missing",
  PreviousMissing: "previous_missing",
} as const;
export type Comparability = (typeof Comparability)[keyof typeof Comparability];

const noDelta: Delta = { absolute: 0, percent: null, trend: Trend.None };
const blockedDelta: Delta = { absolute: 0, percent: null, trend: Trend.Blocked };

const directionOf = (absolute: number): Trend => (absolute > 0 ? Trend.Up : Trend.Down);

export const deltaOf = (current: number | undefined, previous: number | undefined): Delta => {
  if (current === undefined || previous === undefined) return noDelta;
  const absolute = current - previous;
  const ratio = previous === 0 ? null : absolute / previous;
  const percent = previous >= PERCENT_BASE_MIN ? ratio : null;
  const small = ratio !== null && Math.abs(ratio) < RELEVANT_CHANGE;
  if (absolute === 0 || small) return { absolute, percent, trend: Trend.Flat };
  return { absolute, percent, trend: directionOf(absolute) };
};

export const isRelevantFollowerChange = (change: number, followers: number): boolean =>
  Math.abs(change) >= Math.max(FOLLOWERS_MIN_CHANGE, followers * FOLLOWERS_MIN_SHARE);

const isCovered = (total: MetricTotal | undefined, from: string, to: string): boolean =>
  (total?.days ?? 0) >= (daysBetweenDates(from, to) + 1) * COVERAGE_MIN;

export const comparabilityOf = (overview: Overview, metric: MetricKey): Comparability => {
  const { previous_totals: previous, previous_from: from, previous_to: to } = overview;
  if (previous === null || from === null || to === null) return Comparability.None;
  if (!isCovered(previous[metric], from, to)) return Comparability.PreviousMissing;
  return isCovered(overview.totals[metric], overview.from, overview.to)
    ? Comparability.Ok
    : Comparability.CurrentMissing;
};

const guarded = (overview: Overview, metric: MetricKey, compare: () => Delta): Delta => {
  const status = comparabilityOf(overview, metric);
  if (status === Comparability.None) return noDelta;
  return status === Comparability.Ok ? compare() : blockedDelta;
};

const dailyDelta = (current: MetricTotal, previous: MetricTotal): Delta => {
  const delta = deltaOf(current.sum / current.days, previous.sum / previous.days);
  const absolute = Math.round(delta.absolute * 10) / 10;
  const percent =
    previous.sum >= PERCENT_BASE_MIN ? delta.absolute / (previous.sum / previous.days) : null;
  return { ...delta, absolute, percent, perDay: true };
};

export const compareTotals = (overview: Overview, metric: MetricKey, field: "sum" | "avg") =>
  guarded(overview, metric, () => {
    const current = overview.totals[metric];
    const previous = overview.previous_totals?.[metric];
    const uneven = field === "sum" && current?.days !== previous?.days;
    if (uneven && current && previous) return dailyDelta(current, previous);
    return deltaOf(current?.[field], previous?.[field]);
  });

export const isYearComparison = (overview: Overview): boolean =>
  overview.previous_from === addMonthsToDate(overview.from, -12);

export const previousPeriodName = (yearAgo: boolean): string =>
  yearAgo ? "mesmo período do ano passado" : "período anterior";

export const previousPeriodTitle = (yearAgo: boolean): string =>
  yearAgo ? "Mesmo período do ano passado" : "Período anterior";

export const followerGain = (total: MetricTotal | undefined): number | undefined =>
  total === undefined ? undefined : total.last - total.first;

export const compareFollowers = (overview: Overview): Delta =>
  guarded(overview, MetricKey.FollowersTotal, () => {
    const total = overview.totals[MetricKey.FollowersTotal];
    const gain = followerGain(total);
    const previousGain = followerGain(overview.previous_totals?.[MetricKey.FollowersTotal]);
    if (gain === undefined || previousGain === undefined) return noDelta;
    const absolute = gain - previousGain;
    const relevant = isRelevantFollowerChange(absolute, total?.last ?? 0);
    return { absolute, percent: null, trend: relevant ? directionOf(absolute) : Trend.Flat };
  });

export const comparePosts = (overview: Overview): Delta =>
  guarded(overview, MetricKey.Reach, () =>
    deltaOf(overview.posts_published, overview.previous_posts_published ?? undefined),
  );

export const isMeasured = (postedAt: string): boolean =>
  isOlderThan(postedAt, POST_MIN_AGE_DAYS * DAY_MS);

export const medianOf = (row: BreakdownRow): number => row.median ?? row.average;

export const comparableGroups = (rows: BreakdownRow[]): BreakdownRow[] => {
  const posts = rows.reduce((sum, row) => sum + row.posts, 0);
  if (posts < MIN_POSTS_IN_PERIOD) return [];
  return rows
    .filter((row) => row.posts >= MIN_POSTS_PER_GROUP)
    .sort((left, right) => medianOf(right) - medianOf(left));
};

export const Standing = { Above: "above", Near: "near", Below: "below" } as const;
export type Standing = (typeof Standing)[keyof typeof Standing];

export const standingLabels: Record<Standing, string> = {
  [Standing.Above]: "acima do típico",
  [Standing.Near]: "perto do típico",
  [Standing.Below]: "abaixo do típico",
};

export const standingOf = (value: number, typical: number | null): Standing | null => {
  if (typical === null || typical <= 0) return null;
  const ratio = (value - typical) / typical;
  if (Math.abs(ratio) < RELEVANT_CHANGE) return Standing.Near;
  return ratio > 0 ? Standing.Above : Standing.Below;
};
