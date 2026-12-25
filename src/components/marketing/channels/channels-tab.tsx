import { useQuery } from "@tanstack/react-query";
import { Archive, Pencil, Plug, Radio, Trash2 } from "lucide-react";
import { useState } from "react";
import { ChannelConnectionSheet } from "@/components/marketing/channels/channel-connection-sheet";
import { ChannelEditor } from "@/components/marketing/channels/channel-editor";
import { ConnectionBadge } from "@/components/marketing/channels/connection-badge";
import { PlatformIcon } from "@/components/shared/preview/platform-icon";
import { ConfirmDialog } from "@/components/shared/admin/confirm-dialog";
import { type DataTableAction, DataTableRowActions } from "@/components/shared/admin/data-table";
import { EmptyState } from "@/components/shared/admin/empty-state";
import { SectionCard } from "@/components/shared/admin/section-card";
import { PageSkeleton } from "@/components/shared/admin/skeletons";
import { Button } from "@/components/shared/ui/button";
import { useBrand } from "@/hooks/marketing/use-brand";
import { useEditorSheet } from "@/hooks/shared/use-editor-sheet";
import { useServerAction } from "@/hooks/shared/use-server-action";
import {
  type ChannelRow,
  deleteChannel,
  listChannels,
  setChannelArchived,
} from "@/lib/marketing/channels/channels.functions";
import { listChannelConnections } from "@/lib/marketing/channels/connection.functions";
import { ChannelStatusFilter } from "@/lib/marketing/channels/schemas";
import { Action } from "@/lib/shared/auth/actions";
import { can } from "@/lib/shared/auth/permissions";
import { useAuth } from "@/lib/shared/auth/use-auth";
import { Platform } from "@/lib/shared/enums";
import { platformLabels } from "@/lib/shared/labels";
import { QueryKey } from "@/lib/shared/query-keys";
import { unwrapResult } from "@/lib/shared/result-client";

const platformOrder = [
  Platform.Instagram,
  Platform.Tiktok,
  Platform.Facebook,
  Platform.Youtube,
  Platform.Linkedin,
  Platform.X,
  Platform.Threads,
  Platform.Pinterest,
  Platform.Email,
  Platform.Blog,
  Platform.Other,
];

export function ChannelsTab({ brandId }: { brandId: string }) {
  const auth = useAuth();
  const brand = useBrand(brandId);
  const { run, busy } = useServerAction();
  const [deleting, setDeleting] = useState<ChannelRow | null>(null);
  const [connecting, setConnecting] = useState<ChannelRow | null>(null);
  const [selectedPlatform, setSelectedPlatform] = useState<Platform | undefined>();
  const sheet = useEditorSheet<ChannelRow>(QueryKey.Channels.all(brandId));

  const filters = { status: ChannelStatusFilter.Active };
  const query = useQuery({
    queryKey: QueryKey.Channels.list(brandId, filters),
    queryFn: async () =>
      unwrapResult(await listChannels({ data: { brandId, ...filters } })).channels,
  });

  const connections = useQuery({
    queryKey: QueryKey.Channels.connections(brandId),
    queryFn: async () =>
      unwrapResult(await listChannelConnections({ data: { brandId } })).connections,
  });
  const connectionByChannel = new Map(
    (connections.data ?? []).map((connection) => [connection.channelId, connection]),
  );
  const canConnect = can(auth, Action.Channels.Connect);

  const canCreate = can(auth, Action.Channels.Create) && brand.data?.archived !== true;
  const canUpdate = can(auth, Action.Channels.Update);
  const invalidate = [QueryKey.Channels.all(brandId), QueryKey.Brands.detail(brandId)];

  const actions = (): DataTableAction<ChannelRow>[] => {
    if (!canUpdate) return [];
    const list: DataTableAction<ChannelRow>[] = [
      { id: "edit", label: "Editar", icon: Pencil, onSelect: (item) => sheet.open(item) },
      {
        id: "archive",
        label: "Arquivar",
        icon: Archive,
        onSelect: (item) =>
          void run(() => setChannelArchived({ data: { id: item.id, archived: true } }), {
            success: "Canal arquivado.",
            invalidate,
          }),
      },
    ];
    if (can(auth, Action.Channels.Delete)) {
      list.push({
        id: "delete",
        label: "Excluir",
        icon: Trash2,
        destructive: true,
        onSelect: setDeleting,
      });
    }
    return list;
  };

  const channels = query.data ?? [];
  const registered = platformOrder.flatMap((platform) => {
    const channel = channels.find((candidate) => candidate.platform === platform);
    return channel ? [channel] : [];
  });
  const free = platformOrder.filter(
    (platform) => !registered.some((channel) => channel.platform === platform),
  );
  const create = (platform: Platform) => {
    setSelectedPlatform(platform);
    sheet.open();
  };

  return (
    <div className="space-y-6">
      {query.error ? (
        <EmptyState
          icon={Radio}
          title="Não foi possível carregar os canais"
          description={query.error.message}
          action={
            <Button variant="outline" onClick={() => void query.refetch()}>
              Tentar novamente
            </Button>
          }
        />
      ) : query.isPending ? (
        <PageSkeleton rows={2} />
      ) : (
        <>
          <section aria-labelledby="brand-channels" className="space-y-3">
            <h2 id="brand-channels" className="heading-card text-foreground">
              Canais da marca
            </h2>
            {registered.length === 0 ? (
              <EmptyState
                icon={Radio}
                title="Nenhum canal cadastrado"
                description="Adicione os perfis e destinos onde a marca publica."
              />
            ) : (
              <ul className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
                {registered.map((channel) => {
                  const connection = connectionByChannel.get(channel.id);
                  return (
                    <SectionCard key={channel.id} as="li" padding="sm" className="space-y-3">
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          className="flex min-w-0 flex-1 items-center gap-3 rounded-md text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                          disabled={!canUpdate}
                          onClick={() => sheet.open(channel)}
                        >
                          <span className="inline-flex size-11 shrink-0 items-center justify-center rounded-xl bg-secondary text-foreground">
                            <PlatformIcon platform={channel.platform} className="size-6" />
                          </span>
                          <span className="min-w-0">
                            <span className="block truncate text-sm font-medium text-foreground">
                              {channel.profileName}
                            </span>
                            <span className="block truncate text-xs text-muted-foreground">
                              {platformLabels[channel.platform]}
                            </span>
                          </span>
                        </button>
                        {canUpdate ? (
                          <DataTableRowActions
                            row={channel}
                            label={channel.profileName}
                            actions={actions()}
                            forceMenu
                          />
                        ) : null}
                      </div>
                      {channel.platform === Platform.Instagram || connection ? (
                        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-3">
                          {connection ? (
                            <ConnectionBadge status={connection.status} />
                          ) : (
                            <span className="text-xs text-muted-foreground">Não conectado</span>
                          )}
                          {channel.platform === Platform.Instagram ? (
                            <Button
                              variant="outline"
                              size="sm"
                              aria-label={`Conexão com o Instagram de ${channel.profileName}`}
                              onClick={() => setConnecting(channel)}
                            >
                              <Plug aria-hidden="true" />
                              Conexão
                            </Button>
                          ) : null}
                        </div>
                      ) : null}
                    </SectionCard>
                  );
                })}
              </ul>
            )}
          </section>
          {canCreate && free.length > 0 ? (
            <section aria-labelledby="add-channel" className="space-y-3">
              <h2 id="add-channel" className="heading-card text-foreground">
                Adicionar canal
              </h2>
              <p className="text-sm text-muted-foreground">
                Cadastrar um canal não conecta a plataforma. A conexão do Instagram é feita no
                cartão dele.
              </p>
              <div className="flex flex-wrap gap-2">
                {free.map((platform) => (
                  <Button key={platform} variant="outline" onClick={() => create(platform)}>
                    <PlatformIcon platform={platform} className="size-4" />
                    {platformLabels[platform]}
                  </Button>
                ))}
              </div>
            </section>
          ) : null}
        </>
      )}
      {sheet.editor ? (
        <ChannelEditor
          brandId={brandId}
          channel={sheet.editor.item}
          {...(sheet.editor.item || !selectedPlatform ? {} : { initialPlatform: selectedPlatform })}
          onClose={() => void sheet.close()}
          onDirtyChange={sheet.setFormState}
          onSaved={() => void sheet.saved()}
          restoreFocus={sheet.restoreFocus}
        />
      ) : null}
      {connecting ? (
        <ChannelConnectionSheet
          brandId={brandId}
          channel={connecting}
          connection={connectionByChannel.get(connecting.id)}
          canConnect={canConnect}
          onClose={() => setConnecting(null)}
        />
      ) : null}
      <ConfirmDialog
        open={deleting !== null}
        onOpenChange={(open) => !open && setDeleting(null)}
        title="Excluir canal"
        description={`${deleting?.profileName ?? ""} será excluído. Só é possível excluir canais que nunca foram usados.`}
        confirmLabel="Excluir"
        destructive
        busy={busy}
        onConfirm={async () => {
          if (deleting === null) return false;
          const result = await run(() => deleteChannel({ data: { id: deleting.id } }), {
            success: "Canal excluído.",
            invalidate,
          });
          return result.ok;
        }}
      />
    </div>
  );
}
