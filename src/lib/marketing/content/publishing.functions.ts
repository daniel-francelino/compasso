import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import {
  factsOf,
  loadPublishMedia,
  versionFactsSchema,
} from "@/lib/marketing/content/publish-media.server";
import { Action } from "@/lib/shared/auth/actions";
import { type Caller, requireActionServer } from "@/lib/shared/auth/server-guards.server";
import { AutoPublishState, PublicationStatus, PublishMode, PublishedVia } from "@/lib/shared/enums";
import { type Result, denied, fail, parseOutput } from "@/lib/shared/server-utils";
import { PublishErrorCode } from "@/lib/shared/social/publish-codes";
import { type PublishableMedia, checkRequest } from "@/lib/shared/social/publishability";

const itemSchema = z.object({ itemId: z.string().uuid() });

const modeSchema = z.object({
  rowId: z.string().uuid(),
  mode: z.nativeEnum(PublishMode),
  expectedVersion: z.number().int().min(1),
});

const nowSchema = z.object({
  rowId: z.string().uuid(),
  expectedVersion: z.number().int().min(1),
});

const infoSchema = z.object({
  rows: z.array(
    z.object({
      row_id: z.string().uuid(),
      channel_id: z.string().uuid(),
      version: z.number().int(),
      publication_status: z.nativeEnum(PublicationStatus),
      planned_at: z.string().nullable(),
      planned_timezone: z.string().nullable(),
      published_url: z.string().nullable(),
      publish_mode: z.nativeEnum(PublishMode),
      auto_publish_state: z.nativeEnum(AutoPublishState).nullable(),
      published_via: z.nativeEnum(PublishedVia).nullable(),
      external_media_id: z.string().nullable(),
      attempt_count: z.number().int(),
      last_error_code: z.string().nullable(),
      connected: z.boolean(),
      has_connection: z.boolean(),
      last_attempt_at: z.string().nullable(),
    }),
  ),
});

const captionSchema = z.object({ text: z.string().optional() }).nullable().optional();

const approvedSchema = z.object({
  format: z.string(),
  row_id: z.string().uuid(),
  content_items: z.object({
    content_revisions: z
      .object({
        snapshot: z.object({
          caption: captionSchema,
          channels: z.array(z.object({ row_id: z.string().optional(), caption: captionSchema })),
        }),
        content_revision_media: z.array(
          z.object({
            position: z.number().int(),
            media_versions: versionFactsSchema.nullable(),
          }),
        ),
      })
      .nullable(),
  }),
});

const APPROVED_SELECT =
  "format, row_id:id, content_items!inner(content_revisions!content_items_approved_revision_id_id_fkey(snapshot, content_revision_media(position, media_versions(mime_type, size_bytes, width, height, duration_ms, publish_bytes, status, original_purged_at))))";

const mediaIdsSchema = z.object({ versionIds: z.array(z.string().uuid()).min(1).max(60) });

export const getPublishMedia = createServerFn({ method: "GET" })
  .validator(mediaIdsSchema)
  .handler(async ({ data }): Promise<Result<{ media: Record<string, PublishableMedia> }>> => {
    const caller = await requireActionServer(Action.Content.View);
    if (caller === null) return denied;
    return loadPublishMedia(caller.supabase, data.versionIds);
  });

const approvedProblem = async (supabase: Caller["supabase"], rowId: string): Promise<Result> => {
  const { data, error } = await supabase
    .from("content_channels")
    .select(APPROVED_SELECT)
    .eq("id", rowId)
    .maybeSingle();
  if (error) return fail(error);
  if (data === null) return fail({ message: "not_found" });
  const parsed = parseOutput(approvedSchema, data);
  if (!parsed.ok) return parsed;
  const revision = parsed.content_items.content_revisions;
  if (revision === null) return { ok: true };
  const entry = revision.snapshot.channels.find((channel) => channel.row_id === parsed.row_id);
  const ordered = [...revision.content_revision_media].sort((a, b) => a.position - b.position);
  const facts = ordered.flatMap((media) =>
    media.media_versions === null ? [] : [factsOf(media.media_versions)],
  );
  if (facts.length !== ordered.length) return fail({ message: PublishErrorCode.MediaNotReady });
  const check = checkRequest({
    format: parsed.format,
    caption: entry?.caption?.text ?? revision.snapshot.caption?.text ?? "",
    media: facts,
  });
  return check.ok ? { ok: true } : fail({ message: check.code });
};

export type PublishInfo = {
  rowId: string;
  channelId: string;
  version: number;
  publicationStatus: PublicationStatus;
  publishedUrl: string | null;
  plannedAt: string | null;
  plannedTimezone: string | null;
  mode: PublishMode;
  state: AutoPublishState | null;
  publishedVia: PublishedVia | null;
  attempts: number;
  lastErrorCode: string | null;
  connected: boolean;
  hasConnection: boolean;
  lastAttemptAt: string | null;
};

export const getPublishInfo = createServerFn({ method: "GET" })
  .validator(itemSchema)
  .handler(async ({ data }): Promise<Result<{ rows: PublishInfo[] }>> => {
    const caller = await requireActionServer(Action.Content.View);
    if (caller === null) return denied;
    const { data: rows, error } = await caller.supabase.rpc("content_publish_info", {
      p_item: data.itemId,
    });
    if (error) return fail(error);
    const parsed = parseOutput(infoSchema, { rows });
    if (!parsed.ok) return parsed;
    return {
      ok: true,
      rows: parsed.rows.map((row) => ({
        rowId: row.row_id,
        channelId: row.channel_id,
        version: row.version,
        publicationStatus: row.publication_status,
        publishedUrl: row.published_url,
        plannedAt: row.planned_at,
        plannedTimezone: row.planned_timezone,
        mode: row.publish_mode,
        state: row.auto_publish_state,
        publishedVia: row.published_via,
        attempts: row.attempt_count,
        lastErrorCode: row.last_error_code,
        connected: row.connected,
        hasConnection: row.has_connection,
        lastAttemptAt: row.last_attempt_at,
      })),
    };
  });

export const setPublishMode = createServerFn({ method: "POST" })
  .validator(modeSchema)
  .handler(async ({ data }): Promise<Result> => {
    const caller = await requireActionServer(Action.Content.PublishManual);
    if (caller === null) return denied;
    const { error } = await caller.supabase.rpc("channel_row_set_publish_mode", {
      p_row: data.rowId,
      p_mode: data.mode,
      p_expected_version: data.expectedVersion,
    });
    if (error) return fail(error);
    return { ok: true };
  });

export const publishNow = createServerFn({ method: "POST" })
  .validator(nowSchema)
  .handler(async ({ data }): Promise<Result> => {
    const caller = await requireActionServer(Action.Content.PublishManual);
    if (caller === null) return denied;
    const publishable = await approvedProblem(caller.supabase, data.rowId);
    if (!publishable.ok) return publishable;
    const { error } = await caller.supabase.rpc("channel_row_publish_now", {
      p_row: data.rowId,
      p_expected_version: data.expectedVersion,
    });
    if (error) return fail(error);
    return { ok: true };
  });
