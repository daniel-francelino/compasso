import { formatNumber, formatPercent } from "@/lib/shared/format";
import { type Delta, Trend } from "@/lib/shared/metrics/comparison";

const trendWords = {
  [Trend.Up]: "subiu",
  [Trend.Down]: "caiu",
  [Trend.Flat]: "estável",
  [Trend.None]: "",
  [Trend.Blocked]: "",
} as const;

const signOf = (value: number): string => {
  if (value === 0) return "";
  return value > 0 ? "+" : "−";
};

const isDirected = (trend: Trend): boolean => trend === Trend.Up || trend === Trend.Down;

export const changeText = (delta: Delta): string => {
  const sign = (value: number): string => (isDirected(delta.trend) ? "" : signOf(value));
  const percent =
    delta.percent === null
      ? ""
      : ` (${sign(delta.percent)}${formatPercent(Math.abs(delta.percent))})`;
  const perDay = delta.perDay ? " por dia" : "";
  return `${sign(delta.absolute)}${formatNumber(Math.abs(delta.absolute))}${perDay}${percent}`;
};

export const deltaLabel = (delta: Delta): string => {
  if (delta.trend === Trend.Blocked) return "Ainda não dá para comparar";
  if (delta.trend === Trend.None) return "Sem período para comparar";
  return `${trendWords[delta.trend]} ${changeText(delta)}`;
};
