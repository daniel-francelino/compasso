import { EmptyState } from "@/components/shared/admin/empty-state";
import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import {
  BellRing,
  Eye,
  Replace,
  Send,
  TriangleAlert,
  UsersRound,
  XCircle,
  ArrowRight,
  MessageSquare,
} from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { PublicationBadge } from "@/components/shared/content/publication-badge";
import { InstagramChecks } from "@/components/marketing/content/instagram-checks";
import { RecordUnavailable } from "@/components/shared/admin/record-unavailable";
import { useRecordBrand } from "@/components/shared/admin/brand-scope-context";
import { PageHeader } from "@/components/shared/admin/page-header";
import { ReasonDialog } from "@/components/shared/admin/reason-dialog";
import { SectionCard } from "@/components/shared/admin/section-card";
import { PageSkeleton } from "@/components/shared/admin/skeletons";
import { StatusBadge } from "@/components/shared/admin/status-badge";
import { RequestStatusBadge } from "@/components/shared/content/status-badges";
import { RevisionView } from "@/components/shared/preview/revision-view";
import { Alert, AlertDescription, AlertTitle } from "@/components/shared/ui/alert";
import { Button } from "@/components/shared/ui/button";
import { useInstagramReadiness } from "@/hooks/marketing/use-instagram-readiness";
import { useServerAction } from "@/hooks/shared/use-server-action";
import { useSignedUrls } from "@/hooks/shared/use-signed-urls";
import {
  type ApprovalDetail,
  cancelApprovalRequest,
  getApprovalRequest,
  remindApprover,
} from "@/lib/marketing/approvals/approvals.functions";
import { instagramTargets } from "@/lib/marketing/content/instagram-targets";
import { getPublishInfo } from "@/lib/marketing/content/publishing.functions";
import { withCurrentTime } from "@/lib/shared/calendar/reschedule";
import { publicationStateOf } from "@/lib/shared/social/publication-state";
import { Action } from "@/lib/shared/auth/actions";
import { can } from "@/lib/shared/auth/permissions";
import { useAuth } from "@/lib/shared/auth/use-auth";
import { ApprovalRequestStatus, PublicationStatus, PublishMode } from "@/lib/shared/enums";
import { formatDateOnly, formatDateTime } from "@/lib/shared/format";
import {
  approvalOutcomeLabels,
  approvalStageLabels,
  contentFormatLabels,
  platformLabels,
} from "@/lib/shared/labels";
import { signMediaUrls } from "@/lib/shared/media/media.functions";
import { signPublishCopies } from "@/lib/shared/media/publish-copy.functions";
import { MediaVariant } from "@/lib/shared/media/schemas";
import { QueryKey } from "@/lib/shared/query-keys";
import { unwrapResult } from "@/lib/shared/result-client";
import { brandPath } from "@/lib/shared/brands/brand-navigation";
import { AppRoute } from "@/lib/shared/routes";

const FALLBACK_ZONE = "America/Sao_Paulo";

type TimelineEvent = { key: string; at: string; text: string };

const timelineOf = (request: ApprovalDetail): TimelineEvent[] => {
  const events: TimelineEvent[] = [
    {
      key: "sent",
      at: request.requestedAt,
      text: `${approvalStageLabels[request.stage]} enviado${request.requestedByName ? ` por ${request.requestedByName}` : ""} para a aprovação da marca`,
    },
  ];
  if (request.viewedAt) {
    events.push({ key: "viewed", at: request.viewedAt, text: "Aberta por quem aprova" });
  }
  if (request.decidedAt) {
    events.push({ key: "decided", at: request.decidedAt, text: closingText(request) });
  }
  return events;
};

const closingText = (request: ApprovalDetail): string => {
  if (request.status === ApprovalRequestStatus.Superseded) return "Substituída por uma nova versão";
  if (request.status === ApprovalRequestStatus.Cancelled) return "Pedido cancelado";
  return request.outcome === null
    ? "Decidida"
    : `${request.decidedOnBehalf ? "Aprovado pela equipe" : approvalOutcomeLabels[request.outcome]}${request.decidedByName ? ` por ${request.decidedByName}` : ""}`;
};

export function ApprovalDetailPage({ requestId }: { requestId: string }) {
  const auth = useAuth();
  const { run, busy } = useServerAction();
  const [cancelling, setCancelling] = useState(false);

  const query = useQuery({
    queryKey: QueryKey.Approvals.detail(requestId),
    queryFn: async () =>
      unwrapResult(await getApprovalRequest({ data: { id: requestId } })).request,
  });
  const urls = useSignedUrls(
    (query.data?.revision.media ?? []).map((file) => file.mediaVersionId),
    MediaVariant.Display,
  );

  const versionIds = (query.data?.revision.media ?? []).map((file) => file.mediaVersionId);
  const copies = useQuery({
    queryKey: QueryKey.Content.publishCopies(versionIds),
    queryFn: async () => unwrapResult(await signPublishCopies({ data: { versionIds } })).urls,
    enabled: versionIds.length > 0 && can(auth, Action.Media.View),
  });
  const preparedCount = Object.keys(copies.data ?? {}).length;

  async function openFile(versionId: string) {
    const result = await signMediaUrls({
      data: { versionIds: [versionId], variant: MediaVariant.Original },
    });
    const url = result.ok ? result.urls[versionId] : undefined;
    if (url === undefined) {
      toast.error("Não foi possível abrir o arquivo agora.");
      return;
    }
    window.open(url, "_blank", "noopener,noreferrer");
  }

  const reviewed =
    query.data?.status === ApprovalRequestStatus.Pending ? query.data.revision : undefined;
  const reviewedMedia = reviewed?.media.map((file) => file.mediaVersionId) ?? [];
  const readiness = useInstagramReadiness(
    instagramTargets(
      (reviewedMedia.length === 0 ? [] : (reviewed?.snapshot.channels ?? [])).map((channel) => ({
        key: channel.rowId,
        platform: channel.platform,
        label: channel.profileName,
        format: channel.format,
        caption: channel.caption,
        automatic: false,
      })),
      reviewed?.snapshot.caption ?? "",
    ),
    reviewedMedia,
  );

  const itemId = query.data?.itemId ?? "";
  const publishInfo = useQuery({
    queryKey: QueryKey.Content.publishInfo(itemId),
    queryFn: async () => unwrapResult(await getPublishInfo({ data: { itemId } })).rows,
    enabled: itemId !== "" && can(auth, Action.Content.View),
  });

  useRecordBrand(query.data?.brandId);

  if (query.isPending) return <PageSkeleton />;
  if (query.isError) {
    return (
      <RecordUnavailable
        title="Pedido não encontrado"
        message="Ele não existe ou você não tem acesso."
        backTo={AppRoute.Brands}
        backLabel="Voltar para marcas"
      />
    );
  }

  const request = query.data;
  const current =
    request.status === ApprovalRequestStatus.Pending ||
    request.status === ApprovalRequestStatus.Approved;
  const publications = current ? (publishInfo.data ?? []) : [];
  const channels = request.revision.snapshot.channels.map((channel) => {
    const live = publications.find((info) => info.rowId === channel.rowId);
    const scheduled = withCurrentTime(channel, live, FALLBACK_ZONE);
    return live?.publicationStatus === PublicationStatus.PublishedManually
      ? { ...scheduled, publishedUrl: live.publishedUrl }
      : scheduled;
  });
  const states = channels.flatMap((channel) => {
    const live = publications.find((info) => info.rowId === channel.rowId);
    if (live === undefined) return [];
    const view = publicationStateOf({
      ...live,
      approved: request.status === ApprovalRequestStatus.Approved,
    });
    const relevant =
      live.mode === PublishMode.Automatic ||
      live.publicationStatus === PublicationStatus.PublishedManually;
    return relevant && view.state !== null ? [{ channel, view, state: view.state }] : [];
  });
  const pending = request.status === ApprovalRequestStatus.Pending;
  const canManage = can(auth, Action.Content.Submit) && pending;
  const refresh = [QueryKey.Approvals.all(), QueryKey.Content.all(), QueryKey.Dashboard.all()];
  const snapshot = request.revision.snapshot;

  return (
    <div className="space-y-6">
      <PageHeader
        title={snapshot.title}
        description={`${request.brandName} · ${approvalStageLabels[request.stage]} · Versão ${request.revision.revisionNo}`}
        breadcrumbs={[
          { label: "Conteúdos", to: brandPath(request.brandId, "content") },
          { label: snapshot.title },
        ]}
        actions={
          <>
            <RequestStatusBadge status={request.status} />
            {request.overdue ? (
              <StatusBadge tone="negative" icon={TriangleAlert}>
                Atrasada
              </StatusBadge>
            ) : null}
            <Button asChild variant="outline">
              <Link to="/admin/marketing/content/$itemId" params={{ itemId: request.itemId }}>
                <ArrowRight aria-hidden="true" />
                Abrir conteúdo
              </Link>
            </Button>
          </>
        }
      />
      {request.status === ApprovalRequestStatus.Superseded ? (
        <Alert>
          <Replace aria-hidden="true" />
          <AlertTitle>Esta versão foi substituída</AlertTitle>
          <AlertDescription>
            O cliente deve avaliar a versão mais recente do conteúdo.
          </AlertDescription>
        </Alert>
      ) : null}
      {canManage ? (
        <div className="flex flex-wrap gap-2" role="group" aria-label="Ações do pedido">
          <Button
            variant="outline"
            disabled={busy}
            onClick={() =>
              void run(() => remindApprover({ data: { id: request.id } }), {
                invalidate: refresh,
                success: "Lembrete enviado.",
              })
            }
          >
            <BellRing aria-hidden="true" />
            Reenviar lembrete
          </Button>
          <Button variant="outline" disabled={busy} onClick={() => setCancelling(true)}>
            <XCircle aria-hidden="true" />
            Cancelar pedido
          </Button>
        </div>
      ) : null}
      <InstagramChecks readiness={readiness} />
      <SectionCard title="O que o cliente vê" icon={Eye}>
        <RevisionView
          title={snapshot.title}
          channels={channels}
          caption={snapshot.caption}
          callToAction={snapshot.callToAction}
          media={request.revision.media.map((file) => ({
            versionId: file.mediaVersionId,
            name: file.name,
            kind: file.kind,
            altText: file.altText,
          }))}
          urls={urls.data ? { ...urls.data, ...copies.data } : undefined}
          onOpenFile={openFile}
        />
        {preparedCount > 0 ? (
          <p className="text-sm text-muted-foreground">
            A prévia mostra a imagem preparada para o Instagram, como ela será publicada. O botão
            “Abrir” mostra o arquivo original.
          </p>
        ) : null}
      </SectionCard>
      {states.length > 0 ? (
        <SectionCard title="Publicação" icon={Send}>
          <ul className="space-y-2 text-sm">
            {states.map(({ channel, view, state }) => (
              <li key={channel.rowId} className="flex flex-wrap items-center gap-2">
                <span className="font-medium">
                  {platformLabels[channel.platform]} · {contentFormatLabels[channel.format]}
                </span>
                <PublicationBadge state={state} />
                {view.message ? <span>{view.message}</span> : null}
              </li>
            ))}
          </ul>
        </SectionCard>
      ) : null}
      <SectionCard
        title="Quem pode aprovar"
        icon={UsersRound}
        tip={{
          label: "Sobre quem aprova",
          content:
            "Qualquer pessoa da marca com permissão de aprovar pode decidir. A primeira decisão vale.",
        }}
      >
        {request.approverNames.length === 0 ? (
          <p className="text-sm text-muted-foreground">Ninguém da marca pode aprovar agora.</p>
        ) : (
          <p className="text-sm">{request.approverNames.join(", ")}</p>
        )}
      </SectionCard>
      <SectionCard title="Andamento" icon={Send}>
        <ol className="space-y-2 text-sm">
          {timelineOf(request).map((event) => (
            <li key={event.key} className="flex flex-wrap gap-x-2">
              <span className="font-medium">{formatDateTime(event.at)}</span>
              <span>{event.text}</span>
            </li>
          ))}
        </ol>
        <p className="text-sm text-muted-foreground">
          {request.dueDate ? `Prazo para resposta: ${formatDateOnly(request.dueDate)}. ` : ""}
          {request.message ? `Mensagem enviada: “${request.message}”` : ""}
        </p>
        {request.cancelledReason ? (
          <p className="text-sm">Motivo do cancelamento: {request.cancelledReason}</p>
        ) : null}
      </SectionCard>
      {request.outcome !== null ? (
        <SectionCard title="Decisão">
          <p className="text-sm font-medium">
            {request.decidedOnBehalf
              ? "Aprovado pela equipe"
              : approvalOutcomeLabels[request.outcome]}
            {request.decidedByName ? ` por ${request.decidedByName}` : ""}
          </p>
          {request.decisionReason ? (
            <p className="whitespace-pre-wrap break-words text-sm text-muted-foreground">
              Motivo: {request.decisionReason}
            </p>
          ) : null}
          {request.decisionComment ? (
            <p className="whitespace-pre-wrap break-words text-sm">“{request.decisionComment}”</p>
          ) : null}
        </SectionCard>
      ) : null}
      <SectionCard title="Comentários do cliente">
        {request.comments.length === 0 ? (
          <EmptyState
            compact
            icon={MessageSquare}
            title="Nenhum comentário"
            description="O cliente ainda não comentou."
          />
        ) : (
          <ul className="space-y-2">
            {request.comments.map((comment) => (
              <li key={comment.id} className="rounded-xl border border-border p-3 text-sm">
                <p className="text-xs text-muted-foreground">
                  <span className="font-medium text-foreground">{comment.authorName}</span> ·{" "}
                  {formatDateTime(comment.createdAt)}
                </p>
                <p className="whitespace-pre-wrap break-words">{comment.body}</p>
              </li>
            ))}
          </ul>
        )}
      </SectionCard>
      <ReasonDialog
        open={cancelling}
        onOpenChange={setCancelling}
        title="Cancelar pedido"
        description="O conteúdo volta para a etapa anterior e o pedido deixa de aparecer como pendente."
        confirmLabel="Cancelar pedido"
        onSubmit={async (reason) => {
          const result = await run(
            () => cancelApprovalRequest({ data: { id: request.id, reason } }),
            {
              invalidate: refresh,
              success: "Pedido cancelado.",
            },
          );
          return result.ok ? null : result.message;
        }}
      />
    </div>
  );
}
