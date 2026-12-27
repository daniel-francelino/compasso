import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { Megaphone, PlugZap, Send } from "lucide-react";
import { useState } from "react";
import { Can } from "@/components/shared/admin/can";
import { ConfirmDialog } from "@/components/shared/admin/confirm-dialog";
import { SectionCard } from "@/components/shared/admin/section-card";
import { ListSkeleton } from "@/components/shared/admin/skeletons";
import { PublicationBadge } from "@/components/shared/content/publication-badge";
import { PlatformMark } from "@/components/shared/preview/platform-mark";
import { Button } from "@/components/shared/ui/button";
import { Label } from "lost-ui/ui/label";
import { Switch } from "lost-ui/ui/switch";
import { useServerAction } from "@/hooks/shared/use-server-action";
import type { DraftRow } from "@/hooks/marketing/use-content-draft";
import type { ChannelRow } from "@/lib/marketing/channels/channels.functions";
import {
  type PublishInfo,
  getPublishInfo,
  publishNow,
  setPublishMode,
} from "@/lib/marketing/content/publishing.functions";
import { Action } from "@/lib/shared/auth/actions";
import { AutoPublishState, Platform, PublicationStatus, PublishMode } from "@/lib/shared/enums";
import { isInPast } from "@/lib/shared/dates";
import { formatInZone } from "@/lib/shared/format";
import { contentFormatLabels, platformLabels } from "@/lib/shared/labels";
import { QueryKey } from "@/lib/shared/query-keys";
import { unwrapResult } from "@/lib/shared/result-client";
import {
  PublicationAction,
  PublicationState,
  type PublicationView,
  mayHaveBeenPublished,
  publicationStateOf,
} from "@/lib/shared/social/publication-state";

const REFRESH_MS = 5000;

const guidance: Partial<Record<PublicationAction, string>> = {
  [PublicationAction.ReplaceFile]:
    "Trocar o arquivo: reabra o conteúdo, envie o novo arquivo e peça nova aprovação.",
  [PublicationAction.ChooseTime]:
    "Escolher novo horário: altere o “Quando publicar” no calendário.",
  [PublicationAction.Reapprove]: "Reabra o conteúdo e envie para nova aprovação.",
  [PublicationAction.PublishManually]: "Publique pelo Instagram e depois registre aqui.",
};

const retryActions: readonly PublicationAction[] = [
  PublicationAction.Retry,
  PublicationAction.CheckInstagram,
];

const waitingText = (plannedAt: string | null, plannedLabel: string | null): string => {
  if (plannedAt === null || plannedLabel === null) return "Defina quando publicar.";
  if (isInPast(plannedAt)) return "O horário já passou. A publicação sai em instantes.";
  return `Sai sozinho em ${plannedLabel}.`;
};

const isWorking = (rows: PublishInfo[] | undefined): boolean =>
  rows?.some((row) => row.state === AutoPublishState.Publishing) ?? false;

type Pending = { info: PublishInfo; name: string; retry: boolean };

const connectLabels: Partial<Record<PublicationAction, string>> = {
  [PublicationAction.Connect]: "Conectar o Instagram",
  [PublicationAction.Reconnect]: "Reconectar o Instagram",
};

function RowActions({
  name,
  view,
  brandId,
  canRetry,
  canRecord,
  busy,
  onConfirm,
  onRecord,
}: {
  name: string;
  view: PublicationView;
  brandId: string;
  canRetry: boolean;
  canRecord: boolean;
  busy: boolean;
  onConfirm: (retry: boolean) => void;
  onRecord: () => void;
}) {
  const retry = view.action !== null && retryActions.includes(view.action);
  const publishable = canRetry && (retry || view.action === PublicationAction.PublishNow);
  const connectLabel = view.action === null ? undefined : connectLabels[view.action];
  const publishLabel = retry ? "Tentar novamente" : "Publicar agora";
  return (
    <div className="flex flex-wrap items-center gap-2 empty:hidden">
      {connectLabel ? (
        <Can
          action={Action.Channels.Connect}
          fallback={
            <p className="text-xs text-muted-foreground">
              Peça a uma pessoa com permissão para conectar este canal.
            </p>
          }
        >
          <Button asChild variant="outline" size="sm">
            <Link
              to="/admin/marketing/brands/$brandId/channels"
              params={{ brandId }}
              aria-label={`${connectLabel}: ${name}`}
            >
              <PlugZap aria-hidden="true" />
              {connectLabel}
            </Link>
          </Button>
        </Can>
      ) : null}
      {publishable ? (
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={busy}
          aria-label={`${publishLabel}: ${name}`}
          onClick={() => onConfirm(retry)}
        >
          <Send aria-hidden="true" />
          {publishLabel}
        </Button>
      ) : null}
      {canRecord ? (
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={busy}
          aria-label={`Registrar publicação: ${name}`}
          onClick={onRecord}
        >
          <Megaphone aria-hidden="true" />
          Registrar publicação
        </Button>
      ) : null}
    </div>
  );
}

export function PublishAutomationSection({
  itemId,
  brandId,
  rows,
  channels,
  zone,
  approved,
  canManage,
  canRecord,
  onRecord,
}: {
  itemId: string;
  brandId: string;
  rows: DraftRow[];
  channels: ChannelRow[];
  zone: string;
  approved: boolean;
  canManage: boolean;
  canRecord: boolean;
  onRecord: (row: DraftRow) => void;
}) {
  const { run, busy } = useServerAction();
  const [pending, setPending] = useState<Pending | null>(null);
  const invalidate = [QueryKey.Content.publishInfo(itemId), QueryKey.Content.item(itemId)];
  const query = useQuery({
    queryKey: QueryKey.Content.publishInfo(itemId),
    queryFn: async () => unwrapResult(await getPublishInfo({ data: { itemId } })).rows,
    refetchInterval: (current) => (isWorking(current.state.data) ? REFRESH_MS : false),
  });

  const instagram = rows.flatMap((row) => {
    const channel = channels.find((candidate) => candidate.id === row.channelId);
    return channel?.platform === Platform.Instagram ? [{ row, channel }] : [];
  });
  const entries = instagram.flatMap(({ row, channel }) => {
    const info = query.data?.find((candidate) => candidate.rowId === row.id);
    return info ? [{ info, row, channel }] : [];
  });
  if (query.isError && instagram.length > 0) {
    return (
      <SectionCard title="Publicação automática" icon={Send}>
        <p className="text-sm text-foreground" role="alert">
          Não foi possível carregar a situação das publicações.
        </p>
        <Button type="button" variant="outline" size="sm" onClick={() => void query.refetch()}>
          Tentar novamente
        </Button>
      </SectionCard>
    );
  }
  if (query.isPending && instagram.length > 0) {
    return (
      <SectionCard title="Publicação automática" icon={Send}>
        <ListSkeleton rows={instagram.length} />
      </SectionCard>
    );
  }
  if (entries.length === 0) return null;

  return (
    <SectionCard title="Publicação automática" icon={Send}>
      <ul className="space-y-3">
        {entries.map(({ info, row, channel }) => {
          const plannedLabel = row.plannedAt
            ? formatInZone(row.plannedAt, row.plannedTimezone ?? zone, { includeZone: true })
            : null;
          const view = publicationStateOf({ ...info, approved });
          const published = info.publicationStatus === PublicationStatus.PublishedManually;
          const working = info.state === AutoPublishState.Publishing;
          const failed = info.state === AutoPublishState.Failed;
          const automatic = info.mode === PublishMode.Automatic;
          const hint = view.action === null ? null : guidance[view.action];
          const name = [
            contentFormatLabels[row.format],
            channel.profileName,
            plannedLabel ?? "sem horário",
          ].join(" · ");
          return (
            <li key={info.rowId} className="space-y-3 rounded-xl border border-border p-3">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex min-w-0 items-center gap-2">
                  <PlatformMark platform={channel.platform} className="size-8" />
                  <span className="min-w-0 text-sm">
                    <span className="block truncate font-medium">
                      {platformLabels[channel.platform]} · {channel.profileName}
                    </span>
                    <span className="block truncate text-xs text-muted-foreground">
                      {contentFormatLabels[row.format]}
                      {plannedLabel ? ` · ${plannedLabel}` : ""}
                    </span>
                  </span>
                </div>
                <PublicationBadge state={view.state} />
              </div>
              {published && info.publishedUrl ? (
                <a
                  href={info.publishedUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex min-h-11 items-center text-sm text-primary underline-offset-4 hover:underline"
                >
                  Ver no Instagram
                </a>
              ) : null}
              {published || (!info.connected && !automatic) ? null : (
                <div className="flex items-center justify-between gap-4">
                  <Label htmlFor={`auto-${info.rowId}`} className="text-sm">
                    Publicar automaticamente
                  </Label>
                  <Switch
                    id={`auto-${info.rowId}`}
                    aria-label={`Publicar automaticamente: ${name}`}
                    checked={automatic}
                    disabled={!canManage || busy || working}
                    onCheckedChange={(checked) =>
                      void run(
                        () =>
                          setPublishMode({
                            data: {
                              rowId: info.rowId,
                              mode: checked ? PublishMode.Automatic : PublishMode.Manual,
                              expectedVersion: info.version,
                            },
                          }),
                        { invalidate },
                      )
                    }
                  />
                </div>
              )}
              {view.message ? (
                <p className="text-sm text-foreground" role={failed ? "alert" : undefined}>
                  {view.message}
                </p>
              ) : null}
              {view.state === PublicationState.Waiting && view.message === null ? (
                <p className="text-xs text-muted-foreground">
                  {waitingText(row.plannedAt, plannedLabel)}
                </p>
              ) : null}
              {hint ? <p className="text-xs text-muted-foreground">{hint}</p> : null}
              <RowActions
                name={name}
                view={view}
                brandId={brandId}
                canRetry={
                  canManage && automatic && approved && info.connected && plannedLabel !== null
                }
                canRecord={canRecord && failed && !published}
                busy={busy}
                onConfirm={(retry) => setPending({ info, name, retry })}
                onRecord={() => onRecord(row)}
              />
            </li>
          );
        })}
      </ul>
      {pending ? (
        <ConfirmDialog
          open
          onOpenChange={(open) => !open && setPending(null)}
          title={pending.retry ? "Tentar publicar de novo?" : "Publicar agora?"}
          description={
            <>
              <p>{pending.name}</p>
              {mayHaveBeenPublished(pending.info.lastErrorCode) ? (
                <p className="mt-2 font-medium text-foreground">
                  Atenção: esta publicação pode já estar no Instagram. Confira antes de continuar,
                  para não publicar duas vezes.
                </p>
              ) : null}
            </>
          }
          confirmLabel={pending.retry ? "Tentar novamente" : "Publicar agora"}
          busy={busy}
          onConfirm={async () => {
            const result = await run(
              () =>
                publishNow({
                  data: { rowId: pending.info.rowId, expectedVersion: pending.info.version },
                }),
              { invalidate, success: "Pedido enviado. A publicação sai em instantes." },
            );
            return result.ok;
          }}
        />
      ) : null}
    </SectionCard>
  );
}
