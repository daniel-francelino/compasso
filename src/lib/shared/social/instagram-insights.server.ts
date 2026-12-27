import { z } from "zod";
import { MetricKey } from "@/lib/shared/enums";
import {
  GRAPH_BASE,
  type MetaFailure,
  type MetaResult,
  graphGet,
  isTooFewViewers,
} from "@/lib/shared/social/graph.server";
import { PublishErrorCode } from "@/lib/shared/social/publish-codes";
import { addDaysToDate, dayStartSeconds, toMs } from "@/lib/shared/dates";

const CAPTION_EXCERPT_LENGTH = 200;
const MEDIA_PAGE_SIZE = 50;
const MEDIA_MAX_PAGES = 20;

export const ACCOUNT_METRICS: Record<string, MetricKey> = {
  reach: MetricKey.Reach,
  views: MetricKey.Views,
  profile_views: MetricKey.ProfileViews,
  accounts_engaged: MetricKey.AccountsEngaged,
  total_interactions: MetricKey.Interactions,
  likes: MetricKey.Likes,
  comments: MetricKey.Comments,
  saves: MetricKey.Saves,
  shares: MetricKey.Shares,
  profile_links_taps: MetricKey.ProfileLinkTaps,
};

export const POST_METRICS: Record<string, string> = {
  reach: "reach",
  views: "views",
  likes: "likes",
  comments: "comments",
  saved: "saves",
  shares: "shares",
  total_interactions: "interactions",
};

export const STORY_METRICS: Record<string, MetricKey> = {
  reach: MetricKey.Reach,
  views: MetricKey.Views,
  replies: MetricKey.Replies,
  shares: MetricKey.Shares,
  total_interactions: MetricKey.Interactions,
  navigation: MetricKey.Navigation,
  follows: MetricKey.Follows,
  profile_visits: MetricKey.ProfileViews,
};

const STORY_PRODUCT_TYPE = "STORY";
const MEDIA_FIELDS = "id,caption,media_type,media_product_type,permalink,timestamp";

const insightsSchema = z.object({
  data: z.array(
    z.object({
      name: z.string(),
      values: z.array(z.object({ value: z.unknown() })).optional(),
      total_value: z
        .object({
          value: z.number().optional(),
          breakdowns: z
            .array(
              z.object({
                results: z
                  .array(
                    z.object({
                      dimension_values: z.array(z.string()),
                      value: z.number(),
                    }),
                  )
                  .optional(),
              }),
            )
            .optional(),
        })
        .optional(),
    }),
  ),
});

const mediaListSchema = z.object({
  data: z.array(
    z.object({
      id: z.string().min(1),
      caption: z.string().optional(),
      media_type: z.string().optional(),
      media_product_type: z.string().optional(),
      permalink: z.string().optional(),
      timestamp: z.string().min(1),
    }),
  ),
  paging: z
    .object({
      next: z.string().optional(),
      cursors: z.object({ after: z.string().optional() }).optional(),
    })
    .optional(),
});

export type DailyRow = { day: string; metric: MetricKey; value: number };

export type IndexedMedia = {
  externalMediaId: string;
  permalink: string | null;
  mediaType: string;
  productType: string | null;
  postedAt: string;
  captionExcerpt: string | null;
};

export type AudienceRow = {
  dimension: string;
  breakdown: Record<string, number | Record<string, number>>;
};

type Insight = z.infer<typeof insightsSchema>["data"][number];

export type Asked<T> = { values: T; refused: MetricKey[] };

export const isRefusal = (failure: MetaFailure): boolean =>
  failure.code === PublishErrorCode.Rejected && !failure.accessDenied;

const askInsights = async (
  token: string,
  id: string,
  names: string[],
  params: Record<string, string>,
): Promise<MetaResult<{ items: Insight[]; refused: string[] }>> => {
  const ask = (metric: string) =>
    graphGet(`${GRAPH_BASE}/${id}/insights`, token, { ...params, metric }, insightsSchema);
  const together = await ask(names.join(","));
  if (together.ok) return { ok: true, data: { items: together.data.data, refused: [] } };
  if (!isRefusal(together) || isTooFewViewers(together)) return together;
  const items: Insight[] = [];
  const refused: string[] = [];
  for (const name of names) {
    const alone = await ask(name);
    if (alone.ok) items.push(...alone.data.data);
    if (alone.ok) continue;
    if (!isRefusal(alone) || isTooFewViewers(alone)) return alone;
    refused.push(name);
  }
  return { ok: true, data: { items, refused } };
};

const keysOf = (names: string[], keys: Record<string, string>): MetricKey[] =>
  Object.values(MetricKey).filter((key) => names.some((name) => keys[name] === key));

export const fetchAccountDay = async (
  token: string,
  accountId: string,
  day: string,
  timeZone: string,
  skip: MetricKey[] = [],
): Promise<MetaResult<Asked<DailyRow[]>>> => {
  const names = Object.entries(ACCOUNT_METRICS)
    .filter(([, key]) => !skip.includes(key))
    .map(([name]) => name);
  const result = await askInsights(token, accountId, names, {
    period: "day",
    metric_type: "total_value",
    since: String(dayStartSeconds(day, timeZone)),
    until: String(dayStartSeconds(addDaysToDate(day, 1), timeZone)),
  });
  if (!result.ok) return result;
  const rows: DailyRow[] = [];
  for (const item of result.data.items) {
    const metric = ACCOUNT_METRICS[item.name];
    const value = item.total_value?.value;
    if (metric !== undefined && value !== undefined) rows.push({ day, metric, value });
  }
  return {
    ok: true,
    data: { values: rows, refused: keysOf(result.data.refused, ACCOUNT_METRICS) },
  };
};

const excerptOf = (caption: string): string =>
  Array.from(caption).slice(0, CAPTION_EXCERPT_LENGTH).join("");

const toIndexed = (item: z.infer<typeof mediaListSchema>["data"][number]): IndexedMedia => ({
  externalMediaId: item.id,
  permalink: item.permalink ?? null,
  mediaType: item.media_type ?? "UNKNOWN",
  productType: item.media_product_type ?? null,
  postedAt: item.timestamp,
  captionExcerpt: item.caption === undefined ? null : excerptOf(item.caption),
});

const fetchMediaPages = async (
  token: string,
  url: string,
  isPastRange: (oldest: string) => boolean,
): Promise<MetaResult<IndexedMedia[]>> => {
  const found: IndexedMedia[] = [];
  let after: string | undefined;
  for (let page = 0; page < MEDIA_MAX_PAGES; page += 1) {
    const result = await graphGet(
      url,
      token,
      {
        fields: MEDIA_FIELDS,
        limit: String(MEDIA_PAGE_SIZE),
        ...(after === undefined ? {} : { after }),
      },
      mediaListSchema,
    );
    if (!result.ok) return result;
    found.push(...result.data.data.map(toIndexed));
    const oldest = result.data.data.at(-1)?.timestamp;
    const { next, cursors } = result.data.paging ?? {};
    after = next === undefined ? undefined : cursors?.after;
    if (after === undefined || oldest === undefined || isPastRange(oldest)) break;
  }
  return { ok: true, data: found };
};

export const fetchMediaList = (
  token: string,
  accountId: string,
  since: Date,
): Promise<MetaResult<IndexedMedia[]>> =>
  fetchMediaPages(
    token,
    `${GRAPH_BASE}/${accountId}/media`,
    (oldest) => toMs(oldest) < toMs(since),
  );

export const fetchStories = async (
  token: string,
  accountId: string,
): Promise<MetaResult<IndexedMedia[]>> => {
  const result = await fetchMediaPages(token, `${GRAPH_BASE}/${accountId}/stories`, () => false);
  if (!result.ok) return result;
  return {
    ok: true,
    data: result.data.map((story) => ({ ...story, productType: STORY_PRODUCT_TYPE })),
  };
};

const mediaMetricsOf = (items: Insight[], keys: Record<string, string>): Record<string, number> => {
  const metrics: Record<string, number> = {};
  for (const item of items) {
    const key = keys[item.name];
    const value = item.values?.[0]?.value ?? item.total_value?.value;
    if (key !== undefined && typeof value === "number") metrics[key] = value;
  }
  return metrics;
};

const fetchMediaMetrics = async (
  token: string,
  mediaId: string,
  keys: Record<string, string>,
): Promise<MetaResult<Asked<Record<string, number>>>> => {
  const result = await askInsights(token, mediaId, Object.keys(keys), {});
  if (!result.ok) return result;
  return {
    ok: true,
    data: {
      values: mediaMetricsOf(result.data.items, keys),
      refused: keysOf(result.data.refused, keys),
    },
  };
};

export const fetchPostMetrics = (
  token: string,
  mediaId: string,
): Promise<MetaResult<Asked<Record<string, number>>>> =>
  fetchMediaMetrics(token, mediaId, POST_METRICS);

export const fetchStoryMetrics = async (
  token: string,
  mediaId: string,
): Promise<MetaResult<Asked<Record<string, number>>>> => {
  const result = await fetchMediaMetrics(token, mediaId, STORY_METRICS);
  if (result.ok || !isTooFewViewers(result)) return result;
  return { ok: true, data: { values: {}, refused: [] } };
};

const audienceBreakdown = async (
  token: string,
  accountId: string,
  breakdown: string,
): Promise<MetaResult<Record<string, number>>> => {
  const result = await graphGet(
    `${GRAPH_BASE}/${accountId}/insights`,
    token,
    {
      metric: "follower_demographics",
      period: "lifetime",
      metric_type: "total_value",
      breakdown,
    },
    insightsSchema,
  );
  if (!result.ok) return result;
  const found: Record<string, number> = {};
  const results = result.data.data[0]?.total_value?.breakdowns?.[0]?.results ?? [];
  for (const entry of results) found[entry.dimension_values.join("|")] = entry.value;
  return { ok: true, data: found };
};

export const fetchAudience = async (
  token: string,
  accountId: string,
): Promise<MetaResult<AudienceRow[]>> => {
  const country = await audienceBreakdown(token, accountId, "country");
  if (!country.ok) return country;
  const city = await audienceBreakdown(token, accountId, "city");
  const age = await audienceBreakdown(token, accountId, "age");
  const gender = await audienceBreakdown(token, accountId, "gender");
  const rows: AudienceRow[] = [{ dimension: "country", breakdown: country.data }];
  if (city.ok) rows.push({ dimension: "city", breakdown: city.data });
  if (age.ok && gender.ok) {
    rows.push({ dimension: "age_gender", breakdown: { age: age.data, gender: gender.data } });
  }
  return { ok: true, data: rows };
};
