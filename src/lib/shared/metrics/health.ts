import { z } from "zod";
import { addDaysToDate, daysBetweenDates, eachDate } from "@/lib/shared/dates";
import { MetricGranularity, MetricKey } from "@/lib/shared/enums";
import { formatDateOnly, formatNumber } from "@/lib/shared/format";
import {
  Comparability,
  comparabilityOf,
  isYearComparison,
  previousPeriodName,
} from "@/lib/shared/metrics/comparison";
import type { Overview } from "@/lib/shared/metrics/compute";

export const reportHealthSchema = z.object({
  daysWithData: z.number().int(),
  periodDays: z.number().int(),
  firstDay: z.string().nullable(),
  partial: z.boolean(),
  comparison: z.nativeEnum(Comparability),
  yearAgo: z.boolean().optional(),
});

export type ReportHealth = z.infer<typeof reportHealthSchema>;

export const PARTIAL_NOTICE = "Dados parciais: o Instagram ainda está atualizando os últimos dias.";

export const reportHealth = (overview: Overview, today: string): ReportHealth => {
  const days = Object.entries(overview.totals)
    .filter(([metric]) => metric !== MetricKey.FollowersTotal)
    .map(([, total]) => total.days);
  return {
    daysWithData: Math.max(0, ...days),
    periodDays: daysBetweenDates(overview.from, overview.to) + 1,
    firstDay: overview.first_day,
    partial: overview.to >= addDaysToDate(today, -1),
    comparison: comparabilityOf(overview, MetricKey.Reach),
    yearAgo: isYearComparison(overview),
  };
};

const LISTED_GAPS = 6;

export const missingDaysText = (overview: Overview): string | null => {
  if (overview.granularity !== MetricGranularity.Day) return null;
  const points = overview.series[MetricKey.Reach] ?? [];
  if (points.length === 0) return null;
  const measured = new Set(points.map((point) => point.start));
  const gaps = eachDate(overview.from, overview.to).filter((day) => !measured.has(day));
  if (gaps.length === 0) return null;
  const listed = gaps.slice(0, LISTED_GAPS).map(formatDateOnly).join(", ");
  const rest = gaps.length - LISTED_GAPS;
  return `Sem alcance em: ${listed}${rest > 0 ? ` e mais ${formatNumber(rest)}` : ""}.`;
};

export const coverageText = (health: ReportHealth): string =>
  `Dados de ${formatNumber(health.daysWithData)} dos ${formatNumber(health.periodDays)} dias.`;

export const healthLine = (health: ReportHealth): string =>
  [
    coverageText(health),
    health.firstDay === null ? null : `Dados a partir de ${formatDateOnly(health.firstDay)}.`,
    health.partial ? PARTIAL_NOTICE : null,
  ]
    .filter((part): part is string => part !== null)
    .join(" ");

export const missingNotes = (health: ReportHealth): string[] => {
  const missing = health.periodDays - health.daysWithData;
  const notes: string[] = [];
  if (missing > 0) {
    notes.push(
      missing === 1
        ? "1 dia do período está sem dados. Ele não conta como zero."
        : `${formatNumber(missing)} dias do período estão sem dados. Eles não contam como zero.`,
    );
  }
  if (health.comparison === Comparability.PreviousMissing) {
    const period = previousPeriodName(health.yearAgo === true);
    notes.push(`Ainda não dá para comparar: faltam dados do ${period}.`);
  }
  if (health.comparison === Comparability.CurrentMissing) {
    notes.push("Ainda não dá para comparar: faltam dados deste período.");
  }
  return notes;
};
