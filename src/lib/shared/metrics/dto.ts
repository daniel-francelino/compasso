import { z } from "zod";
import { AudienceDimension, MetricMarkKind } from "@/lib/shared/enums";

export const postMetricsSchema = z.record(z.string(), z.number());

export const topPostSchema = z.object({
  external_media_id: z.string(),
  permalink: z.string().nullable(),
  media_type: z.string(),
  product_type: z.string().nullable(),
  posted_at: z.string(),
  caption_excerpt: z.string().nullable(),
  metrics: postMetricsSchema,
  age_bucket: z.string().nullable(),
  content_channel_id: z.string().nullable().default(null),
  item_id: z.string().nullable().default(null),
  item_title: z.string().nullable().default(null),
  from_app: z.boolean().optional(),
  measuring: z.boolean().optional(),
  typical: z.number().nullable().optional(),
});

export type TopPost = z.infer<typeof topPostSchema>;

export const breakdownRowSchema = z.object({
  key: z.string(),
  posts: z.number().int(),
  average: z.number(),
  total: z.number(),
  median: z.number().optional(),
});

export type BreakdownRow = z.infer<typeof breakdownRowSchema>;

export const audienceRowSchema = z.object({
  dimension: z.nativeEnum(AudienceDimension),
  captured_on: z.string(),
  breakdown: z.record(z.string(), z.union([z.number(), z.record(z.string(), z.number())])),
});

export type AudienceRow = z.infer<typeof audienceRowSchema>;

export const markSchema = z.object({
  id: z.string().default(""),
  channel_id: z.string().uuid().nullable().default(null),
  kind: z.nativeEnum(MetricMarkKind),
  label: z.string(),
  starts_on: z.string(),
  ends_on: z.string().nullable(),
  content_item_id: z.string().uuid().nullable().default(null),
  version: z.number().int().default(1),
});

export type Mark = z.infer<typeof markSchema>;

export const planSummarySchema = z.object({
  planned: z.number().int(),
  published: z.number().int(),
  automatic: z.number().int(),
  published_automatically: z.number().int(),
  failed: z.number().int(),
});

export type PlanSummary = z.infer<typeof planSummarySchema>;
