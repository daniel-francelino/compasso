import { ContentFormat } from "@/lib/shared/enums";
import { PublishErrorCode } from "@/lib/shared/social/publish-codes";
import type { ValueOf } from "@/lib/shared/utils";

export const MAX_IMAGE_BYTES = 8 * 1024 * 1024;
export const MAX_PUBLISH_WIDTH = 1440;
export const MIN_FEED_RATIO = 0.8;
export const MAX_FEED_RATIO = 1.91;
export const RATIO_TOLERANCE = 0.005;
export const MIN_CAROUSEL_ITEMS = 2;
export const MAX_CAROUSEL_ITEMS = 20;
export const MAX_CAPTION_LENGTH = 2200;
export const MAX_HASHTAGS = 30;
export const JPEG_MIME = "image/jpeg";
const IMAGE_MIMES: readonly string[] = [JPEG_MIME, "image/png", "image/webp"];
const VIDEO_MIMES: readonly string[] = ["video/mp4", "video/quicktime"];
const MB = 1024 * 1024;

type VideoLimit = { minMs: number; maxMs: number; maxBytes: number };

export const REEL_LIMIT: VideoLimit = { minMs: 3000, maxMs: 900_000, maxBytes: 300 * MB };
export const STORY_LIMIT: VideoLimit = { minMs: 3000, maxMs: 60_000, maxBytes: 100 * MB };

export type PublishableMedia = {
  mimeType: string;
  sizeBytes: number | null;
  width: number | null;
  height: number | null;
  durationMs: number | null;
  publishBytes: number;
  available: boolean;
};

export type PublishabilityRequest = {
  format: string;
  caption: string;
  media: PublishableMedia[];
};

export const PublishabilityReason = {
  CaptionTooLong: "caption_too_long",
  TooManyHashtags: "too_many_hashtags",
  UnsupportedFormat: "unsupported_format",
  NoFile: "no_file",
  OneFileOnly: "one_file_only",
  CarouselItemCount: "carousel_item_count",
  ReelNeedsVideo: "reel_needs_video",
  UnsupportedFile: "unsupported_file",
  FileUnavailable: "file_unavailable",
  ImageNotPrepared: "image_not_prepared",
  ImageRatio: "image_ratio",
  ReelDuration: "reel_duration",
  ReelSize: "reel_size",
  StoryDuration: "story_duration",
  StorySize: "story_size",
} as const;
export type PublishabilityReason = ValueOf<typeof PublishabilityReason>;

export const publishabilityMessages: Record<PublishabilityReason, string> = {
  [PublishabilityReason.CaptionTooLong]: "A legenda passa de 2.200 caracteres.",
  [PublishabilityReason.TooManyHashtags]: "A legenda tem mais de 30 hashtags.",
  [PublishabilityReason.UnsupportedFormat]:
    "Este formato ainda não pode ser publicado automaticamente.",
  [PublishabilityReason.NoFile]: "Adicione o arquivo da publicação.",
  [PublishabilityReason.OneFileOnly]: "Este formato publica um arquivo só.",
  [PublishabilityReason.CarouselItemCount]: "O carrossel precisa de 2 a 20 arquivos.",
  [PublishabilityReason.ReelNeedsVideo]: "O Reel precisa ser um vídeo.",
  [PublishabilityReason.UnsupportedFile]: "O Instagram aceita imagens e vídeos MP4 ou MOV.",
  [PublishabilityReason.FileUnavailable]: "Um dos arquivos não está mais disponível.",
  [PublishabilityReason.ImageNotPrepared]: "A imagem ainda precisa ser preparada para o Instagram.",
  [PublishabilityReason.ImageRatio]: "A proporção da imagem precisa ficar entre 4:5 e 1,91:1.",
  [PublishabilityReason.ReelDuration]: "O vídeo precisa ter de 3 segundos a 15 minutos.",
  [PublishabilityReason.ReelSize]: "O vídeo precisa ter até 300 MB.",
  [PublishabilityReason.StoryDuration]: "O vídeo do Story precisa ter de 3 a 60 segundos.",
  [PublishabilityReason.StorySize]: "O vídeo do Story precisa ter até 100 MB.",
};

export const isImage = (media: { mimeType: string }): boolean =>
  IMAGE_MIMES.includes(media.mimeType);
export const isVideo = (media: { mimeType: string }): boolean =>
  VIDEO_MIMES.includes(media.mimeType);

export const needsPublishCopy = (media: {
  mimeType: string;
  sizeBytes: number | null;
}): boolean => {
  if (!isImage(media)) return false;
  return media.mimeType !== JPEG_MIME || (media.sizeBytes ?? 0) > MAX_IMAGE_BYTES;
};

export const hashtagCount = (caption: string): number =>
  (caption.match(/#[\p{L}\p{N}_]+/gu) ?? []).length;

const captionReasons = ({ format, caption }: PublishabilityRequest): PublishabilityReason[] => {
  if (format === ContentFormat.Story) return [];
  const reasons: PublishabilityReason[] = [];
  if (caption.length > MAX_CAPTION_LENGTH) reasons.push(PublishabilityReason.CaptionTooLong);
  if (hashtagCount(caption) > MAX_HASHTAGS) reasons.push(PublishabilityReason.TooManyHashtags);
  return reasons;
};

const countReason = (format: string, count: number): PublishabilityReason | null => {
  if (count === 0) return PublishabilityReason.NoFile;
  if (format !== ContentFormat.Carousel) {
    return count === 1 ? null : PublishabilityReason.OneFileOnly;
  }
  const sized = count >= MIN_CAROUSEL_ITEMS && count <= MAX_CAROUSEL_ITEMS;
  return sized ? null : PublishabilityReason.CarouselItemCount;
};

const outsideFeedRatio = ({ width, height }: PublishableMedia): boolean => {
  if (width === null || height === null || height === 0) return false;
  const ratio = width / height;
  return ratio < MIN_FEED_RATIO - RATIO_TOLERANCE || ratio > MAX_FEED_RATIO + RATIO_TOLERANCE;
};

const imageReasons = (format: string, media: PublishableMedia): PublishabilityReason[] => {
  if (format === ContentFormat.Reel) return [PublishabilityReason.ReelNeedsVideo];
  const reasons: PublishabilityReason[] = [];
  if (needsPublishCopy(media) && media.publishBytes === 0) {
    reasons.push(PublishabilityReason.ImageNotPrepared);
  }
  if (format !== ContentFormat.Story && outsideFeedRatio(media)) {
    reasons.push(PublishabilityReason.ImageRatio);
  }
  return reasons;
};

const videoReasons = (format: string, media: PublishableMedia): PublishabilityReason[] => {
  if (format === ContentFormat.Carousel) return [];
  const story = format === ContentFormat.Story;
  const limit = story ? STORY_LIMIT : REEL_LIMIT;
  const duration = media.durationMs ?? 0;
  const reasons: PublishabilityReason[] = [];
  if (duration > 0 && (duration < limit.minMs || duration > limit.maxMs)) {
    reasons.push(story ? PublishabilityReason.StoryDuration : PublishabilityReason.ReelDuration);
  }
  if ((media.sizeBytes ?? 0) > limit.maxBytes) {
    reasons.push(story ? PublishabilityReason.StorySize : PublishabilityReason.ReelSize);
  }
  return reasons;
};

const fileReasons = (format: string, media: PublishableMedia): PublishabilityReason[] => {
  if (!media.available) return [PublishabilityReason.FileUnavailable];
  if (isImage(media)) return imageReasons(format, media);
  if (isVideo(media)) return videoReasons(format, media);
  return [PublishabilityReason.UnsupportedFile];
};

const SUPPORTED_FORMATS: readonly string[] = [
  ContentFormat.Image,
  ContentFormat.Carousel,
  ContentFormat.Reel,
  ContentFormat.Story,
];

export const publishabilityReasons = (request: PublishabilityRequest): PublishabilityReason[] => {
  const { format, media } = request;
  if (!SUPPORTED_FORMATS.includes(format)) return [PublishabilityReason.UnsupportedFormat];
  const count = countReason(format, media.length);
  const reasons = [
    ...captionReasons(request),
    ...(count === null ? [] : [count]),
    ...media.flatMap((item) => fileReasons(format, item)),
  ];
  return [...new Set(reasons)];
};

const codeByReason: Partial<Record<PublishabilityReason, PublishErrorCode>> = {
  [PublishabilityReason.CaptionTooLong]: PublishErrorCode.CaptionTooLong,
  [PublishabilityReason.TooManyHashtags]: PublishErrorCode.TooManyHashtags,
  [PublishabilityReason.UnsupportedFormat]: PublishErrorCode.FormatNotSupported,
};

export const publishCodeOf = (reason: PublishabilityReason): PublishErrorCode =>
  codeByReason[reason] ?? PublishErrorCode.MediaNotReady;

export type RequestCheck = { ok: true } | { ok: false; code: PublishErrorCode };

export const checkRequest = (request: PublishabilityRequest): RequestCheck => {
  const [first] = publishabilityReasons(request);
  return first === undefined ? { ok: true } : { ok: false, code: publishCodeOf(first) };
};
