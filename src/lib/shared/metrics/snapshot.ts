import { nowIso, todayInZone } from "@/lib/shared/dates";
import type { MetricCompare } from "@/lib/shared/enums";
import { reportHealth } from "@/lib/shared/metrics/health";
import {
  type Highlight,
  type HighlightInput,
  HighlightTone,
  buildHighlights,
  summarySentence,
} from "@/lib/shared/metrics/highlights";
import { bestFormatOf, bestHourOf, bestPostOf, bestWeekdayOf } from "@/lib/shared/metrics/insights";
import { type DateRange, periodLabel } from "@/lib/shared/metrics/period";
import { PostRanking } from "@/lib/shared/metrics/ranking";
import type { Analysis, ReportSentences, ReportSnapshot } from "@/lib/shared/metrics/report";

export const highlightInputOf = (analysis: Analysis, rankBy: PostRanking): HighlightInput => ({
  overview: analysis.overview,
  bestPost: bestPostOf(analysis.topPosts, rankBy, analysis.overview.timezone),
  bestFormat: bestFormatOf(analysis.formats),
  bestWeekday: bestWeekdayOf(analysis.weekdays),
  bestHour: bestHourOf(analysis.hours),
});

const textsOf = (highlights: Highlight[], tone: HighlightTone): string[] =>
  highlights.filter((item) => item.tone === tone).map((item) => item.text);

export const generatedSentences = (analysis: Analysis, range: DateRange): ReportSentences => {
  const highlights = buildHighlights(highlightInputOf(analysis, PostRanking.Reach));
  return {
    summary: summarySentence(analysis.overview, periodLabel(range)) ?? "",
    improved: textsOf(highlights, HighlightTone.Good),
    dropped: textsOf(highlights, HighlightTone.Bad),
  };
};

export const buildReportSnapshot = ({
  analysis,
  range,
  compare,
  sentences,
  account,
}: {
  analysis: Analysis;
  range: DateRange;
  compare: MetricCompare;
  sentences: ReportSentences | null;
  account: ReportSnapshot["account"];
}): ReportSnapshot => {
  const label = periodLabel(range);
  const highlights = buildHighlights(highlightInputOf(analysis, PostRanking.Reach));
  return {
    version: 2,
    generatedAt: nowIso(),
    account,
    periodLabel: label,
    compare,
    summary: summarySentence(analysis.overview, label),
    highlights: highlights.map(({ id, text, tone }) => ({ id, text, tone })),
    analysis,
    sentences: sentences ?? generatedSentences(analysis, range),
    health: reportHealth(analysis.overview, todayInZone(analysis.overview.timezone)),
  };
};
