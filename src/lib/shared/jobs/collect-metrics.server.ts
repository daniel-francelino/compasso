import { z } from "zod";
import { type InstagramConfig, instagramConfig } from "@/lib/shared/env.server";
import {
  type AdminClient,
  type ConnectionSecret,
  dropUndecryptable,
  markConnectionLost,
  readConnectionSecret,
} from "@/lib/shared/jobs/connection-token.server";
import { logError } from "@/lib/shared/logger";
import { MetricKey, MetricsCollectionError, PostAgeBucket } from "@/lib/shared/enums";
import {
  type Asked,
  type IndexedMedia,
  fetchAccountDay,
  fetchAudience,
  fetchMediaList,
  fetchPostMetrics,
  fetchStories,
  fetchStoryMetrics,
} from "@/lib/shared/social/instagram-insights.server";
import { getProfile } from "@/lib/shared/social/instagram.server";
import type { MetaFailure } from "@/lib/shared/social/graph.server";
import { PublishErrorCode } from "@/lib/shared/social/publish-codes";
import { adminClient } from "@/lib/shared/supabase/admin.server";
import {
  DAY_MS,
  addDaysToDate,
  eachDate,
  isOlderThan,
  daysBetweenDates,
  nowDate,
  nowMs,
  plusMs,
  toMs,
  todayInZone,
} from "@/lib/shared/dates";

const COLLECT_INTERVAL_MS = 60 * 60 * 1000;
const BACKFILL_DAYS = 30;
const HISTORY_DAYS = 90;
const REFETCH_DAYS = 3;
const POSTS_PER_RUN = 200;
const AUDIENCE_EVERY_DAYS = 7;
const AUDIENCE_MIN_FOLLOWERS = 100;
const BUDGET_MS = 8000;
const OBJECT_GONE_PREFIX = "100/33";

const targetsSchema = z.array(
  z.object({
    channel_id: z.string().uuid(),
    brand_id: z.string().uuid(),
    last_metrics_at: z.string().nullable(),
    timezone: z.string(),
  }),
);

const dueSchema = z.array(
  z.object({
    external_media_id: z.string(),
    bucket: z.string(),
  }),
);

type Target = z.infer<typeof targetsSchema>[number];

export type CollectResult = {
  ok: boolean;
  skipped: boolean;
  channels: number;
  days: number;
  posts: number;
  failed: number;
};

type Run = {
  admin: AdminClient;
  config: InstagramConfig;
  deadline: number;
  result: CollectResult;
};

type Outcome = {
  complete: boolean;
  lost: boolean;
  problem: MetricsCollectionError | null;
  refused: Set<MetricKey>;
};

const emptyOutcome = (): Outcome => ({
  complete: true,
  lost: false,
  problem: null,
  refused: new Set(),
});

const recordFailure = (outcome: Outcome, failure: MetaFailure): Outcome => {
  outcome.complete = false;
  outcome.lost = failure.code === PublishErrorCode.ConnectionExpired;
  outcome.problem = failure.accessDenied
    ? MetricsCollectionError.Denied
    : MetricsCollectionError.Unavailable;
  return outcome;
};

const stored = (run: Run, reply: { error: { code?: string } | null }, step: string): boolean => {
  if (reply.error === null) return true;
  logError(`collect metrics: ${step} failed`, reply.error.code ?? "unknown");
  run.result.ok = false;
  return false;
};

const kept = (
  run: Run,
  outcome: Outcome,
  reply: { error: { code?: string } | null },
  step: string,
): boolean => {
  if (stored(run, reply, step)) return true;
  outcome.complete = false;
  outcome.problem = MetricsCollectionError.Storage;
  return false;
};

const isDue = (target: Target): boolean =>
  target.last_metrics_at === null || isOlderThan(target.last_metrics_at, COLLECT_INTERVAL_MS);

const lastStoredDay = async (admin: AdminClient, channelId: string): Promise<string | null> => {
  const { data } = await admin
    .from("channel_metric_daily")
    .select("day")
    .eq("channel_id", channelId)
    .neq("metric", MetricKey.FollowersTotal)
    .order("day", { ascending: false })
    .limit(1);
  return data?.[0]?.day ?? null;
};

const lastAudienceDay = async (admin: AdminClient, channelId: string): Promise<string | null> => {
  const { data } = await admin
    .from("channel_audience_snapshot")
    .select("captured_on")
    .eq("channel_id", channelId)
    .order("captured_on", { ascending: false })
    .limit(1);
  return data?.[0]?.captured_on ?? null;
};

const daysToFetch = (last: string | null, today: string): string[] => {
  const yesterday = addDaysToDate(today, -1);
  const oldest = addDaysToDate(today, -HISTORY_DAYS);
  const next = last === null ? addDaysToDate(today, -BACKFILL_DAYS) : addDaysToDate(last, 1);
  const missing = eachDate(next < oldest ? oldest : next, yesterday);
  const revised = eachDate(addDaysToDate(today, -REFETCH_DAYS), yesterday);
  return [...new Set([...missing, ...revised])].sort();
};

const collectDays = async (
  run: Run,
  secret: ConnectionSecret,
  zone: string,
  today: string,
): Promise<Outcome> => {
  const outcome = emptyOutcome();
  const days = daysToFetch(await lastStoredDay(run.admin, secret.channelId), today);
  for (const day of days) {
    if (nowMs() > run.deadline) return { ...outcome, complete: false };
    const rows = await fetchAccountDay(secret.token, secret.accountId, day, zone, [
      ...outcome.refused,
    ]);
    if (!rows.ok) return recordFailure(outcome, rows);
    for (const metric of rows.data.refused) outcome.refused.add(metric);
    if (rows.data.values.length === 0) continue;
    const reply = await run.admin.rpc("metrics_store_daily", {
      p_channel: secret.channelId,
      p_rows: rows.data.values,
    });
    if (!kept(run, outcome, reply, "store day")) return outcome;
    run.result.days += 1;
  }
  return outcome;
};

const indexMedia = async (
  run: Run,
  secret: ConnectionSecret,
  outcome: Outcome,
  media: IndexedMedia[],
): Promise<boolean> => {
  const reply = await run.admin.rpc("metrics_store_media", {
    p_channel: secret.channelId,
    p_rows: media.map((item) => ({
      external_media_id: item.externalMediaId,
      permalink: item.permalink ?? "",
      media_type: item.mediaType,
      product_type: item.productType ?? "",
      posted_at: item.postedAt,
      caption_excerpt: item.captionExcerpt ?? "",
    })),
  });
  return kept(run, outcome, reply, "store media");
};

const storeMediaList = async (run: Run, secret: ConnectionSecret): Promise<Outcome> => {
  const outcome = emptyOutcome();
  const since = plusMs(nowDate(), -HISTORY_DAYS * DAY_MS);
  const list = await fetchMediaList(secret.token, secret.accountId, since);
  if (!list.ok) return recordFailure(outcome, list);
  await indexMedia(run, secret, outcome, list.data);
  return outcome;
};

const storePost = async (
  run: Run,
  secret: ConnectionSecret,
  entry: z.infer<typeof dueSchema>[number],
  outcome: Outcome,
  metrics: Record<string, number>,
): Promise<boolean> => {
  const reply = await run.admin.rpc("metrics_store_post", {
    p_channel: secret.channelId,
    p_external: entry.external_media_id,
    p_bucket: entry.bucket,
    p_metrics: metrics,
  });
  if (!kept(run, outcome, reply, "store post")) return false;
  run.result.posts += 1;
  return true;
};

const keepPost = async (
  run: Run,
  secret: ConnectionSecret,
  entry: z.infer<typeof dueSchema>[number],
  outcome: Outcome,
  asked: Asked<Record<string, number>>,
): Promise<boolean> => {
  for (const metric of asked.refused) outcome.refused.add(metric);
  const nothing = Object.keys(asked.values).length === 0;
  if (nothing && asked.refused.length === 0) return true;
  return storePost(run, secret, entry, outcome, asked.values);
};

const collectPost = async (
  run: Run,
  secret: ConnectionSecret,
  entry: z.infer<typeof dueSchema>[number],
  outcome: Outcome,
): Promise<boolean> => {
  const metrics = await fetchPostMetrics(secret.token, entry.external_media_id);
  if (metrics.ok) return keepPost(run, secret, entry, outcome, metrics.data);
  if (metrics.provider.startsWith(OBJECT_GONE_PREFIX))
    return storePost(run, secret, entry, outcome, {});
  if (metrics.accessDenied) {
    outcome.problem = MetricsCollectionError.Denied;
    return true;
  }
  recordFailure(outcome, metrics);
  return false;
};

const collectStory = async (
  run: Run,
  secret: ConnectionSecret,
  story: IndexedMedia,
  outcome: Outcome,
): Promise<boolean> => {
  const metrics = await fetchStoryMetrics(secret.token, story.externalMediaId);
  const entry = { external_media_id: story.externalMediaId, bucket: PostAgeBucket.StoryFinal };
  if (metrics.ok) return keepPost(run, secret, entry, outcome, metrics.data);
  if (metrics.provider.startsWith(OBJECT_GONE_PREFIX)) return true;
  if (metrics.accessDenied) {
    outcome.problem = MetricsCollectionError.Denied;
    return true;
  }
  recordFailure(outcome, metrics);
  return false;
};

const collectStories = async (run: Run, secret: ConnectionSecret): Promise<Outcome> => {
  const outcome = emptyOutcome();
  const stories = await fetchStories(secret.token, secret.accountId);
  if (!stories.ok) return recordFailure(outcome, stories);
  if (stories.data.length === 0) return outcome;
  if (!(await indexMedia(run, secret, outcome, stories.data))) return outcome;
  const oldestFirst = [...stories.data].sort((a, b) => toMs(a.postedAt) - toMs(b.postedAt));
  for (const story of oldestFirst) {
    if (nowMs() > run.deadline) return { ...outcome, complete: false };
    if (!(await collectStory(run, secret, story, outcome))) return { ...outcome, complete: false };
  }
  return outcome;
};

const collectPosts = async (run: Run, secret: ConnectionSecret): Promise<Outcome> => {
  const listed = await storeMediaList(run, secret);
  if (!listed.complete) return listed;
  const reply = await run.admin.rpc("metrics_media_due", {
    p_channel: secret.channelId,
    p_limit: POSTS_PER_RUN,
  });
  const due = dueSchema.safeParse(reply.data);
  if (!kept(run, listed, reply, "list due posts") || !due.success) {
    return { ...listed, complete: false };
  }
  for (const entry of due.data) {
    if (nowMs() > run.deadline) return { ...listed, complete: false };
    if (!(await collectPost(run, secret, entry, listed))) return { ...listed, complete: false };
  }
  return listed;
};

const collectAudience = async (
  run: Run,
  secret: ConnectionSecret,
  today: string,
  followers: number | null,
): Promise<Outcome> => {
  const outcome = emptyOutcome();
  if (followers === null || followers < AUDIENCE_MIN_FOLLOWERS) return outcome;
  const last = await lastAudienceDay(run.admin, secret.channelId);
  if (last !== null && daysBetweenDates(last, today) < AUDIENCE_EVERY_DAYS) return outcome;
  const audience = await fetchAudience(secret.token, secret.accountId);
  if (!audience.ok) return outcome;
  const reply = await run.admin.rpc("metrics_store_audience", {
    p_channel: secret.channelId,
    p_on: today,
    p_rows: audience.data,
  });
  kept(run, outcome, reply, "store audience");
  return outcome;
};

const noteOf = (outcomes: Outcome[]): string | null => {
  const problems = outcomes.map((outcome) => outcome.problem);
  const problem = [
    MetricsCollectionError.Unavailable,
    MetricsCollectionError.Denied,
    MetricsCollectionError.Storage,
  ].find((kind) => problems.includes(kind));
  if (problem !== undefined) return problem;
  const refused = [...new Set(outcomes.flatMap((outcome) => [...outcome.refused]))].sort();
  return refused.length > 0 ? `${MetricsCollectionError.Refused}:${refused.join(",")}` : null;
};

const note = async (run: Run, channelId: string, error: string | null): Promise<void> => {
  const reply = await run.admin.rpc("metrics_collection_note", {
    p_channel: channelId,
    p_error: error,
  });
  stored(run, reply, "record the problem");
};

const giveUp = async (run: Run, channelId: string, failure: MetaFailure): Promise<void> => {
  run.result.failed += 1;
  if (failure.code === PublishErrorCode.ConnectionExpired || failure.accessDenied) {
    await markConnectionLost(run.admin, channelId);
    return;
  }
  await note(run, channelId, MetricsCollectionError.Unavailable);
};

const loseConnection = async (run: Run, channelId: string): Promise<void> => {
  run.result.failed += 1;
  await markConnectionLost(run.admin, channelId);
};

const collectChannel = async (run: Run, target: Target): Promise<void> => {
  const claim = await run.admin.rpc("metrics_collection_attempted", {
    p_channel: target.channel_id,
  });
  if (!stored(run, claim, "claim the channel") || claim.data !== true) return;
  run.result.channels += 1;
  const secret = await readConnectionSecret(run.admin, run.config, target.channel_id);
  if (!secret.ok) {
    await dropUndecryptable(run.admin, target.channel_id, secret.code);
    run.result.failed += 1;
    return;
  }

  const today = todayInZone(target.timezone);
  const profile = await getProfile(secret.secret.token, secret.secret.accountId);
  if (!profile.ok) return giveUp(run, target.channel_id, profile);
  const followers = profile.data.followersCount;
  const counted = emptyOutcome();
  if (followers !== null) {
    const reply = await run.admin.rpc("metrics_store_daily", {
      p_channel: target.channel_id,
      p_rows: [{ day: today, metric: MetricKey.FollowersTotal, value: followers }],
    });
    kept(run, counted, reply, "store followers");
  }

  const stories = await collectStories(run, secret.secret);
  if (stories.lost) return loseConnection(run, target.channel_id);
  const days = await collectDays(run, secret.secret, target.timezone, today);
  const posts = days.problem === null ? await collectPosts(run, secret.secret) : emptyOutcome();
  if (days.lost || posts.lost) return loseConnection(run, target.channel_id);
  const audience =
    days.problem === null
      ? await collectAudience(run, secret.secret, today, followers)
      : emptyOutcome();
  const outcomes = [counted, stories, days, posts, audience];
  if (outcomes.some((outcome) => outcome.problem !== null)) run.result.failed += 1;
  await note(run, target.channel_id, noteOf(outcomes));
  if (outcomes.some((outcome) => !outcome.complete)) return;
  const done = await run.admin.rpc("metrics_collection_done", {
    p_channel: target.channel_id,
    p_followers: followers,
  });
  if (stored(run, done, "mark as collected")) return;
  await note(run, target.channel_id, MetricsCollectionError.Storage);
};

export const runCollectMetrics = async (
  connect: () => AdminClient = adminClient,
): Promise<CollectResult> => {
  const result: CollectResult = {
    ok: true,
    skipped: false,
    channels: 0,
    days: 0,
    posts: 0,
    failed: 0,
  };
  const config = instagramConfig();
  if (config === null) return { ...result, skipped: true };
  const admin = connect();
  const { data, error } = await admin.rpc("metrics_collect_targets");
  const targets = targetsSchema.safeParse(data);
  if (error || !targets.success) {
    logError("collect metrics: could not list the channels", error?.code ?? "invalid_output");
    return { ...result, ok: false };
  }
  const run: Run = { admin, config, deadline: nowMs() + BUDGET_MS, result };
  for (const target of targets.data.filter(isDue)) {
    if (nowMs() > run.deadline) break;
    await collectChannel(run, target);
  }
  return result;
};
