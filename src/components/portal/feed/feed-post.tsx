import { Maximize2 } from "lucide-react";
import { useRef, useState } from "react";
import { PlanRequestSummary } from "@/components/portal/approvals/plan-request-summary";
import { FeedActions } from "@/components/portal/feed/feed-actions";
import { FeedComments } from "@/components/portal/feed/feed-comments";
import { FeedPostDialog } from "@/components/portal/feed/feed-post-dialog";
import { InfoTip } from "@/components/shared/admin/info-tip";
import { SectionCard } from "@/components/shared/admin/section-card";
import { InstagramPost } from "@/components/shared/preview/instagram/instagram-post";
import { InstagramPostHeader } from "@/components/shared/preview/instagram/instagram-post-header";
import { ChannelPreview } from "@/components/shared/preview/channel-preview";
import type { PreviewMedia } from "@/components/shared/preview/media-slide";
import { Button } from "@/components/shared/ui/button";
import { useDecisionDraft } from "@/hooks/portal/use-decision-draft";
import { usePortalPreviewUrls } from "@/hooks/portal/use-portal-preview-urls";
import { FeedPostKind, channelCaption, feedPostKind } from "@/lib/portal/approvals/feed";
import type { PortalChannel, PortalRequest } from "@/lib/portal/approvals/types";
import { ApprovalStage, type ContentFormat, Platform } from "@/lib/shared/enums";
import { formatInZone } from "@/lib/shared/format";
import { approvalStageLabels, contentFormatLabels, platformLabels } from "@/lib/shared/labels";
import { kindOfMime } from "@/lib/shared/media/limits";
import { mediaUnavailable } from "@/lib/shared/preview/media-urls";

const DEFAULT_ZONE = "America/Sao_Paulo";
const CHANGES_HINT = "Escreva o que precisa mudar para solicitar a alteração.";

const byPlannedDate = (a: PortalChannel, b: PortalChannel): number => {
  if (a.plannedAt === b.plannedAt) return 0;
  if (a.plannedAt === null) return 1;
  if (b.plannedAt === null) return -1;
  return a.plannedAt.localeCompare(b.plannedAt);
};

const toPreviewMedia = (
  request: PortalRequest,
  urls: Record<string, string> | undefined,
  refresh: () => Promise<Record<string, string> | undefined>,
): PreviewMedia[] =>
  request.media.map((item) => ({
    versionId: item.versionId,
    kind: kindOfMime(item.mimeType),
    altText: item.altText,
    width: item.width,
    height: item.height,
    url: urls?.[item.versionId] ?? null,
    unavailable: mediaUnavailable(urls, item.versionId),
    refresh,
  }));

function PublicationDate({ request, channel }: { request: PortalRequest; channel: PortalChannel }) {
  const instant = channel.publishedAt ?? channel.plannedAt;
  if (!instant) return <>Publicação sem data definida</>;
  const zone = channel.plannedTimezone ?? request.brandTimezone ?? DEFAULT_ZONE;
  return (
    <span className="inline-flex items-center gap-1">
      {channel.publishedAt ? "Publicado em" : "Publicação:"} {formatInZone(instant, zone)}
      <InfoTip label={`Fuso horário: ${zone}`}>Fuso horário: {zone}</InfoTip>
      {channel.publishedUrl ? (
        <a
          href={channel.publishedUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex min-h-11 items-center text-primary underline-offset-4 hover:underline"
        >
          Ver no Instagram
        </a>
      ) : null}
    </span>
  );
}

export function FeedPost({ request, logoUrl }: { request: PortalRequest; logoUrl: string | null }) {
  const [dialog, setDialog] = useState(false);
  const [commentsOpen, setCommentsOpen] = useState(false);
  const [hint, setHint] = useState<string | undefined>();
  const draft = useDecisionDraft(request.id);
  const fieldRef = useRef<HTMLTextAreaElement>(null);
  const { urls, refresh } = usePortalPreviewUrls([request]);
  const kind = feedPostKind(request);
  const rows = [...request.channels].sort(byPlannedDate);
  const [activeRow, setActiveRow] = useState(rows[0]?.rowId ?? "");
  const channel = rows.find((row) => row.rowId === activeRow) ?? rows[0];
  const logo = logoUrl;
  const media =
    channel !== undefined && kind !== FeedPostKind.CaptionOnly
      ? toPreviewMedia(request, urls, refresh)
      : [];
  const caption = channel === undefined ? "" : channelCaption(request, channel);

  const openDetails = () => setDialog(true);
  const needText = () => {
    setHint(CHANGES_HINT);
    setCommentsOpen(true);
    fieldRef.current?.focus();
  };
  const changeText = (value: string) => {
    setHint(undefined);
    draft.change(value);
  };

  const actions = (
    <FeedActions
      request={request}
      draft={draft}
      onToggleComments={() => setCommentsOpen((value) => !value)}
      onNeedText={needText}
    />
  );
  const footer = (
    <FeedComments
      request={request}
      open={commentsOpen}
      onOpenChange={setCommentsOpen}
      draft={draft}
      fieldRef={fieldRef}
      hint={hint}
      onTextChange={changeText}
    />
  );

  const body = () => {
    if (channel === undefined) return null;
    const date = <PublicationDate request={request} channel={channel} />;
    if (kind === FeedPostKind.Plan) {
      return (
        <div>
          <InstagramPostHeader
            profileName={channel.profileName}
            brandLogoUrl={logo}
            menu={{ onOpen: openDetails }}
            subtitle={
              <>
                {approvalStageLabels[ApprovalStage.Plan]} · {date}
              </>
            }
          />
          <div className="px-3 pb-3">
            <PlanRequestSummary request={request} urls={urls} />
          </div>
          {actions}
          {footer}
        </div>
      );
    }
    if (channel.platform === Platform.Instagram) {
      return (
        <InstagramPost
          format={channel.format as ContentFormat}
          profileName={channel.profileName}
          brandLogoUrl={logo}
          subtitle={date}
          media={media}
          caption={caption}
          callToAction={null}
          actions={actions}
          footer={footer}
          onOpenDetails={openDetails}
        />
      );
    }
    return (
      <div className="space-y-2 pb-1">
        <ChannelPreview
          platform={channel.platform as Platform}
          profileName={channel.profileName}
          brandLogoUrl={logo}
          format={channel.format as ContentFormat}
          caption={caption}
          callToAction={null}
          media={media}
          showMediaPlaceholder={kind === FeedPostKind.CaptionOnly}
        />
        <div className="px-1">
          <Button
            type="button"
            variant="ghost"
            className="min-h-11 gap-1.5 px-2 [&_svg]:size-5"
            onClick={openDetails}
          >
            <Maximize2 aria-hidden="true" />
            Ver detalhes
          </Button>
        </div>
        {actions}
        {footer}
      </div>
    );
  };

  return (
    <SectionCard
      as="article"
      padding="none"
      className="mx-auto w-full max-w-lg overflow-hidden"
      aria-label={`${request.title} · ${channel ? platformLabels[channel.platform as Platform] : ""}`}
    >
      {rows.length > 1 ? (
        <div className="flex flex-wrap gap-1.5 px-3 pt-3" role="group" aria-label="Canais">
          {rows.map((row) => (
            <Button
              key={row.rowId}
              type="button"
              size="sm"
              className="min-h-11"
              variant={row.rowId === channel?.rowId ? "default" : "outline"}
              aria-pressed={row.rowId === channel?.rowId}
              onClick={() => setActiveRow(row.rowId)}
            >
              {platformLabels[row.platform as Platform]} ·{" "}
              {contentFormatLabels[row.format as ContentFormat]}
            </Button>
          ))}
        </div>
      ) : null}
      {body()}
      {dialog && channel !== undefined ? (
        <FeedPostDialog
          request={request}
          channel={channel}
          kind={kind}
          media={media}
          caption={caption}
          logoUrl={logo}
          date={<PublicationDate request={request} channel={channel} />}
          urls={urls}
          onClose={() => setDialog(false)}
        />
      ) : null}
    </SectionCard>
  );
}
