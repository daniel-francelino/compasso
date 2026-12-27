import { z } from "zod";
import { ContentFormat } from "@/lib/shared/enums";
import { GRAPH_BASE, type MetaResult, graphGet, graphPost } from "@/lib/shared/social/graph.server";
import { PublishErrorCode } from "@/lib/shared/social/publish-codes";
import { isVideo } from "@/lib/shared/social/publishability";

export const ContainerStatus = {
  Expired: "EXPIRED",
  Error: "ERROR",
  Finished: "FINISHED",
  InProgress: "IN_PROGRESS",
  Published: "PUBLISHED",
} as const;
export type ContainerStatus = (typeof ContainerStatus)[keyof typeof ContainerStatus];

export type PublishMedia = { mimeType: string; url: string };

export type PublishRequest = {
  format: string;
  caption: string;
  media: PublishMedia[];
};

const idSchema = z.object({ id: z.string().min(1) });
const statusSchema = z.object({ status_code: z.string().min(1) });
const permalinkSchema = z.object({ permalink: z.string().url() });
const quotaSchema = z.object({
  data: z
    .array(
      z.object({
        quota_usage: z.number().int().nonnegative(),
        config: z.object({ quota_total: z.number().int().positive() }).optional(),
      }),
    )
    .min(1),
});

const createContainer = (
  token: string,
  accountId: string,
  params: Record<string, string>,
): Promise<MetaResult<{ id: string }>> =>
  graphPost(`${GRAPH_BASE}/${accountId}/media`, token, params, idSchema);

const mediaParams = (media: PublishMedia): Record<string, string> =>
  isVideo(media) ? { video_url: media.url } : { image_url: media.url };

export const createCarouselItems = async (
  token: string,
  accountId: string,
  media: PublishMedia[],
): Promise<MetaResult<{ ids: string[] }>> => {
  const ids: string[] = [];
  for (const item of media) {
    const child = await createContainer(token, accountId, {
      ...mediaParams(item),
      ...(isVideo(item) ? { media_type: "VIDEO" } : {}),
      is_carousel_item: "true",
    });
    if (!child.ok) return child;
    ids.push(child.data.id);
  }
  return { ok: true, data: { ids } };
};

export const createCarouselContainer = (
  token: string,
  accountId: string,
  children: string[],
  caption: string,
): Promise<MetaResult<{ id: string }>> =>
  createContainer(token, accountId, {
    media_type: "CAROUSEL",
    children: children.join(","),
    caption,
  });

const createCarousel = async (
  token: string,
  accountId: string,
  request: PublishRequest,
): Promise<MetaResult<{ id: string }>> => {
  const items = await createCarouselItems(token, accountId, request.media);
  if (!items.ok) return items;
  return createCarouselContainer(token, accountId, items.data.ids, request.caption);
};

export const startPublication = async (
  token: string,
  accountId: string,
  request: PublishRequest,
): Promise<MetaResult<{ id: string }>> => {
  const first = request.media[0];
  if (first === undefined) {
    return {
      ok: false,
      code: PublishErrorCode.MediaNotReady,
      provider: "empty",
      transient: false,
      accessDenied: false,
    };
  }
  if (request.format === ContentFormat.Carousel) return createCarousel(token, accountId, request);
  if (request.format === ContentFormat.Reel) {
    return createContainer(token, accountId, {
      media_type: "REELS",
      video_url: first.url,
      caption: request.caption,
    });
  }
  if (request.format === ContentFormat.Story) {
    return createContainer(token, accountId, { media_type: "STORIES", ...mediaParams(first) });
  }
  if (isVideo(first)) {
    return createContainer(token, accountId, {
      media_type: "REELS",
      video_url: first.url,
      caption: request.caption,
    });
  }
  return createContainer(token, accountId, { image_url: first.url, caption: request.caption });
};

export const getContainerStatus = async (
  token: string,
  containerId: string,
): Promise<MetaResult<{ status: string }>> => {
  const result = await graphGet(
    `${GRAPH_BASE}/${containerId}`,
    token,
    { fields: "status_code" },
    statusSchema,
  );
  return result.ok ? { ok: true, data: { status: result.data.status_code } } : result;
};

export const publishContainer = (
  token: string,
  accountId: string,
  containerId: string,
): Promise<MetaResult<{ id: string }>> =>
  graphPost(
    `${GRAPH_BASE}/${accountId}/media_publish`,
    token,
    { creation_id: containerId },
    idSchema,
  );

export const getPermalink = async (
  token: string,
  mediaId: string,
): Promise<MetaResult<{ permalink: string }>> =>
  graphGet(`${GRAPH_BASE}/${mediaId}`, token, { fields: "permalink" }, permalinkSchema);

export type PublishingQuota = { used: number; total: number | null };

export const getPublishingQuota = async (
  token: string,
  accountId: string,
): Promise<MetaResult<PublishingQuota>> => {
  const result = await graphGet(
    `${GRAPH_BASE}/${accountId}/content_publishing_limit`,
    token,
    { fields: "quota_usage,config" },
    quotaSchema,
  );
  if (!result.ok) return result;
  const first = result.data.data[0];
  return {
    ok: true,
    data: { used: first?.quota_usage ?? 0, total: first?.config?.quota_total ?? null },
  };
};
