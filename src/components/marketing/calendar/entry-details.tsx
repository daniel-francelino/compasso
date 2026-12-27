import { Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import {
  Archive,
  CalendarClock,
  Eye,
  EyeOff,
  ExternalLink,
  MapPin,
  Pencil,
  RefreshCw,
  TriangleAlert,
} from "lucide-react";
import { WhyDisabled } from "@/components/shared/admin/why-disabled";
import { InfoTip } from "@/components/shared/admin/info-tip";
import { entrySubtitle } from "@/components/shared/calendar/entry-items";
import { PlatformIcon } from "@/components/shared/preview/platform-icon";
import { PublicationBadge } from "@/components/shared/content/publication-badge";
import { entryPublication } from "@/lib/shared/calendar/publication";
import { EditorialStatusBadge } from "@/components/shared/content/status-badges";
import { Button } from "@/components/shared/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/shared/ui/dialog";
import type { CalendarEntry } from "@/lib/shared/calendar/types";
import { getContentItem } from "@/lib/marketing/content/content.functions";
import { type CalendarAlert, CalendarEntryKind } from "@/lib/shared/enums";
import { formatDateOnly, formatInZone } from "@/lib/shared/format";
import { QueryKey } from "@/lib/shared/query-keys";
import { unwrapResult } from "@/lib/shared/result-client";
import {
  calendarAlertLabels,
  calendarEntryKindLabels,
  calendarEventTypeLabels,
  calendarNoteRepeatLabels,
  contentFormatLabels,
  platformLabels,
} from "@/lib/shared/labels";

const whenLabels: Partial<Record<CalendarEntryKind, string>> = {
  [CalendarEntryKind.Publication]: "Quando publicar",
  [CalendarEntryKind.Published]: "Publicado em",
};

export function EntryDetails({
  entry,
  zone,
  alerts,
  changeBlockedReason,
  onChangeDate,
  onEditNote,
  onArchiveNote,
  canConvert,
  onClose,
}: {
  entry: CalendarEntry;
  zone: string;
  alerts: CalendarAlert[];
  changeBlockedReason: string | null;
  onChangeDate: (() => void) | null;
  onEditNote: (() => void) | null;
  onArchiveNote: (() => void) | null;
  canConvert: boolean;
  onClose: () => void;
}) {
  const isEvent = entry.kind === CalendarEntryKind.Event;
  const eventStart = isEvent && !entry.allDay ? entry.startsAt : null;
  const timeZone = entry.plannedTimezone ?? entry.timezone ?? zone;
  const when =
    eventStart !== null
      ? `${formatInZone(eventStart, timeZone)}${entry.endsAt ? ` até ${formatInZone(entry.endsAt, timeZone)}` : ""}`
      : entry.at !== null
        ? formatInZone(entry.at, timeZone)
        : entry.date !== null
          ? `${formatDateOnly(entry.date)}${entry.endDate ? ` a ${formatDateOnly(entry.endDate)}` : ""}`
          : "—";
  const isNote =
    entry.kind === CalendarEntryKind.Idea || entry.kind === CalendarEntryKind.Date || isEvent;
  const publication = entryPublication(entry);
  const content = useQuery({
    queryKey: QueryKey.Content.item(entry.itemId ?? ""),
    queryFn: async () =>
      unwrapResult(await getContentItem({ data: { id: entry.itemId ?? "" } })).item,
    enabled: entry.itemId !== null && entry.platform !== null,
  });
  const channel =
    content.data?.channels.find((item) => item.id === entry.channelRowId) ??
    content.data?.channels.find((item) => item.platform === entry.platform);
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{entry.title}</DialogTitle>
          <DialogDescription>
            {calendarEntryKindLabels[entry.kind]} · {entrySubtitle(entry, zone)}
          </DialogDescription>
        </DialogHeader>
        {entry.platform !== null && entry.format !== null ? (
          <section
            className="rounded-lg border border-border bg-surface p-3"
            aria-label="Prévia do conteúdo"
          >
            <div className="flex items-center gap-3">
              <PlatformIcon platform={entry.platform} className="size-5 shrink-0" />
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-medium">
                  {platformLabels[entry.platform]} · {entry.profileName ?? "Canal"}
                </p>
                <p className="text-xs text-muted-foreground">
                  Formato: {contentFormatLabels[entry.format]}
                </p>
              </div>
            </div>
            {channel?.caption ? (
              <p className="mt-3 line-clamp-4 whitespace-pre-wrap break-words border-t border-border pt-3 text-sm">
                {channel.caption}
              </p>
            ) : content.isLoading ? (
              <p className="mt-3 border-t border-border pt-3 text-sm text-muted-foreground">
                Carregando prévia…
              </p>
            ) : null}
          </section>
        ) : null}
        <dl className="grid gap-2 text-sm">
          <div className="flex flex-wrap items-center gap-2">
            <dt className="text-muted-foreground">{whenLabels[entry.kind] ?? "Quando"}</dt>
            <dd className="inline-flex items-center gap-1.5 font-medium">
              {when}
              {entry.at !== null ? (
                <InfoTip label={`Fuso horário: ${timeZone}`}>Fuso horário: {timeZone}</InfoTip>
              ) : null}
            </dd>
          </div>
          {publication ? (
            <div className="flex flex-wrap items-center gap-2">
              <dt className="text-muted-foreground">Publicação</dt>
              <dd className="flex flex-wrap items-center gap-2">
                <PublicationBadge state={publication.state} />
                {publication.message ? <span>{publication.message}</span> : null}
                {entry.publication?.publishedUrl ? (
                  <a
                    href={entry.publication.publishedUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex min-h-11 items-center text-primary underline-offset-4 hover:underline"
                  >
                    Ver no Instagram
                  </a>
                ) : null}
              </dd>
            </div>
          ) : null}
          {isEvent && entry.eventType !== null ? (
            <div className="flex flex-wrap items-center gap-2">
              <dt className="text-muted-foreground">Tipo</dt>
              <dd>{calendarEventTypeLabels[entry.eventType]}</dd>
            </div>
          ) : null}
          {isEvent && entry.location ? (
            <div className="flex flex-wrap items-center gap-2">
              <dt className="text-muted-foreground">
                <MapPin className="size-4" aria-label="Local" />
              </dt>
              <dd className="break-words">
                {entry.location.startsWith("https://") ? (
                  <a
                    href={entry.location}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-primary underline-offset-4 hover:underline"
                  >
                    {entry.location}
                  </a>
                ) : (
                  entry.location
                )}
              </dd>
            </div>
          ) : null}
          {isNote && entry.kind !== CalendarEntryKind.Idea ? (
            <div className="flex flex-wrap items-center gap-2">
              <dt className="text-muted-foreground">Cliente</dt>
              <dd className="inline-flex items-center gap-1.5">
                {entry.clientVisible ? (
                  <Eye className="size-4" aria-hidden="true" />
                ) : (
                  <EyeOff className="size-4" aria-hidden="true" />
                )}
                {entry.clientVisible ? "Vê no portal" : "Só a equipe vê"}
              </dd>
            </div>
          ) : null}
          {isNote && entry.repeat !== null ? (
            <div className="flex flex-wrap items-center gap-2">
              <dt className="text-muted-foreground">Repete</dt>
              <dd>{calendarNoteRepeatLabels[entry.repeat]}</dd>
            </div>
          ) : null}
          {isNote && entry.description ? (
            <div>
              <dt className="sr-only">Descrição</dt>
              <dd className="whitespace-pre-wrap text-sm">{entry.description}</dd>
            </div>
          ) : null}
          {isEvent && entry.internalNotes ? (
            <div>
              <dt className="text-muted-foreground">Notas internas</dt>
              <dd className="whitespace-pre-wrap text-sm">{entry.internalNotes}</dd>
            </div>
          ) : null}
          {entry.editorialStatus !== null ? (
            <div className="flex flex-wrap items-center gap-2">
              <dt className="text-muted-foreground">Estado</dt>
              <dd>
                <EditorialStatusBadge status={entry.editorialStatus} />
              </dd>
            </div>
          ) : null}
          {entry.assigneeName !== null ? (
            <div className="flex flex-wrap items-center gap-2">
              <dt className="text-muted-foreground">Responsável</dt>
              <dd>{entry.assigneeName}</dd>
            </div>
          ) : null}
        </dl>
        {alerts.length > 0 ? (
          <ul className="space-y-1 text-sm">
            {alerts.map((alert) => (
              <li key={alert} className="flex items-start gap-2">
                <TriangleAlert className="mt-0.5 size-4 shrink-0 text-warning" aria-hidden="true" />
                {calendarAlertLabels[alert]}
              </li>
            ))}
          </ul>
        ) : null}
        <DialogFooter className="gap-2">
          {entry.kind === CalendarEntryKind.ApprovalDeadline && entry.requestId !== null ? (
            <Button asChild variant="outline">
              <Link
                to="/admin/marketing/approvals/$requestId"
                params={{ requestId: entry.requestId }}
              >
                <ExternalLink aria-hidden="true" />
                Abrir aprovação
              </Link>
            </Button>
          ) : null}
          {isNote ? (
            <>
              {onArchiveNote !== null && entry.convertedItemId === null ? (
                <Button type="button" variant="outline" onClick={onArchiveNote}>
                  <Archive aria-hidden="true" />
                  Arquivar
                </Button>
              ) : null}
              {onEditNote !== null && entry.convertedItemId === null ? (
                <Button type="button" variant="outline" onClick={onEditNote}>
                  <Pencil aria-hidden="true" />
                  Editar
                </Button>
              ) : null}
              {entry.convertedItemId !== null ? (
                <Button asChild variant="outline">
                  <Link
                    to="/admin/marketing/content/$itemId"
                    params={{ itemId: entry.convertedItemId }}
                  >
                    <ExternalLink aria-hidden="true" />
                    Abrir conteúdo
                  </Link>
                </Button>
              ) : null}
              {canConvert && !isEvent && entry.convertedItemId === null && entry.noteId !== null ? (
                <Button asChild>
                  <Link to="/admin/marketing/content/new" search={{ note: entry.noteId }}>
                    <RefreshCw aria-hidden="true" />
                    Converter em conteúdo
                  </Link>
                </Button>
              ) : null}
            </>
          ) : entry.itemId !== null ? (
            <Button asChild variant="outline">
              <Link to="/admin/marketing/content/$itemId" params={{ itemId: entry.itemId }}>
                <ExternalLink aria-hidden="true" />
                Abrir conteúdo
              </Link>
            </Button>
          ) : null}
          {onChangeDate !== null ? (
            <WhyDisabled reason={changeBlockedReason}>
              <Button type="button" disabled={changeBlockedReason !== null} onClick={onChangeDate}>
                <CalendarClock aria-hidden="true" />
                {publication ? "Alterar quando publicar…" : "Alterar data…"}
              </Button>
            </WhyDisabled>
          ) : null}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
