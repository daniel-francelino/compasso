import { describe, expect, it } from "vitest";
import { ContentFormat } from "@/lib/shared/enums";
import { PublishErrorCode } from "@/lib/shared/social/publish-codes";
import {
  MAX_CAPTION_LENGTH,
  MAX_CAROUSEL_ITEMS,
  MAX_HASHTAGS,
  MAX_IMAGE_BYTES,
  type PublishableMedia,
  PublishabilityReason,
  REEL_LIMIT,
  STORY_LIMIT,
  checkRequest,
  needsPublishCopy,
  publishabilityReasons,
} from "@/lib/shared/social/publishability";

const base = { durationMs: null, publishBytes: 0, available: true };
const image: PublishableMedia = {
  ...base,
  mimeType: "image/jpeg",
  sizeBytes: 1000,
  width: 1080,
  height: 1080,
};
const png = { ...image, mimeType: "image/png" };
const video: PublishableMedia = {
  ...image,
  mimeType: "video/mp4",
  sizeBytes: 5000,
  durationMs: 10_000,
};
const mov = { ...video, mimeType: "video/quicktime" };
const longCaption = "a".repeat(MAX_CAPTION_LENGTH + 1);
const manyTags = "#tag ".repeat(MAX_HASHTAGS + 1);

const reasonsOf = (format: string, media: PublishableMedia[], caption = "oi") =>
  publishabilityReasons({ format, caption, media });

describe("publishabilityReasons", () => {
  it.each([
    [ContentFormat.Image, [image]],
    [ContentFormat.Image, [video]],
    [ContentFormat.Image, [mov]],
    [ContentFormat.Image, [{ ...png, publishBytes: 500 }]],
    [ContentFormat.Carousel, [image, video, mov]],
    [ContentFormat.Reel, [mov]],
    [ContentFormat.Story, [image]],
    [ContentFormat.Story, [video]],
  ])("accepts %s", (format, media) => {
    expect(reasonsOf(format, media)).toEqual([]);
  });

  it.each([
    [ContentFormat.Image, [], PublishabilityReason.NoFile],
    [ContentFormat.Image, [video, video], PublishabilityReason.OneFileOnly],
    [ContentFormat.Carousel, [image], PublishabilityReason.CarouselItemCount],
    [
      ContentFormat.Carousel,
      Array.from({ length: MAX_CAROUSEL_ITEMS + 1 }, () => image),
      PublishabilityReason.CarouselItemCount,
    ],
    [ContentFormat.Reel, [image], PublishabilityReason.ReelNeedsVideo],
    [
      ContentFormat.Image,
      [{ ...video, mimeType: "video/webm" }],
      PublishabilityReason.UnsupportedFile,
    ],
    [ContentFormat.Image, [{ ...image, available: false }], PublishabilityReason.FileUnavailable],
    [ContentFormat.Image, [png], PublishabilityReason.ImageNotPrepared],
    [
      ContentFormat.Story,
      [{ ...image, sizeBytes: MAX_IMAGE_BYTES + 1 }],
      PublishabilityReason.ImageNotPrepared,
    ],
    [ContentFormat.Image, [{ ...image, height: 1400 }], PublishabilityReason.ImageRatio],
    [ContentFormat.Carousel, [image, { ...image, width: 2100 }], PublishabilityReason.ImageRatio],
    [ContentFormat.Story, [{ ...video, durationMs: 61_000 }], PublishabilityReason.StoryDuration],
    [ContentFormat.Reel, [{ ...video, durationMs: 2000 }], PublishabilityReason.ReelDuration],
    [
      ContentFormat.Story,
      [{ ...video, sizeBytes: STORY_LIMIT.maxBytes + 1 }],
      PublishabilityReason.StorySize,
    ],
    [
      ContentFormat.Reel,
      [{ ...video, sizeBytes: REEL_LIMIT.maxBytes + 1 }],
      PublishabilityReason.ReelSize,
    ],
  ])("refuses %s: %#", (format, media, reason) => {
    expect(reasonsOf(format, media)).toEqual([reason]);
  });

  it.each([
    [1080, 1350],
    [1910, 1000],
  ])("accepts the feed ratio limit %i x %i", (width, height) => {
    expect(reasonsOf(ContentFormat.Image, [{ ...image, width, height }])).toEqual([]);
  });

  it("does not limit the ratio of a story", () => {
    expect(reasonsOf(ContentFormat.Story, [{ ...image, width: 1080, height: 1920 }])).toEqual([]);
  });

  it("accepts the exact caption and hashtag limits", () => {
    const caption = "#tag ".repeat(MAX_HASHTAGS).padEnd(MAX_CAPTION_LENGTH, "a");
    expect(reasonsOf(ContentFormat.Image, [image], caption)).toEqual([]);
  });

  it("lists every reason at once", () => {
    expect(reasonsOf(ContentFormat.Image, [png], longCaption + manyTags)).toEqual([
      PublishabilityReason.CaptionTooLong,
      PublishabilityReason.TooManyHashtags,
      PublishabilityReason.ImageNotPrepared,
    ]);
  });

  it("ignores the caption of a story, which Instagram does not receive", () => {
    expect(reasonsOf(ContentFormat.Story, [image], longCaption + manyTags)).toEqual([]);
  });
});

describe("checkRequest", () => {
  it.each([
    [ContentFormat.Image, longCaption, PublishErrorCode.CaptionTooLong],
    [ContentFormat.Reel, manyTags, PublishErrorCode.TooManyHashtags],
    [ContentFormat.Text, "oi", PublishErrorCode.FormatNotSupported],
  ])("gives the code for %s", (format, caption, code) => {
    expect(checkRequest({ format, caption, media: [video] })).toEqual({ ok: false, code });
  });

  it("reports a file problem as media not ready", () => {
    expect(checkRequest({ format: ContentFormat.Image, caption: "", media: [png] })).toEqual({
      ok: false,
      code: PublishErrorCode.MediaNotReady,
    });
  });
});

describe("needsPublishCopy", () => {
  it.each([
    ["image/png", 10, true],
    ["image/webp", 10, true],
    ["image/jpeg", MAX_IMAGE_BYTES + 1, true],
    ["image/jpeg", MAX_IMAGE_BYTES, false],
    ["video/mp4", MAX_IMAGE_BYTES + 1, false],
  ])("%s of %i bytes", (mimeType, sizeBytes, expected) => {
    expect(needsPublishCopy({ mimeType, sizeBytes })).toBe(expected);
  });
});
