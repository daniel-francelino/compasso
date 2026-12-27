import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/shared/ui/table";
import { MetricKey } from "@/lib/shared/enums";
import { formatNumber } from "@/lib/shared/format";
import {
  Trend,
  compareFollowers,
  comparePosts,
  compareTotals,
  followerGain,
  isYearComparison,
  previousPeriodTitle,
} from "@/lib/shared/metrics/comparison";
import type { Overview } from "@/lib/shared/metrics/compute";
import { deltaLabel } from "@/lib/shared/metrics/delta-text";

const NO_DATA = "Sem dados";

const shown = (value: number | undefined): string =>
  value === undefined ? NO_DATA : formatNumber(value);

const signed = (value: number | undefined): string => {
  if (value === undefined) return NO_DATA;
  return `${value < 0 ? "−" : "+"}${formatNumber(Math.abs(value))}`;
};

const rowsOf = (overview: Overview) => {
  const { totals, previous_totals: previous } = overview;
  const total = (label: string, metric: MetricKey, field: "sum" | "avg") => ({
    label,
    current: shown(totals[metric]?.[field]),
    previous: shown(previous?.[metric]?.[field]),
    delta: compareTotals(overview, metric, field),
    days: totals[metric]?.days ?? 0,
  });
  const followers = totals[MetricKey.FollowersTotal];
  return [
    total("Visualizações", MetricKey.Views, "sum"),
    total("Alcance médio por dia", MetricKey.Reach, "avg"),
    total("Interações", MetricKey.Interactions, "sum"),
    total("Visitas ao perfil", MetricKey.ProfileViews, "sum"),
    {
      label: "Saldo de seguidores",
      current: signed(followerGain(followers)),
      previous: signed(followerGain(previous?.[MetricKey.FollowersTotal])),
      delta: compareFollowers(overview),
      days: followers?.days ?? 0,
    },
    {
      label: "Posts publicados",
      current: formatNumber(overview.posts_published),
      previous: shown(overview.previous_posts_published ?? undefined),
      delta: comparePosts(overview),
      days: null,
    },
  ];
};

export function PeriodTable({ overview }: { overview: Overview }) {
  return (
    <Table aria-label="Comparação do período">
      <TableHeader>
        <TableRow>
          <TableHead>Indicador</TableHead>
          <TableHead>Atual</TableHead>
          <TableHead>
            {isYearComparison(overview) ? previousPeriodTitle(true) : "Anterior"}
          </TableHead>
          <TableHead>Mudança</TableHead>
          <TableHead>Dias com dados</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {rowsOf(overview).map((row) => (
          <TableRow key={row.label}>
            <TableCell className="font-medium text-foreground">{row.label}</TableCell>
            <TableCell>{row.current}</TableCell>
            <TableCell>{row.previous}</TableCell>
            <TableCell>
              {row.current === NO_DATA && row.delta.trend === Trend.None
                ? NO_DATA
                : deltaLabel(row.delta)}
            </TableCell>
            <TableCell>{row.days === null ? "—" : formatNumber(row.days)}</TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}
