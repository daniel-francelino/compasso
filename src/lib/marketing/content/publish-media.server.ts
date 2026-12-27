import { z } from "zod";
import type { Caller } from "@/lib/shared/auth/server-guards.server";
import { MediaVersionStatus, Platform, PublicationStatus, PublishMode } from "@/lib/shared/enums";
import { type Result, fail, parseOutput } from "@/lib/shared/server-utils";
import {
  type PublishableMedia,
  checkRequest,
  needsPublishCopy,
} from "@/lib/shared/social/publishability";

export const versionFactsSchema = z.object({
  mime_type: z.string(),
  size_bytes: z.number().nullable(),
  width: z.number().nullable(),
  height: z.number().nullable(),
  duration_ms: z.number().nullable(),
  publish_bytes: z.number().int(),
  status: z.string(),
  original_purged_at: z.string().nullable(),
});

export const VERSION_FACTS =
  "mime_type, size_bytes, width, height, duration_ms, publish_bytes, status, original_purged_at";

export const factsOf = (version: z.infer<typeof versionFactsSchema>): PublishableMedia => ({
  mimeType: version.mime_type,
  sizeBytes: version.size_bytes,
  width: version.width,
  height: version.height,
  durationMs: version.duration_ms,
  publishBytes: version.publish_bytes,
  available: version.status === MediaVersionStatus.Available && version.original_purged_at === null,
});

const versionsSchema = z.object({
  rows: z.array(versionFactsSchema.extend({ id: z.string().uuid() })),
});

export const loadPublishMedia = async (
  supabase: Caller["supabase"],
  versionIds: string[],
): Promise<Result<{ media: Record<string, PublishableMedia> }>> => {
  if (versionIds.length === 0) return { ok: true, media: {} };
  const { data: rows, error } = await supabase
    .from("media_versions")
    .select(`id, ${VERSION_FACTS}`)
    .in("id", versionIds);
  if (error) return fail(error);
  const parsed = parseOutput(versionsSchema, { rows });
  if (!parsed.ok) return parsed;
  return { ok: true, media: Object.fromEntries(parsed.rows.map((row) => [row.id, factsOf(row)])) };
};

const captionSchema = z.object({ text: z.string().optional() }).nullable();

const draftSchema = z.object({
  caption: captionSchema,
  working_media: z.array(z.object({ media_version_id: z.string().uuid() })).nullable(),
  content_channels: z.array(
    z.object({
      format: z.string(),
      caption: captionSchema,
      publish_mode: z.nativeEnum(PublishMode),
      publication_status: z.nativeEnum(PublicationStatus),
      channels: z.object({ platform: z.nativeEnum(Platform) }),
    }),
  ),
});

const openStatuses: readonly PublicationStatus[] = [
  PublicationStatus.Unplanned,
  PublicationStatus.Planned,
];

export const automaticDraftProblem = async (
  supabase: Caller["supabase"],
  itemId: string,
): Promise<Result> => {
  const { data, error } = await supabase
    .from("content_items")
    .select(
      "caption, working_media, content_channels(format, caption, publish_mode, publication_status, channels(platform))",
    )
    .eq("id", itemId)
    .maybeSingle();
  if (error) return fail(error);
  if (data === null) return fail({ message: "not_found" });
  const item = parseOutput(draftSchema, data);
  if (!item.ok) return item;

  const open = item.content_channels.filter((row) => openStatuses.includes(row.publication_status));
  const automatic = open.filter((row) => row.publish_mode === PublishMode.Automatic);
  const instagram = open.filter((row) => row.channels.platform === Platform.Instagram);
  const versionIds = (item.working_media ?? []).map((entry) => entry.media_version_id);
  const baseCaption = item.caption?.text ?? "";
  const nothingToSend = baseCaption.trim() === "" && versionIds.length === 0;
  if (nothingToSend || (automatic.length === 0 && instagram.length === 0)) return { ok: true };
  const loaded = await loadPublishMedia(supabase, versionIds);
  if (!loaded.ok) return loaded;
  const media = versionIds.flatMap((id) => loaded.media[id] ?? []);
  if (media.length !== versionIds.length) return fail({ message: "media_not_ready" });

  for (const row of automatic) {
    const check = checkRequest({
      format: row.format,
      caption: row.caption?.text?.trim() ? row.caption.text : baseCaption,
      media,
    });
    if (!check.ok) return fail({ message: check.code });
  }
  const missingCopy =
    instagram.length > 0 && media.some((file) => needsPublishCopy(file) && file.publishBytes === 0);
  return missingCopy ? fail({ message: "publish_copy_missing" }) : { ok: true };
};
