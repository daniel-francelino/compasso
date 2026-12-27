import { MetricKey } from "@/lib/shared/enums";
import { formatNumber } from "@/lib/shared/format";
import { Trend, comparePosts, compareTotals } from "@/lib/shared/metrics/comparison";
import type { HighlightInput } from "@/lib/shared/metrics/highlights";

export const MAX_SUGGESTIONS = 3;

export const buildSuggestions = (input: HighlightInput): string[] => {
  const { overview, bestFormat, bestWeekday, bestHour } = input;
  const previousPosts = overview.previous_posts_published;
  const fewerPosts = previousPosts !== null && comparePosts(overview).trend === Trend.Down;
  const found = [
    bestFormat === null
      ? null
      : `Teste publicar mais ${bestFormat.label} no próximo período e compare o resultado.`,
    bestWeekday === null
      ? null
      : `Teste concentrar as publicações mais importantes nas ${bestWeekday} e compare o resultado.`,
    bestHour === null ? null : `Teste publicar perto das ${bestHour} e compare o resultado.`,
    fewerPosts
      ? `Teste voltar ao ritmo de ${formatNumber(previousPosts)} posts no período e compare o resultado.`
      : null,
  ].filter((item): item is string => item !== null);
  if (found.length > 0) return found.slice(0, MAX_SUGGESTIONS);
  const fell = [
    compareTotals(overview, MetricKey.Reach, "avg"),
    compareTotals(overview, MetricKey.Views, "sum"),
  ].some((delta) => delta.trend === Trend.Down);
  return fell
    ? ["Teste dois posts em um formato diferente do habitual e compare com o resultado típico."]
    : [];
};
