import { Link } from "@tanstack/react-router";
import { HighlightList } from "@/components/shared/metrics/highlight-list";
import { MetricsBlocks } from "@/components/shared/metrics/metrics-blocks";
import { PeriodTable } from "@/components/shared/metrics/period-table";
import { SectionCard } from "@/components/shared/admin/section-card";
import { Button } from "@/components/shared/ui/button";
import { formatInZone } from "@/lib/shared/format";
import { healthLine, missingDaysText, reportHealth } from "@/lib/shared/metrics/health";
import { buildHighlights, summarySentence } from "@/lib/shared/metrics/highlights";
import type { PostRanking } from "@/lib/shared/metrics/ranking";
import { type Analysis, MetricBlockKind, MetricsViewer } from "@/lib/shared/metrics/report";
import { highlightInputOf } from "@/lib/shared/metrics/snapshot";
import { buildSuggestions } from "@/lib/shared/metrics/suggestions";

const tiles = [{ kind: MetricBlockKind.Summary }];
const details = Object.values(MetricBlockKind)
  .filter((kind) => kind !== MetricBlockKind.Summary)
  .map((kind) => ({ kind }));

export function AnalysisView({
  brandId,
  analysis,
  heading,
  periodLabel,
  rankBy,
  today,
  lastCollectedAt,
  incomplete,
}: {
  brandId: string;
  analysis: Analysis;
  heading: string;
  periodLabel: string;
  rankBy: PostRanking;
  today: string;
  lastCollectedAt: string | null;
  incomplete: boolean;
}) {
  const { overview } = analysis;
  const input = highlightInputOf(analysis, rankBy);
  const summary = summarySentence(overview, periodLabel);
  const suggestions = buildSuggestions(input);
  const gaps = missingDaysText(overview);
  const collected = lastCollectedAt
    ? ` Última coleta em ${formatInZone(lastCollectedAt, overview.timezone)}.`
    : "";

  if (!overview.first_day) {
    return (
      <SectionCard>
        <h2 className="text-lg font-semibold break-words text-foreground">{heading}</h2>
        <p className="text-sm text-muted-foreground">
          Estamos coletando os primeiros dados. Volte em um dia.
        </p>
        {incomplete ? (
          <p className="text-sm text-muted-foreground">
            A última coleta ficou incompleta. Veja o motivo no painel do canal.
          </p>
        ) : null}
        <Button asChild variant="outline" size="sm">
          <Link to="/admin/marketing/brands/$brandId/channels" params={{ brandId }}>
            Ver o canal
          </Link>
        </Button>
      </SectionCard>
    );
  }

  return (
    <>
      <SectionCard>
        <h2 className="text-lg font-semibold break-words text-foreground">{heading}</h2>
        <p className="text-sm text-muted-foreground">
          {healthLine(reportHealth(overview, today))}
          {collected} Fuso: {overview.timezone}.
        </p>
        {gaps ? <p className="text-xs text-muted-foreground">{gaps}</p> : null}
        {incomplete ? (
          <p className="text-sm text-muted-foreground">
            A última coleta ficou incompleta. Veja o motivo no painel do canal.
          </p>
        ) : null}
        {summary ? <p className="mt-2 text-base font-medium text-foreground">{summary}</p> : null}
      </SectionCard>
      <MetricsBlocks analysis={analysis} blocks={tiles} viewer={MetricsViewer.Team} />
      <SectionCard>
        <HighlightList items={buildHighlights(input)} />
        <div className="space-y-1.5">
          <h3 className="text-sm font-semibold text-foreground">O que fazer a seguir</h3>
          {suggestions.length > 0 ? (
            <ul className="list-disc space-y-1 pl-5 text-sm text-foreground">
              {suggestions.map((suggestion) => (
                <li key={suggestion}>{suggestion}</li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-muted-foreground">
              Ainda não há dados suficientes para sugerir um teste.
            </p>
          )}
        </div>
      </SectionCard>
      <SectionCard title="Comparação do período">
        <PeriodTable overview={overview} />
      </SectionCard>
      <MetricsBlocks
        analysis={analysis}
        blocks={details}
        rankBy={rankBy}
        viewer={MetricsViewer.Team}
      />
    </>
  );
}
