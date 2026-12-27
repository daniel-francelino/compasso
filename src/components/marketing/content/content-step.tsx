import { Calendar, FileImage, Type } from "lucide-react";
import { CaptionSection } from "@/components/marketing/content/caption-section";
import { ChannelRowsSection } from "@/components/marketing/content/channel-rows-section";
import { FileStrip } from "@/components/marketing/content/file-strip";
import { InstagramChecks } from "@/components/marketing/content/instagram-checks";
import { PublishAutomationSection } from "@/components/marketing/content/publish-automation-section";
import { WhenToPublishField } from "@/components/marketing/content/when-to-publish-field";
import { SectionCard } from "@/components/shared/admin/section-card";
import type { ContentDraft, DraftRow } from "@/hooks/marketing/use-content-draft";
import { useInstagramReadiness } from "@/hooks/marketing/use-instagram-readiness";
import type { WhenToPublish } from "@/hooks/marketing/use-when-to-publish";
import type { ChannelRow } from "@/lib/marketing/channels/channels.functions";
import { instagramTargets } from "@/lib/marketing/content/instagram-targets";
import { mediaProblem } from "@/lib/shared/editorial/editorial";

export function ContentStep({
  draft,
  channels,
  schedule,
  tab,
  onTab,
  editable,
  saving,
  canPublish,
  canCancelRow,
  itemId,
  canAutomate,
  artApproved,
  errors,
  onPublishRow,
  onCancelRow,
  uploadOwner,
}: {
  uploadOwner: string;
  draft: ContentDraft;
  channels: ChannelRow[];
  schedule: WhenToPublish;
  tab: string;
  onTab: (tab: string) => void;
  editable: boolean;
  saving: boolean;
  canPublish: boolean;
  canCancelRow: boolean;
  itemId: string | undefined;
  canAutomate: boolean;
  artApproved: boolean;
  errors: Record<string, string>;
  onPublishRow: (row: DraftRow) => void;
  onCancelRow: (row: DraftRow) => void;
}) {
  const { values, set } = draft;
  const formats = values.rows.map((row) => row.format);
  const fileProblem = mediaProblem(formats, values.files.length);
  const targets = instagramTargets(
    values.rows
      .filter((row) => !row.published)
      .map((row) => {
        const channel = channels.find((candidate) => candidate.id === row.channelId);
        return {
          key: row.key,
          platform: channel?.platform,
          label: channel?.profileName ?? "",
          format: row.format,
          caption: row.caption,
          automatic: false,
        };
      }),
    values.caption,
  );
  const readiness = useInstagramReadiness(
    targets,
    values.files.map((file) => file.mediaVersionId),
  );
  return (
    <>
      <SectionCard title="Texto do post" icon={Type}>
        <CaptionSection
          draft={draft}
          channels={channels}
          active={tab}
          onActive={onTab}
          disabled={!editable || saving}
          errors={errors}
        />
      </SectionCard>
      <SectionCard title="Artes e mídias" icon={FileImage}>
        <FileStrip
          owner={uploadOwner}
          items={values.files}
          onChange={(items) => set("files", items)}
          brandId={values.brandId}
          formats={formats}
          disabled={!editable || saving || values.brandId === ""}
          error={errors["media"] ?? (values.files.length > 0 ? fileProblem : null) ?? undefined}
        />
        <InstagramChecks readiness={readiness} />
      </SectionCard>
      <SectionCard title="Quando publicar" icon={Calendar}>
        <WhenToPublishField
          idPrefix="content-when"
          draft={draft}
          schedule={schedule}
          channels={channels}
          disabled={!editable || saving}
          errors={errors}
          showChannelTimes={false}
        />
        <ChannelRowsSection
          draft={draft}
          channels={channels}
          schedule={schedule}
          disabled={!editable || saving}
          errors={errors}
          canPublish={canPublish}
          canCancel={canCancelRow}
          onPublish={onPublishRow}
          onCancelRow={onCancelRow}
        />
      </SectionCard>
      {itemId === undefined ? null : (
        <PublishAutomationSection
          itemId={itemId}
          brandId={values.brandId}
          rows={values.rows}
          channels={channels}
          zone={schedule.zone}
          approved={artApproved}
          canManage={canAutomate}
          canRecord={canPublish}
          onRecord={onPublishRow}
        />
      )}
    </>
  );
}
