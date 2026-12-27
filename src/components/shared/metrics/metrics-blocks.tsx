import { BarChart3 } from "lucide-react";
import type { ReactNode } from "react";
import { EmptyState } from "@/components/shared/admin/empty-state";
import { SectionCard } from "@/components/shared/admin/section-card";
import { seriesColors } from "@/components/shared/metrics/chart-colors";
import {
  type ChartMark,
  ColumnBars,
  GrowthChart,
  RankBars,
  StackedBars,
} from "@/components/shared/metrics/charts";
import { AudienceShares } from "@/components/shared/metrics/audience-shares";
import { HeadlineTiles } from "@/components/shared/metrics/headline-tiles";
import { TopPosts } from "@/components/shared/metrics/top-posts";
import { MetricGranularity, MetricKey, MetricMarkKind } from "@/lib/shared/enums";
import { formatDateOnly, formatNumber } from "@/lib/shared/format";
import {
  MIN_POSTS_IN_PERIOD,
  MIN_POSTS_PER_GROUP,
  POST_MIN_AGE_DAYS,
  comparableGroups,
  followerGain,
  isYearComparison,
  medianOf,
  previousPeriodTitle,
} from "@/lib/shared/metrics/comparison";
import { alignSeries, bucketStarts } from "@/lib/shared/metrics/compute";
import type { Mark } from "@/lib/shared/metrics/dto";
import { formatKeyLabel, weekdayPlural } from "@/lib/shared/metrics/insights";
import { PostRanking, postRankingLabels } from "@/lib/shared/metrics/ranking";
import {
  type Analysis,
  MetricBlockKind,
  MetricsViewer,
  type ReportBlock,
  metricBlockLabels,
} from "@/lib/shared/metrics/report";

const markKindLabels: Record<MetricMarkKind, string> = {
  [MetricMarkKind.Campaign]: "Campanha",
  [MetricMarkKind.ViralPost]: "Post que viralizou",
  [MetricMarkKind.Partnership]: "Parceria",
  [MetricMarkKind.Event]: "Evento",
  [MetricMarkKind.Other]: "Marca",
};

type BlockContext = {
  analysis: Analysis;
  zone: string;
  rankBy: PostRanking;
  viewer: MetricsViewer;
};

const NoData = () => <EmptyState compact icon={BarChart3} title="Sem dados neste período" />;

const seriesOf = (analysis: Analysis, key: MetricKey) => analysis.overview.series[key] ?? [];

const axisOf = ({ overview }: Analysis) =>
  bucketStarts(overview.from, overview.to, overview.granularity);

const alignedOf = (analysis: Analysis, key: MetricKey) =>
  alignSeries(seriesOf(analysis, key), axisOf(analysis));

const previousOf = (analysis: Analysis, key: MetricKey) => {
  const { previous_from: from, previous_to: to, granularity } = analysis.overview;
  const points = analysis.overview.previous_series?.[key];
  if (points === undefined || from === null || to === null) return null;
  return alignSeries(points, bucketStarts(from, to, granularity));
};

const previousLabelOf = ({ overview }: Analysis): string =>
  previousPeriodTitle(isYearComparison(overview));

const chartMarks = (analysis: Analysis): ChartMark[] => {
  const starts = axisOf(analysis);
  const first = starts[0];
  if (first === undefined) return [];
  return analysis.marks.flatMap((mark) => {
    const bucket = [...starts].reverse().find((start) => start <= mark.starts_on) ?? first;
    return [{ start: bucket, label: mark.label }];
  });
};

function SummaryBlock({ analysis, viewer }: BlockContext) {
  return (
    <HeadlineTiles overview={analysis.overview} showCoverage={viewer === MetricsViewer.Team} />
  );
}

function FollowersBlock({ analysis }: BlockContext) {
  const points = seriesOf(analysis, MetricKey.FollowersTotal);
  const gain = followerGain(analysis.overview.totals[MetricKey.FollowersTotal]);
  if (points.length === 0) return <NoData />;
  const first = points[0]?.value ?? 0;
  const last = points.at(-1)?.value ?? 0;
  return (
    <GrowthChart
      current={alignedOf(analysis, MetricKey.FollowersTotal)}
      previous={previousOf(analysis, MetricKey.FollowersTotal)}
      marks={chartMarks(analysis)}
      previousLabel={previousLabelOf(analysis)}
      label="Seguidores"
      description={`Seguidores foram de ${formatNumber(first)} para ${formatNumber(last)} no período${
        gain === undefined ? "" : ` (${gain >= 0 ? "+" : "−"}${formatNumber(Math.abs(gain))})`
      }.`}
    />
  );
}

function ReachBlock({ analysis, viewer }: BlockContext) {
  const { granularity, reach_basis: basis } = analysis.overview;
  const summedBefore = basis === undefined && granularity !== MetricGranularity.Day;
  const views = seriesOf(analysis, MetricKey.Views);
  const onlyViews = viewer === MetricsViewer.Client && views.length > 0;
  const reach = summedBefore || onlyViews ? [] : seriesOf(analysis, MetricKey.Reach);
  if (reach.length === 0 && views.length === 0) return <NoData />;
  const total = analysis.overview.totals[MetricKey.Reach];
  return (
    <div className="space-y-4">
      {reach.length > 0 ? (
        <GrowthChart
          current={alignedOf(analysis, MetricKey.Reach)}
          previous={previousOf(analysis, MetricKey.Reach)}
          marks={chartMarks(analysis)}
          previousLabel={previousLabelOf(analysis)}
          label="Alcance médio por dia"
          color={seriesColors[0]}
          description={`Alcance médio por dia de ${formatNumber(total?.avg ?? 0)} no período.`}
        />
      ) : null}
      {views.length > 0 ? (
        <GrowthChart
          current={alignedOf(analysis, MetricKey.Views)}
          previous={previousOf(analysis, MetricKey.Views)}
          marks={[]}
          previousLabel={previousLabelOf(analysis)}
          label="Visualizações"
          color={seriesColors[1]}
          description="Visualizações somadas por período."
        />
      ) : null}
    </div>
  );
}

const STACK = [
  { key: MetricKey.Likes, label: "Curtidas", color: seriesColors[0] },
  { key: MetricKey.Comments, label: "Comentários", color: seriesColors[1] },
  { key: MetricKey.Saves, label: "Salvamentos", color: seriesColors[2] },
  { key: MetricKey.Shares, label: "Compartilhamentos", color: seriesColors[3] },
];

function InteractionsBlock({ analysis }: BlockContext) {
  if (STACK.every((item) => seriesOf(analysis, item.key).length === 0)) return <NoData />;
  const data = axisOf(analysis).map((start) => ({
    start,
    ...Object.fromEntries(
      STACK.flatMap((item) => {
        const point = seriesOf(analysis, item.key).find((entry) => entry.start === start);
        return point ? [[item.key, point.value]] : [];
      }),
    ),
  }));
  return (
    <StackedBars
      data={data}
      series={STACK}
      description="Curtidas, comentários, salvamentos e compartilhamentos por período."
    />
  );
}

function TopPostsBlock({ analysis, zone, rankBy, viewer }: BlockContext) {
  if (analysis.topPosts.length === 0) return <NoData />;
  return <TopPosts posts={analysis.topPosts} zone={zone} rankBy={rankBy} viewer={viewer} />;
}

const rankItems = (rows: Analysis["formats"], label: (key: string) => string) =>
  comparableGroups(rows).map((row) => ({
    key: row.key,
    label: `${label(row.key)} (${row.posts})`,
    value: medianOf(row),
  }));

function FewPosts() {
  return (
    <EmptyState
      compact
      icon={BarChart3}
      title="Poucos posts para comparar"
      description={`São necessários ao menos ${MIN_POSTS_IN_PERIOD} posts com ${POST_MIN_AGE_DAYS} dias ou mais no período, e ${MIN_POSTS_PER_GROUP} por grupo.`}
    />
  );
}

function FormatsBlock({ analysis, rankBy }: BlockContext) {
  const items = rankItems(analysis.formats, formatKeyLabel);
  if (items.length === 0) return <FewPosts />;
  const label = postRankingLabels[rankBy].toLowerCase();
  return (
    <RankBars
      items={items}
      valueLabel={`Mediana de ${label} por post`}
      format={(value) => formatNumber(value)}
      description={`Mediana de ${label} por post, por formato. O número entre parênteses é a quantidade de posts.`}
    />
  );
}

function ScheduleBlock({ analysis, rankBy }: BlockContext) {
  const days = rankItems(analysis.weekdays, (key) => weekdayPlural[Number(key)] ?? key);
  const hours = comparableGroups(analysis.hours)
    .map((row) => ({ key: row.key, label: `${row.key}h`, value: medianOf(row) }))
    .sort((left, right) => Number(left.key) - Number(right.key));
  if (days.length === 0 && hours.length === 0) return <FewPosts />;
  const label = postRankingLabels[rankBy].toLowerCase();
  return (
    <div className="space-y-4">
      {days.length > 0 ? (
        <RankBars
          items={days}
          valueLabel={`Mediana de ${label}`}
          description={`Mediana de ${label} por post, por dia da semana.`}
        />
      ) : null}
      {hours.length > 0 ? (
        <ColumnBars
          items={hours}
          valueLabel={`Mediana de ${label}`}
          description={`Mediana de ${label} por post, por horário.`}
        />
      ) : null}
    </div>
  );
}

function AudienceBlock({ analysis }: BlockContext) {
  return <AudienceShares rows={analysis.audience} />;
}

function PlanBlock({ analysis, viewer }: BlockContext) {
  const plan = analysis.plan;
  const rows: [string, number][] = [
    ["Planejados no período", plan.planned],
    ["Publicados", plan.published],
  ];
  const internal: [string, number][] = [
    ["Com publicação automática", plan.automatic],
    ["Publicados automaticamente", plan.published_automatically],
    ["Que falharam", plan.failed],
  ];
  return (
    <dl className="grid gap-2 sm:grid-cols-2">
      {(viewer === MetricsViewer.Team ? [...rows, ...internal] : rows).map(([label, value]) => (
        <div
          key={label}
          className="flex items-center justify-between rounded-lg bg-muted px-3 py-2 text-sm"
        >
          <dt className="text-muted-foreground">{label}</dt>
          <dd className="font-semibold text-foreground">{formatNumber(value)}</dd>
        </div>
      ))}
    </dl>
  );
}

function MarksBlock({ analysis }: BlockContext) {
  if (analysis.marks.length === 0) {
    return <EmptyState compact title="Nenhuma marca neste período" />;
  }
  return (
    <ul className="space-y-2">
      {analysis.marks.map((mark: Mark, index) => (
        <li key={`${mark.id}-${index}`} className="rounded-lg border border-border p-3 text-sm">
          <p className="font-medium text-foreground">{mark.label}</p>
          <p className="text-xs text-muted-foreground">
            {markKindLabels[mark.kind]} · {formatDateOnly(mark.starts_on)}
            {mark.ends_on ? ` a ${formatDateOnly(mark.ends_on)}` : ""}
          </p>
        </li>
      ))}
    </ul>
  );
}

const renderers: Record<MetricBlockKind, (context: BlockContext) => ReactNode> = {
  [MetricBlockKind.Summary]: SummaryBlock,
  [MetricBlockKind.Followers]: FollowersBlock,
  [MetricBlockKind.Reach]: ReachBlock,
  [MetricBlockKind.Interactions]: InteractionsBlock,
  [MetricBlockKind.TopPosts]: TopPostsBlock,
  [MetricBlockKind.Formats]: FormatsBlock,
  [MetricBlockKind.Schedule]: ScheduleBlock,
  [MetricBlockKind.Audience]: AudienceBlock,
  [MetricBlockKind.Plan]: PlanBlock,
  [MetricBlockKind.Marks]: MarksBlock,
};

const clientTitles: Partial<Record<MetricBlockKind, string>> = {
  [MetricBlockKind.Followers]: "Seguidores ao longo do período",
  [MetricBlockKind.Reach]: "Alcance ao longo do período",
};

const VIEWS_TITLE = "Visualizações ao longo do período";

const titleOf = (block: ReportBlock, viewer: MetricsViewer, analysis: Analysis): string => {
  if (block.title) return block.title;
  const showsViews =
    viewer === MetricsViewer.Client &&
    block.kind === MetricBlockKind.Reach &&
    seriesOf(analysis, MetricKey.Views).length > 0;
  if (showsViews) return VIEWS_TITLE;
  const client = viewer === MetricsViewer.Client ? clientTitles[block.kind] : undefined;
  return client ?? metricBlockLabels[block.kind];
};

export function MetricsBlocks({
  analysis,
  blocks,
  rankBy = PostRanking.Reach,
  viewer,
}: {
  analysis: Analysis;
  blocks: ReportBlock[];
  rankBy?: PostRanking;
  viewer: MetricsViewer;
}) {
  const context: BlockContext = {
    analysis,
    zone: analysis.overview.timezone,
    rankBy,
    viewer,
  };
  return (
    <div className="space-y-4">
      {blocks.map((block, index) => {
        const Render = renderers[block.kind];
        return (
          <SectionCard key={`${block.kind}-${index}`} title={titleOf(block, viewer, analysis)}>
            <Render {...context} />
            {block.comment ? (
              <p className="rounded-lg bg-accent px-3 py-2 text-sm text-accent-foreground">
                {block.comment}
              </p>
            ) : null}
          </SectionCard>
        );
      })}
    </div>
  );
}
