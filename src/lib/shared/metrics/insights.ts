import { formatDate } from "@/lib/shared/format";
import {
  RELEVANT_CHANGE,
  comparableGroups,
  isMeasured,
  medianOf,
} from "@/lib/shared/metrics/comparison";
import type { BreakdownRow, TopPost } from "@/lib/shared/metrics/dto";
import type { HighlightFormat, HighlightInput } from "@/lib/shared/metrics/highlights";

export const postFormatLabels: Record<string, string> = {
  FEED: "Posts de feed",
  REELS: "Reels",
  STORY: "Stories",
  IMAGE: "Posts de imagem",
  VIDEO: "Vídeos",
  CAROUSEL_ALBUM: "Carrosséis",
};

export const singularFormatLabels: Record<string, string> = {
  FEED: "Feed",
  REELS: "Reels",
  STORY: "Story",
  IMAGE: "Imagem",
  VIDEO: "Vídeo",
  CAROUSEL_ALBUM: "Carrossel",
};

export const weekdayPlural = [
  "",
  "Segundas",
  "Terças",
  "Quartas",
  "Quintas",
  "Sextas",
  "Sábados",
  "Domingos",
];

export const formatKeyLabel = (key: string): string => postFormatLabels[key] ?? key;

export const postFormatKey = (post: TopPost): string =>
  post.product_type === "REELS" || post.product_type === "STORY"
    ? post.product_type
    : post.media_type;

export const isStory = (post: TopPost): boolean => postFormatKey(post) === "STORY";

const leadersOf = (rows: BreakdownRow[]): [BreakdownRow, BreakdownRow] | null => {
  const [best, second] = comparableGroups(rows);
  if (best === undefined || second === undefined || medianOf(best) <= 0) return null;
  if (medianOf(best) < medianOf(second) * (1 + RELEVANT_CHANGE)) return null;
  return [best, second];
};

export const bestFormatOf = (rows: BreakdownRow[]): HighlightFormat | null => {
  const leaders = leadersOf(rows);
  if (leaders === null) return null;
  const [best, second] = leaders;
  return {
    label: formatKeyLabel(best.key),
    median: medianOf(best),
    otherLabel: formatKeyLabel(second.key),
    otherMedian: medianOf(second),
  };
};

export const bestWeekdayOf = (rows: BreakdownRow[]): string | null => {
  const best = leadersOf(rows)?.[0];
  return best ? (weekdayPlural[Number(best.key)]?.toLowerCase() ?? null) : null;
};

export const bestHourOf = (rows: BreakdownRow[]): string | null => {
  const best = leadersOf(rows)?.[0];
  return best ? `${best.key}h` : null;
};

export const bestPostOf = (
  posts: TopPost[],
  by: string,
  timeZone: string,
): HighlightInput["bestPost"] => {
  const best = posts.find(
    (post) => !isStory(post) && !(post.measuring ?? !isMeasured(post.posted_at)),
  );
  const value = best?.metrics[by];
  if (best === undefined || value === undefined || value <= 0) return null;
  return {
    externalMediaId: best.external_media_id,
    postedLabel: formatDate(best.posted_at, timeZone).slice(0, 5),
    value,
  };
};
