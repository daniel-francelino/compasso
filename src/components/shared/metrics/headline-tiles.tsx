import { StatTile } from "@/components/shared/metrics/stat-tile";
import { MetricKey } from "@/lib/shared/enums";
import { formatNumber } from "@/lib/shared/format";
import {
  Comparability,
  comparabilityOf,
  compareFollowers,
  compareTotals,
  followerGain,
  isYearComparison,
  previousPeriodName,
} from "@/lib/shared/metrics/comparison";
import type { Overview } from "@/lib/shared/metrics/compute";
import { daysBetweenDates } from "@/lib/shared/dates";

const coverageOf = (overview: Overview, metric: MetricKey): string => {
  const days = overview.totals[metric]?.days ?? 0;
  const length = daysBetweenDates(overview.from, overview.to) + 1;
  const current = `${formatNumber(days)} de ${formatNumber(length)} dias com dados`;
  if (comparabilityOf(overview, metric) !== Comparability.PreviousMissing) return current;
  const previous = overview.previous_totals?.[metric]?.days ?? 0;
  return `${current}; ${previousPeriodName(isYearComparison(overview))}: ${formatNumber(previous)}`;
};

export function HeadlineTiles({
  overview,
  showCoverage,
}: {
  overview: Overview;
  showCoverage: boolean;
}) {
  const { totals } = overview;
  const followers = totals[MetricKey.FollowersTotal];
  const views = totals[MetricKey.Views];
  const reach = totals[MetricKey.Reach];
  const interactions = totals[MetricKey.Interactions];
  const gain = followerGain(followers);
  const coverage = (metric: MetricKey) => (showCoverage ? coverageOf(overview, metric) : undefined);

  const viewsTile = (
    <StatTile
      key={MetricKey.Views}
      label="Visualizações"
      value={views ? formatNumber(views.sum) : null}
      explanation="Quantas vezes seu conteúdo foi visto"
      coverage={coverage(MetricKey.Views)}
      delta={compareTotals(overview, MetricKey.Views, "sum")}
    />
  );
  const reachTile = (
    <StatTile
      key={MetricKey.Reach}
      label="Alcance médio por dia"
      value={reach ? formatNumber(reach.avg) : null}
      explanation="Em média, quantas pessoas diferentes viram seu conteúdo em cada dia"
      coverage={coverage(MetricKey.Reach)}
      delta={compareTotals(overview, MetricKey.Reach, "avg")}
    />
  );

  return (
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
      {views ? [viewsTile, reachTile] : [reachTile, viewsTile]}
      <StatTile
        label="Seguidores"
        value={followers ? formatNumber(followers.last) : null}
        explanation="Pessoas que acompanham o perfil"
        caption={
          gain === undefined
            ? undefined
            : `${gain >= 0 ? "+" : "−"}${formatNumber(Math.abs(gain))} no período`
        }
        coverage={coverage(MetricKey.FollowersTotal)}
        delta={showCoverage ? compareFollowers(overview) : undefined}
        subject="Ganho de seguidores: "
      />
      <StatTile
        label="Interações"
        value={interactions ? formatNumber(interactions.sum) : null}
        explanation="Curtidas, comentários, salvamentos e compartilhamentos"
        coverage={coverage(MetricKey.Interactions)}
        delta={compareTotals(overview, MetricKey.Interactions, "sum")}
      />
    </div>
  );
}
