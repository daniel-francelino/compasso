import { z } from "zod";
import { MetricCompare } from "@/lib/shared/enums";
import {
  audienceRowSchema,
  breakdownRowSchema,
  markSchema,
  planSummarySchema,
  topPostSchema,
} from "@/lib/shared/metrics/dto";
import { overviewSchema } from "@/lib/shared/metrics/compute";
import { reportHealthSchema } from "@/lib/shared/metrics/health";
import { HighlightTone } from "@/lib/shared/metrics/highlights";

export const MetricBlockKind = {
  Summary: "summary",
  Followers: "followers",
  Reach: "reach",
  Interactions: "interactions",
  TopPosts: "top_posts",
  Formats: "formats",
  Schedule: "schedule",
  Audience: "audience",
  Plan: "plan",
  Marks: "marks",
} as const;
export type MetricBlockKind = (typeof MetricBlockKind)[keyof typeof MetricBlockKind];

export const metricBlockLabels: Record<MetricBlockKind, string> = {
  [MetricBlockKind.Summary]: "Resumo do período",
  [MetricBlockKind.Followers]: "Crescimento de seguidores",
  [MetricBlockKind.Reach]: "Alcance e visualizações",
  [MetricBlockKind.Interactions]: "Interações",
  [MetricBlockKind.TopPosts]: "Melhores posts",
  [MetricBlockKind.Formats]: "O que funciona: formatos",
  [MetricBlockKind.Schedule]: "O que funciona: dia e horário",
  [MetricBlockKind.Audience]: "Audiência",
  [MetricBlockKind.Plan]: "Planejado e publicado",
  [MetricBlockKind.Marks]: "Marcas e anotações",
};

export const defaultReportBlocks: MetricBlockKind[] = [
  MetricBlockKind.Summary,
  MetricBlockKind.TopPosts,
  MetricBlockKind.Followers,
  MetricBlockKind.Reach,
];

export const MetricsViewer = { Team: "team", Client: "client" } as const;
export type MetricsViewer = (typeof MetricsViewer)[keyof typeof MetricsViewer];

export const MAX_SENTENCES = 3;
export const MAX_NEXT_STEPS = 3;
export const SENTENCE_MAX_LENGTH = 300;
export const SUMMARY_MAX_LENGTH = 600;

export const linesOf = (text: string): string[] =>
  text
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line !== "");

const sentenceList = z
  .array(z.string().trim().min(1).max(SENTENCE_MAX_LENGTH, "Uma das frases é longa demais."))
  .max(MAX_SENTENCES, "No máximo 3 frases.");

export const reportSentencesSchema = z.object({
  summary: z.string().trim().max(SUMMARY_MAX_LENGTH, "O resumo é longo demais."),
  improved: sentenceList,
  dropped: sentenceList,
});

export type ReportSentences = z.infer<typeof reportSentencesSchema>;

export const reportBlockSchema = z.object({
  kind: z.nativeEnum(MetricBlockKind),
  title: z.string().trim().max(140).optional(),
  comment: z.string().trim().max(1000).optional(),
});

export type ReportBlock = z.infer<typeof reportBlockSchema>;

export const analysisSchema = z.object({
  overview: overviewSchema,
  topPosts: z.array(topPostSchema),
  formats: z.array(breakdownRowSchema),
  weekdays: z.array(breakdownRowSchema),
  hours: z.array(breakdownRowSchema),
  audience: z.array(audienceRowSchema),
  plan: planSummarySchema,
  marks: z.array(markSchema),
});

export type Analysis = z.infer<typeof analysisSchema>;

export const highlightSnapshotSchema = z.object({
  id: z.string(),
  text: z.string(),
  tone: z.nativeEnum(HighlightTone),
});

export const reportSnapshotSchema = z.object({
  version: z.union([z.literal(1), z.literal(2)]),
  generatedAt: z.string(),
  account: z.object({ username: z.string(), followers: z.number().int().nullable() }),
  periodLabel: z.string(),
  compare: z.nativeEnum(MetricCompare),
  summary: z.string().nullable(),
  highlights: z.array(highlightSnapshotSchema),
  analysis: analysisSchema,
  sentences: reportSentencesSchema.optional(),
  health: reportHealthSchema.optional(),
});

export type ReportSnapshot = z.infer<typeof reportSnapshotSchema>;
