import { HighlightList } from "@/components/shared/metrics/highlight-list";
import { MetricsBlocks } from "@/components/shared/metrics/metrics-blocks";
import { SectionCard } from "@/components/shared/admin/section-card";
import { MetricCompare } from "@/lib/shared/enums";
import { coverageText, missingNotes, PARTIAL_NOTICE } from "@/lib/shared/metrics/health";
import { HighlightTone } from "@/lib/shared/metrics/highlights";
import {
  MetricBlockKind,
  MetricsViewer,
  type ReportBlock,
  type ReportSnapshot,
} from "@/lib/shared/metrics/report";
import { formatDateOnly } from "@/lib/shared/format";

const compareTexts: Record<MetricCompare, string | null> = {
  [MetricCompare.Previous]: "Comparado com o período anterior.",
  [MetricCompare.Year]: "Comparado com o mesmo período do ano passado.",
  [MetricCompare.None]: null,
};

const headOrder: MetricBlockKind[] = [MetricBlockKind.Summary, MetricBlockKind.TopPosts];

const highlightsOf = ({ sentences, highlights }: ReportSnapshot) => {
  if (sentences === undefined) return highlights;
  const toItems = (texts: string[], tone: HighlightTone) =>
    texts.map((text, index) => ({ id: `${tone}-${index}`, text, tone }));
  return [
    ...toItems(sentences.improved, HighlightTone.Good),
    ...toItems(sentences.dropped, HighlightTone.Bad),
  ];
};

export function ReportView({
  title,
  message,
  nextSteps,
  blocks,
  snapshot,
}: {
  title: string;
  message: string | null;
  nextSteps: string[];
  blocks: ReportBlock[];
  snapshot: ReportSnapshot;
}) {
  const { health } = snapshot;
  const summary = snapshot.sentences ? snapshot.sentences.summary : snapshot.summary;
  const items = highlightsOf(snapshot);
  const blocksOf = (kind: MetricBlockKind) => blocks.filter((block) => block.kind === kind);
  const [tiles, posts] = headOrder.map(blocksOf);
  const rest = blocks.filter((block) => !headOrder.includes(block.kind));
  const missing = health ? missingNotes(health) : [];
  const render = (chosen: ReportBlock[] | undefined) =>
    chosen && chosen.length > 0 ? (
      <MetricsBlocks analysis={snapshot.analysis} blocks={chosen} viewer={MetricsViewer.Client} />
    ) : null;

  return (
    <article className="space-y-4 break-words">
      <SectionCard>
        <h2 className="text-xl font-semibold text-foreground">{title}</h2>
        <p className="text-sm text-muted-foreground">
          {snapshot.periodLabel}
          {snapshot.account.username ? ` · @${snapshot.account.username}` : ""}
        </p>
        {health ? (
          <p className="text-sm text-muted-foreground">
            {coverageText(health)}
            {health.firstDay ? ` Dados a partir de ${formatDateOnly(health.firstDay)}.` : ""}
            {health.partial ? ` ${PARTIAL_NOTICE}` : ""}
          </p>
        ) : null}
        {compareTexts[snapshot.compare] ? (
          <p className="text-sm text-muted-foreground">{compareTexts[snapshot.compare]}</p>
        ) : null}
        {message ? (
          <p className="mt-3 whitespace-pre-line text-sm text-foreground">{message}</p>
        ) : null}
        {summary ? <p className="mt-3 text-base font-medium text-foreground">{summary}</p> : null}
      </SectionCard>
      {render(tiles)}
      {items.length > 0 || snapshot.compare !== MetricCompare.None ? (
        <SectionCard>
          <HighlightList items={items} />
        </SectionCard>
      ) : null}
      {render(posts)}
      {nextSteps.length > 0 ? (
        <SectionCard title="Próximos passos">
          <ol className="list-decimal space-y-1 pl-5 text-sm text-foreground">
            {nextSteps.map((step, index) => (
              <li key={`${index}-${step}`}>{step}</li>
            ))}
          </ol>
        </SectionCard>
      ) : null}
      {render(rest)}
      {missing.length > 0 ? (
        <SectionCard title="O que ainda não dá para ver">
          <ul className="list-disc space-y-1 pl-5 text-sm text-foreground">
            {missing.map((note) => (
              <li key={note}>{note}</li>
            ))}
          </ul>
        </SectionCard>
      ) : null}
      <p className="text-xs text-muted-foreground">
        Os números vêm do Instagram e podem diferir de outros relatórios por data de corte e fuso
        horário. Fuso usado: {snapshot.analysis.overview.timezone}.
      </p>
    </article>
  );
}
