import { z } from "zod";
import { type InstagramConfig, instagramConfig } from "@/lib/shared/env.server";
import {
  type AdminClient,
  markConnectionLost,
  readConnectionSecret,
} from "@/lib/shared/jobs/connection-token.server";
import { logError } from "@/lib/shared/logger";
import {
  ContainerStatus,
  type PublishRequest,
  createCarouselContainer,
  createCarouselItems,
  getContainerStatus,
  getPermalink,
  getPublishingQuota,
  publishContainer,
  startPublication,
} from "@/lib/shared/social/instagram-publish.server";
import { PublishErrorCode } from "@/lib/shared/social/publish-codes";
import { UNREADABLE_REPLY } from "@/lib/shared/social/graph.server";
import { checkRequest, isVideo, needsPublishCopy } from "@/lib/shared/social/publishability";
import { ContentFormat, PublishAttemptStatus } from "@/lib/shared/enums";
import { serverStorage } from "@/lib/shared/storage/server-storage.server";
import type { ServerStorage } from "@/lib/shared/storage/types";
import { adminClient } from "@/lib/shared/supabase/admin.server";
import { isOlderThan, nowMs } from "@/lib/shared/dates";

const CLAIM_LIMIT = 3;
const LATE_HOURS = 6;
const SIGN_SECONDS = 900;
const STUCK_MS = 30 * 60 * 1000;
const BUDGET_MS = 8000;

const attemptSchema = z.object({
  id: z.string().uuid(),
  no: z.number().int(),
  status: z.string(),
  container_id: z.string().nullable(),
  created_at: z.string(),
  child_container_ids: z.array(z.string()).nullable(),
});

const itemSchema = z.object({
  row_id: z.string().uuid(),
  brand_id: z.string().uuid(),
  channel_id: z.string().uuid(),
  item_id: z.string().uuid(),
  format: z.string(),
  caption: z.string(),
  external_account_id: z.string(),
  attempt: attemptSchema,
  media: z.array(
    z.object({
      media_version_id: z.string().uuid(),
      position: z.number().int(),
      mime_type: z.string(),
      storage_key: z.string(),
      size_bytes: z.number().nullable(),
      width: z.number().nullable(),
      height: z.number().nullable(),
      duration_ms: z.number().nullable(),
      publish_key: z.string().nullable(),
      publish_bytes: z.number().int(),
      available: z.boolean(),
    }),
  ),
});

const workSchema = z.object({ claimed: z.array(itemSchema), inflight: z.array(itemSchema) });

type WorkItem = z.infer<typeof itemSchema>;

type Context = { admin: AdminClient; config: InstagramConfig; storage: ServerStorage };

export type PublishDueResult = {
  ok: boolean;
  skipped: boolean;
  started: number;
  published: number;
  failed: number;
  waiting: number;
};

type Failure = { code: PublishErrorCode; provider: string; transient: boolean };

const Outcome = {
  Started: "started",
  Published: "published",
  Failed: "failed",
  Waiting: "waiting",
  Unreadable: "unreadable",
} as const;
type Outcome = (typeof Outcome)[keyof typeof Outcome];

type RpcReply = { error: { code?: string } | null };

const checked = (reply: RpcReply, step: string): boolean => {
  if (reply.error === null) return true;
  logError(`publish due: ${step} failed`, reply.error.code ?? "unknown");
  return false;
};

const markFailed = async (
  context: Context,
  item: WorkItem,
  failure: Pick<Failure, "code" | "provider">,
  uncertain = false,
): Promise<Outcome> => {
  const reply = await context.admin.rpc("publish_row_failed", {
    p_attempt: item.attempt.id,
    p_code: failure.code,
    p_provider: failure.provider,
    p_uncertain: uncertain,
  });
  checked(reply, "mark failed");
  return Outcome.Failed;
};

const release = async (context: Context, item: WorkItem, code: PublishErrorCode) => {
  checked(
    await context.admin.rpc("publish_row_release", { p_attempt: item.attempt.id, p_code: code }),
    "release",
  );
  return Outcome.Waiting;
};

const isStuck = (item: WorkItem): boolean => isOlderThan(item.attempt.created_at, STUCK_MS);

const handleFailure = async (
  context: Context,
  item: WorkItem,
  failure: Failure,
): Promise<Outcome> => {
  if (failure.code === PublishErrorCode.ConnectionExpired) {
    await markConnectionLost(context.admin, item.channel_id);
    return markFailed(context, item, failure);
  }
  if (failure.code === PublishErrorCode.LimitReached) {
    return release(context, item, PublishErrorCode.LimitReached);
  }
  if (!failure.transient) return markFailed(context, item, failure);
  if (isStuck(item)) {
    return markFailed(context, item, { code: PublishErrorCode.Stuck, provider: failure.provider });
  }
  return Outcome.Waiting;
};

const withoutSecret = (
  context: Context,
  item: WorkItem,
  code: PublishErrorCode,
): Promise<Outcome> =>
  code === PublishErrorCode.Unavailable && !isStuck(item)
    ? Promise.resolve(Outcome.Unreadable)
    : markFailed(context, item, { code, provider: "secret" });

type MediaEntry = WorkItem["media"][number];

const factsOf = (entry: MediaEntry) => ({
  mimeType: entry.mime_type,
  sizeBytes: entry.size_bytes,
  width: entry.width,
  height: entry.height,
  durationMs: entry.duration_ms,
  publishBytes: entry.publish_key === null ? 0 : entry.publish_bytes,
  available: entry.available,
});

const sourceKey = (entry: MediaEntry): string =>
  needsPublishCopy(factsOf(entry)) && entry.publish_key !== null
    ? entry.publish_key
    : entry.storage_key;

const orderedMedia = (item: WorkItem): MediaEntry[] =>
  [...item.media].sort((left, right) => left.position - right.position);

const saveContainer = async (
  context: Context,
  item: WorkItem,
  containerId: string,
): Promise<Outcome> => {
  const saved = await context.admin.rpc("publish_attempt_set", {
    p_attempt: item.attempt.id,
    p_status: PublishAttemptStatus.ContainerCreated,
    p_container: containerId,
    p_error: null,
    p_provider: null,
  });
  return checked(saved, "save container") ? Outcome.Started : Outcome.Waiting;
};

const needsChildWait = (request: PublishRequest): boolean =>
  request.format === ContentFormat.Carousel && request.media.some(isVideo);

const startCarouselChildren = async (
  context: Context,
  item: WorkItem,
  token: string,
  accountId: string,
  request: PublishRequest,
): Promise<Outcome> => {
  const created = await createCarouselItems(token, accountId, request.media);
  if (!created.ok) return handleFailure(context, item, created);
  const saved = await context.admin.rpc("publish_attempt_children", {
    p_attempt: item.attempt.id,
    p_children: created.data.ids,
  });
  return checked(saved, "save carousel items") ? Outcome.Started : Outcome.Waiting;
};

const childrenState = async (token: string, children: string[]) => {
  for (const id of children) {
    const status = await getContainerStatus(token, id);
    if (!status.ok) return status;
    if (status.data.status !== ContainerStatus.Finished) return status;
  }
  return { ok: true as const, data: { status: ContainerStatus.Finished as string } };
};

const joinCarousel = async (
  context: Context,
  item: WorkItem,
  children: string[],
): Promise<Outcome> => {
  const secret = await readConnectionSecret(context.admin, context.config, item.channel_id);
  if (!secret.ok) return withoutSecret(context, item, secret.code);
  const { token, accountId } = secret.secret;

  const state = await childrenState(token, children);
  if (!state.ok) return handleFailure(context, item, state);
  if (state.data.status === ContainerStatus.InProgress) {
    return isStuck(item)
      ? markFailed(context, item, { code: PublishErrorCode.Stuck, provider: "in_progress" })
      : Outcome.Waiting;
  }
  if (state.data.status !== ContainerStatus.Finished) {
    return markFailed(context, item, {
      code: PublishErrorCode.MediaNotReady,
      provider: state.data.status,
    });
  }
  const created = await createCarouselContainer(token, accountId, children, item.caption);
  if (!created.ok) return handleFailure(context, item, created);
  return saveContainer(context, item, created.data.id);
};

const begin = async (context: Context, item: WorkItem): Promise<Outcome> => {
  const secret = await readConnectionSecret(context.admin, context.config, item.channel_id);
  if (!secret.ok) return withoutSecret(context, item, secret.code);
  const { token, accountId } = secret.secret;

  const ordered = orderedMedia(item);
  const signed = await context.storage.signUrls(ordered.map(sourceKey), SIGN_SECONDS);
  const media = ordered.map((entry) => ({
    mimeType: entry.mime_type,
    url: signed.get(sourceKey(entry)) ?? "",
  }));
  const request = { format: item.format, caption: item.caption, media };
  const check = checkRequest({
    format: item.format,
    caption: item.caption,
    media: ordered.map(factsOf),
  });
  if (!check.ok) return markFailed(context, item, { code: check.code, provider: "preflight" });
  if (media.some((entry) => entry.url === "")) {
    return markFailed(context, item, {
      code: PublishErrorCode.MediaNotReady,
      provider: "preflight",
    });
  }

  const quota = await getPublishingQuota(token, accountId);
  if (quota.ok && quota.data.total !== null && quota.data.used >= quota.data.total) {
    return release(context, item, PublishErrorCode.LimitReached);
  }

  if (needsChildWait(request)) {
    return startCarouselChildren(context, item, token, accountId, request);
  }
  const created = await startPublication(token, accountId, request);
  if (!created.ok) return handleFailure(context, item, created);
  return saveContainer(context, item, created.data.id);
};

const mayHaveGoneOut = (failure: Failure): boolean =>
  failure.transient || failure.provider === UNREADABLE_REPLY;

const finish = async (context: Context, item: WorkItem, containerId: string): Promise<Outcome> => {
  const secret = await readConnectionSecret(context.admin, context.config, item.channel_id);
  if (!secret.ok) return withoutSecret(context, item, secret.code);
  const { token, accountId } = secret.secret;

  const status = await getContainerStatus(token, containerId);
  if (!status.ok) return handleFailure(context, item, status);
  if (status.data.status === ContainerStatus.InProgress) {
    return isStuck(item)
      ? markFailed(context, item, { code: PublishErrorCode.Stuck, provider: "in_progress" })
      : Outcome.Waiting;
  }
  if (status.data.status === ContainerStatus.Published) {
    return markFailed(
      context,
      item,
      { code: PublishErrorCode.Uncertain, provider: "published" },
      true,
    );
  }
  if (status.data.status !== ContainerStatus.Finished) {
    return markFailed(context, item, {
      code: PublishErrorCode.MediaNotReady,
      provider: status.data.status,
    });
  }

  const published = await publishContainer(token, accountId, containerId);
  if (!published.ok && mayHaveGoneOut(published)) {
    const unknown = { code: PublishErrorCode.Uncertain, provider: published.provider };
    return markFailed(context, item, unknown, true);
  }
  if (!published.ok) return handleFailure(context, item, published);
  const link = await getPermalink(token, published.data.id);
  const completed = await context.admin.rpc("publish_row_complete", {
    p_attempt: item.attempt.id,
    p_media_id: published.data.id,
    p_permalink: link.ok ? link.data.permalink : "",
  });
  return checked(completed, "complete") ? Outcome.Published : Outcome.Failed;
};

const releaseUnstarted = async (context: Context, item: WorkItem): Promise<void> => {
  checked(
    await context.admin.rpc("publish_row_release", { p_attempt: item.attempt.id, p_code: "" }),
    "release unstarted",
  );
};

const yieldAttempt = async (context: Context, item: WorkItem): Promise<void> => {
  checked(
    await context.admin.rpc("publish_attempt_yield", { p_attempt: item.attempt.id }),
    "yield",
  );
};

const staysOpen = (outcome: Outcome): boolean =>
  outcome === Outcome.Started || outcome === Outcome.Waiting || outcome === Outcome.Unreadable;

const advance = (context: Context, item: WorkItem): Promise<Outcome> => {
  const { container_id: container, child_container_ids: children } = item.attempt;
  if (container !== null) return finish(context, item, container);
  return children === null ? begin(context, item) : joinCarousel(context, item, children);
};

export const runPublishDue = async (
  connect: () => AdminClient = adminClient,
): Promise<PublishDueResult> => {
  const result: PublishDueResult = {
    ok: true,
    skipped: false,
    started: 0,
    published: 0,
    failed: 0,
    waiting: 0,
  };
  const config = instagramConfig();
  const storage = serverStorage();
  if (config === null || storage === null) return { ...result, skipped: true };

  const admin = connect();
  const { data, error } = await admin.rpc("publish_work", {
    p_limit: CLAIM_LIMIT,
    p_late_hours: LATE_HOURS,
  });
  const work = workSchema.safeParse(data);
  if (error || !work.success) {
    logError("publish due: could not read the work list", error?.code ?? "invalid_output");
    return { ...result, ok: false };
  }

  const context: Context = { admin, config, storage };
  const startedAt = nowMs();
  const unstarted = new Set(work.data.claimed.map((item) => item.attempt.id));
  for (const item of [...work.data.inflight, ...work.data.claimed]) {
    const outOfTime = nowMs() - startedAt > BUDGET_MS;
    if (outOfTime && unstarted.has(item.attempt.id)) await releaseUnstarted(context, item);
    if (outOfTime && !unstarted.has(item.attempt.id)) await yieldAttempt(context, item);
    if (outOfTime) continue;
    const outcome = await advance(context, item);
    if (staysOpen(outcome)) await yieldAttempt(context, item);
    if (outcome === Outcome.Started) result.started += 1;
    if (outcome === Outcome.Published) result.published += 1;
    if (outcome === Outcome.Failed) result.failed += 1;
    if (outcome === Outcome.Waiting) result.waiting += 1;
    if (outcome === Outcome.Unreadable) result.ok = false;
  }
  return result;
};
