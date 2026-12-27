import { MetricKey } from "@/lib/shared/enums";
import { formatNumber } from "@/lib/shared/format";
import {
  Comparability,
  type Delta,
  STRONG_DROP,
  Trend,
  comparabilityOf,
  comparePosts,
  compareTotals,
  followerGain,
  isRelevantFollowerChange,
  isYearComparison,
  previousPeriodName,
} from "@/lib/shared/metrics/comparison";
import type { Overview } from "@/lib/shared/metrics/compute";

export type HighlightPost = {
  externalMediaId: string;
  postedLabel: string;
  value: number;
};

export type HighlightFormat = {
  label: string;
  median: number;
  otherLabel: string;
  otherMedian: number;
};

export type HighlightInput = {
  overview: Overview;
  bestPost: HighlightPost | null;
  bestFormat: HighlightFormat | null;
  bestWeekday: string | null;
  bestHour: string | null;
};

export const Importance = { High: 1, Medium: 2, Low: 3 } as const;

export const HighlightTone = { Good: "good", Bad: "bad", Neutral: "neutral" } as const;
export type HighlightTone = (typeof HighlightTone)[keyof typeof HighlightTone];

export const highlightGroupLabels: Record<HighlightTone, string> = {
  [HighlightTone.Good]: "O que melhorou",
  [HighlightTone.Bad]: "O que caiu",
  [HighlightTone.Neutral]: "Outros destaques",
};

export type Highlight = {
  id: string;
  text: string;
  tone: HighlightTone;
  importance: number;
};

export const MAX_PER_GROUP = 3;

const neutral = (id: string, text: string, importance: number = Importance.Low): Highlight => ({
  id,
  text,
  tone: HighlightTone.Neutral,
  importance,
});

const percentText = (value: number): string =>
  `${formatNumber(Math.round(Math.abs(value) * 100))}%`;

const changed = (delta: Delta): boolean => delta.trend === Trend.Up || delta.trend === Trend.Down;

type Subject = {
  id: string;
  metric: MetricKey;
  field: "sum" | "avg";
  name: string;
  up: string;
  down: string;
  moved: string;
};

const subjects: Subject[] = [
  {
    id: "reach",
    metric: MetricKey.Reach,
    field: "avg",
    name: "O alcance médio por dia",
    up: "subiu",
    down: "caiu",
    moved: "passou",
  },
  {
    id: "views",
    metric: MetricKey.Views,
    field: "sum",
    name: "As visualizações",
    up: "subiram",
    down: "caíram",
    moved: "passaram",
  },
  {
    id: "interactions",
    metric: MetricKey.Interactions,
    field: "sum",
    name: "As interações",
    up: "subiram",
    down: "caíram",
    moved: "passaram",
  },
];

const periodNameOf = (overview: Overview): string => previousPeriodName(isYearComparison(overview));

const changeText = (overview: Overview, subject: Subject, delta: Delta): string => {
  const reference = `em relação ao ${periodNameOf(overview)}`;
  const perDay = delta.perDay ? " por dia" : "";
  if (delta.percent !== null) {
    const verb = delta.trend === Trend.Up ? subject.up : subject.down;
    return `${subject.name}${perDay} ${verb} ${percentText(delta.percent)} ${reference}.`;
  }
  const total = overview.totals[subject.metric];
  const value = delta.perDay
    ? Math.round(((total?.sum ?? 0) / (total?.days ?? 1)) * 10) / 10
    : (total?.[subject.field] ?? 0);
  const previous = Math.round((value - delta.absolute) * 10) / 10;
  return `${subject.name} ${subject.moved} de ${formatNumber(previous)} para ${formatNumber(value)}${perDay} ${reference}.`;
};

const growthHighlight = (overview: Overview, subject: Subject): Highlight | null => {
  const delta = compareTotals(overview, subject.metric, subject.field);
  if (!changed(delta)) return null;
  const up = delta.trend === Trend.Up;
  const strong = !up && delta.percent !== null && Math.abs(delta.percent) >= STRONG_DROP;
  return {
    id: subject.id,
    text: changeText(overview, subject, delta),
    tone: up ? HighlightTone.Good : HighlightTone.Bad,
    importance: strong ? Importance.High : Importance.Medium,
  };
};

const relevantGain = (overview: Overview): number | undefined => {
  const total = overview.totals[MetricKey.FollowersTotal];
  const gain = followerGain(total);
  if (gain === undefined || !isRelevantFollowerChange(gain, total?.last ?? 0)) return undefined;
  return gain;
};

const signed = (value: number): string =>
  `${value < 0 ? "−" : "+"}${formatNumber(Math.abs(value))}`;

const followersHighlight = (overview: Overview): Highlight | null => {
  const gain = relevantGain(overview);
  if (gain === undefined) return null;
  const previous = followerGain(overview.previous_totals?.[MetricKey.FollowersTotal]);
  const comparable = comparabilityOf(overview, MetricKey.FollowersTotal) === Comparability.Ok;
  const compare =
    comparable && previous !== undefined
      ? ` No ${periodNameOf(overview)}, o saldo foi de ${signed(previous)}.`
      : "";
  return {
    id: "followers",
    text: `O perfil ${gain > 0 ? "ganhou" : "perdeu"} ${formatNumber(Math.abs(gain))} seguidores.${compare}`,
    tone: gain > 0 ? HighlightTone.Good : HighlightTone.Bad,
    importance: Importance.High,
  };
};

const coverageHighlight = (overview: Overview): Highlight | null => {
  const status = comparabilityOf(overview, MetricKey.Reach);
  if (status === Comparability.Ok || status === Comparability.None) return null;
  const period =
    status === Comparability.PreviousMissing ? `do ${periodNameOf(overview)}` : "deste período";
  return neutral(
    "coverage",
    `Ainda não dá para comparar: faltam dados ${period}.`,
    Importance.High,
  );
};

const rhythmHighlight = (overview: Overview): Highlight | null => {
  const previous = overview.previous_posts_published;
  if (previous === null || previous === 0 || !changed(comparePosts(overview))) return null;
  return neutral(
    "rhythm",
    `Foram ${formatNumber(overview.posts_published)} posts, contra ${formatNumber(previous)} no ${periodNameOf(overview)}.`,
  );
};

const postHighlight = (post: HighlightPost | null): Highlight | null =>
  post === null
    ? null
    : neutral(
        "best-post",
        `O post de ${post.postedLabel} foi o de maior resultado: ${formatNumber(post.value)}.`,
        Importance.Medium,
      );

const formatHighlight = (format: HighlightFormat | null): Highlight | null =>
  format === null
    ? null
    : neutral(
        "best-format",
        `${format.label} tiveram o melhor resultado típico: mediana de ${formatNumber(format.median)}, contra ${formatNumber(format.otherMedian)} de ${format.otherLabel}.`,
        Importance.Medium,
      );

export const buildHighlights = (input: HighlightInput): Highlight[] => {
  const { overview, bestWeekday, bestHour } = input;
  if (Object.keys(overview.totals).length === 0) {
    return [
      neutral(
        "little-data",
        "Ainda há poucos dias de dados. Os destaques aparecem conforme o histórico cresce.",
      ),
    ];
  }

  const found = [
    coverageHighlight(overview),
    followersHighlight(overview),
    ...subjects.map((subject) => growthHighlight(overview, subject)),
    postHighlight(input.bestPost),
    formatHighlight(input.bestFormat),
    bestWeekday === null
      ? null
      : neutral(
          "best-weekday",
          `Entre os dias da semana, ${bestWeekday} tiveram o melhor resultado típico.`,
        ),
    bestHour === null
      ? null
      : neutral("best-hour", `Entre os horários, ${bestHour} teve o melhor resultado típico.`),
    rhythmHighlight(overview),
  ].filter((item): item is Highlight => item !== null);

  return Object.values(HighlightTone).flatMap((tone) =>
    found
      .filter((item) => item.tone === tone)
      .sort((left, right) => left.importance - right.importance)
      .slice(0, MAX_PER_GROUP),
  );
};

export const summarySentence = (overview: Overview, periodLabel: string): string | null => {
  const gain = relevantGain(overview);
  const reach = compareTotals(overview, MetricKey.Reach, "avg");
  const parts: string[] = [];
  if (gain !== undefined) {
    const verb = gain > 0 ? "ganhou" : "perdeu";
    parts.push(`o perfil ${verb} ${formatNumber(Math.abs(gain))} seguidores`);
  }
  if (changed(reach) && reach.percent !== null) {
    const verb = reach.trend === Trend.Up ? "subiu" : "caiu";
    parts.push(`o alcance médio por dia ${verb} ${percentText(reach.percent)}`);
  }
  if (parts.length === 0) return null;
  return `${periodLabel}, ${parts.join(" e ")}.`;
};
