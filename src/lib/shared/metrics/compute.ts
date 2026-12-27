import { z } from "zod";
import { eachDate, startOfMonthDate, startOfWeekDate } from "@/lib/shared/dates";
import { MetricGranularity, MetricKey } from "@/lib/shared/enums";

export const totalSchema = z.object({
  sum: z.number(),
  avg: z.number(),
  days: z.number().int(),
  first: z.number(),
  last: z.number(),
});

export type MetricTotal = z.infer<typeof totalSchema>;

export const pointSchema = z.object({ start: z.string(), value: z.number() });

export type MetricPoint = z.infer<typeof pointSchema>;

export const overviewSchema = z.object({
  timezone: z.string(),
  from: z.string(),
  to: z.string(),
  previous_from: z.string().nullable(),
  previous_to: z.string().nullable(),
  granularity: z.string(),
  reach_basis: z.string().optional(),
  first_day: z.string().nullable(),
  last_day: z.string().nullable(),
  totals: z.record(z.string(), totalSchema),
  previous_totals: z.record(z.string(), totalSchema).nullable(),
  series: z.record(z.string(), z.array(pointSchema)),
  previous_series: z.record(z.string(), z.array(pointSchema)).nullable(),
  posts_published: z.number().int(),
  previous_posts_published: z.number().int().nullable(),
});

export type Overview = z.infer<typeof overviewSchema>;

export const engagementRate = (interactions: number | undefined, reach: number | undefined) =>
  interactions === undefined || reach === undefined || reach === 0 ? null : interactions / reach;

export const SUMMED_METRICS: readonly MetricKey[] = [
  MetricKey.Views,
  MetricKey.ProfileViews,
  MetricKey.AccountsEngaged,
  MetricKey.Interactions,
  MetricKey.Likes,
  MetricKey.Comments,
  MetricKey.Saves,
  MetricKey.Shares,
  MetricKey.ProfileLinkTaps,
  MetricKey.Follows,
  MetricKey.Unfollows,
];

export const hasEnoughData = (overview: Overview): boolean =>
  Object.values(overview.totals).some((total) => total.days > 0);

const bucketOf = (day: string, granularity: string): string => {
  if (granularity === MetricGranularity.Month) return startOfMonthDate(day);
  return granularity === MetricGranularity.Week ? startOfWeekDate(day, true) : day;
};

export const bucketStarts = (from: string, to: string, granularity: string): string[] => [
  ...new Set(eachDate(from, to).map((day) => bucketOf(day, granularity))),
];

export type GapPoint = { start: string; value: number | null };

export const alignSeries = (points: MetricPoint[], starts: string[]): GapPoint[] => {
  const values = new Map(points.map((point) => [point.start, point.value]));
  return starts.map((start) => ({ start, value: values.get(start) ?? null }));
};
