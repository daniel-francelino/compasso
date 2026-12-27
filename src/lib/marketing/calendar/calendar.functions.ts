import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import {
  calendarRequestSchema,
  deadlineSchema,
  rescheduleSchema,
} from "@/lib/marketing/calendar/schemas";
import { Action } from "@/lib/shared/auth/actions";
import { requireActionServer } from "@/lib/shared/auth/server-guards.server";
import type { CalendarEntry, CalendarPublication } from "@/lib/shared/calendar/types";
import {
  CalendarEntryKind,
  CalendarEventType,
  CalendarNoteRepeat,
  ContentFormat,
  EditorialStatus,
  Platform,
  PublicationStatus,
  AutoPublishState,
  PublishMode,
  PublishedVia,
} from "@/lib/shared/enums";
import { type Result, denied, fail, parseOutput } from "@/lib/shared/server-utils";

const commonShape = {
  item_id: z.string().uuid().nullable().optional(),
  title: z.string(),
  brand_id: z.string().uuid(),
  brand_name: z.string(),
  brand_timezone: z.string(),
  item_version: z.number().int().nullable().optional(),
  assignee_name: z.string().nullable().optional(),
  channel_archived: z.boolean().optional(),
  publish_mode: z.nativeEnum(PublishMode).nullable().optional(),
  auto_publish_state: z.nativeEnum(AutoPublishState).nullable().optional(),
  published_via: z.nativeEnum(PublishedVia).nullable().optional(),
  published_url: z.string().nullable().optional(),
  last_error_code: z.string().nullable().optional(),
  connected: z.boolean().optional(),
  approved: z.boolean().optional(),
};

const entrySchema = z.object({
  ...commonShape,
  kind: z.nativeEnum(CalendarEntryKind),
  channel_row_id: z.string().uuid().nullable().optional(),
  note_id: z.string().uuid().nullable().optional(),
  description: z.string().nullable().optional(),
  repeat: z.nativeEnum(CalendarNoteRepeat).nullable().optional(),
  converted_item_id: z.string().uuid().nullable().optional(),
  event_type: z.nativeEnum(CalendarEventType).nullable().optional(),
  all_day: z.boolean().optional(),
  end_date: z.string().nullable().optional(),
  starts_at: z.string().nullable().optional(),
  ends_at: z.string().nullable().optional(),
  timezone: z.string().nullable().optional(),
  location: z.string().nullable().optional(),
  client_visible: z.boolean().optional(),
  internal_notes: z.string().nullable().optional(),
  request_id: z.string().uuid().nullable().optional(),
  channel_id: z.string().uuid().nullable().optional(),
  platform: z.nativeEnum(Platform).nullable().optional(),
  profile_name: z.string().nullable().optional(),
  format: z.nativeEnum(ContentFormat).nullable().optional(),
  editorial_status: z.nativeEnum(EditorialStatus).nullable().optional(),
  publication_status: z.nativeEnum(PublicationStatus).nullable().optional(),
  planned_timezone: z.string().nullable().optional(),
  at: z.string().nullable().optional(),
  date: z.string().nullable().optional(),
  version: z.number().int().nullable().optional(),
});

const listSchema = z.object({
  entries: z.array(entrySchema),
  truncated: z.boolean(),
});

const rescheduledSchema = z.object({
  id: z.string().uuid(),
  version: z.number().int(),
  resubmitted: z.boolean(),
});

const deadlineSavedSchema = z.object({ id: z.string().uuid(), version: z.number().int() });

export type CalendarData = {
  entries: CalendarEntry[];
  truncated: boolean;
};

const toPublication = (row: z.infer<typeof entrySchema>): CalendarPublication | null =>
  row.publication_status === null ||
  row.publication_status === undefined ||
  row.publish_mode === null ||
  row.publish_mode === undefined
    ? null
    : {
        publicationStatus: row.publication_status,
        publishedVia: row.published_via ?? null,
        mode: row.publish_mode,
        state: row.auto_publish_state ?? null,
        lastErrorCode: row.last_error_code ?? null,
        connected: row.connected ?? false,
        approved: row.approved ?? false,
        publishedUrl: row.published_url ?? null,
      };

const toEntry = (row: z.infer<typeof entrySchema>): CalendarEntry => ({
  kind: row.kind,
  itemId: row.item_id ?? null,
  channelRowId: row.channel_row_id ?? null,
  noteId: row.note_id ?? null,
  description: row.description ?? null,
  repeat: row.repeat ?? null,
  convertedItemId: row.converted_item_id ?? null,
  eventType: row.event_type ?? null,
  allDay: row.all_day ?? true,
  endDate: row.end_date ?? null,
  startsAt: row.starts_at ?? null,
  endsAt: row.ends_at ?? null,
  timezone: row.timezone ?? null,
  location: row.location ?? null,
  clientVisible: row.client_visible ?? false,
  internalNotes: row.internal_notes ?? null,
  noteVersion:
    row.kind === CalendarEntryKind.Idea ||
    row.kind === CalendarEntryKind.Date ||
    row.kind === CalendarEntryKind.Event
      ? (row.version ?? null)
      : null,
  requestId: row.request_id ?? null,
  title: row.title,
  brandId: row.brand_id,
  brandName: row.brand_name,
  brandTimezone: row.brand_timezone,
  channelId: row.channel_id ?? null,
  platform: row.platform ?? null,
  profileName: row.profile_name ?? null,
  format: row.format ?? null,
  editorialStatus: row.editorial_status ?? null,
  publicationStatus: row.publication_status ?? null,
  plannedTimezone: row.planned_timezone ?? null,
  at: row.at ?? null,
  date: row.date ?? null,
  version: row.version ?? null,
  itemVersion: row.item_version ?? null,
  assigneeName: row.assignee_name ?? null,
  channelArchived: row.channel_archived ?? false,
  publication: toPublication(row),
});

export const listCalendarEntries = createServerFn({ method: "GET" })
  .validator(calendarRequestSchema)
  .handler(async ({ data }): Promise<Result<CalendarData>> => {
    const caller = await requireActionServer(Action.Calendar.View);
    if (caller === null) return denied;
    const { data: row, error } = await caller.supabase.rpc("list_calendar_entries", {
      p_from: data.from,
      p_to: data.to,
      ...(data.brandId ? { p_brands: [data.brandId] } : {}),
      ...(data.channelId ? { p_channels: [data.channelId] } : {}),
      ...(data.ownerId ? { p_assignee: data.ownerId } : {}),
      ...(data.editorial ? { p_editorial: [data.editorial] } : {}),
      ...(data.publication ? { p_publication: [data.publication] } : {}),
      ...(data.notes ? { p_notes: data.notes } : {}),
    });
    if (error) return fail(error);
    const parsed = parseOutput(listSchema, row);
    if (!parsed.ok) return parsed;
    return {
      ok: true,
      entries: parsed.entries.map(toEntry),
      truncated: parsed.truncated,
    };
  });

export const getCalendarZone = createServerFn({ method: "GET" }).handler(
  async (): Promise<Result<{ timezone: string }>> => {
    const caller = await requireActionServer(Action.Calendar.View);
    if (caller === null) return denied;
    const { data, error } = await caller.supabase
      .from("organizations")
      .select("default_timezone")
      .limit(1)
      .single();
    if (error) return fail(error);
    return { ok: true, timezone: data.default_timezone };
  },
);

export const rescheduleChannel = createServerFn({ method: "POST" })
  .validator(rescheduleSchema)
  .handler(async ({ data }): Promise<Result<{ version: number; resubmitted: boolean }>> => {
    const caller = await requireActionServer(Action.Calendar.Manage);
    if (caller === null) return denied;
    const { data: row, error } = await caller.supabase.rpc("reschedule_channel", {
      p_channel_row: data.channelRowId,
      p_planned_at: data.plannedAt,
      p_timezone: data.timezone,
      p_expected_version: data.expectedVersion,
    });
    if (error) return fail(error);
    const parsed = parseOutput(rescheduledSchema, row);
    if (!parsed.ok) return parsed;
    return { ok: true, version: parsed.version, resubmitted: parsed.resubmitted };
  });

export const rescheduleProductionDeadline = createServerFn({ method: "POST" })
  .validator(deadlineSchema)
  .handler(async ({ data }): Promise<Result<{ version: number }>> => {
    const caller = await requireActionServer(Action.Calendar.Manage);
    if (caller === null) return denied;
    const { data: row, error } = await caller.supabase.rpc("reschedule_production_deadline", {
      p_item: data.itemId,
      p_date: data.date,
      p_expected_version: data.expectedVersion,
    });
    if (error) return fail(error);
    const parsed = parseOutput(deadlineSavedSchema, row);
    return parsed.ok ? { ok: true, version: parsed.version } : parsed;
  });
