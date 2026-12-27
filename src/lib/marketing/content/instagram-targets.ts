import { type ContentFormat, Platform } from "@/lib/shared/enums";
import {
  type PublishableMedia,
  type PublishabilityReason,
  publishabilityReasons,
} from "@/lib/shared/social/publishability";

export type InstagramTarget = {
  key: string;
  label: string;
  format: ContentFormat;
  caption: string;
  automatic: boolean;
};

export type TargetProblem = InstagramTarget & { reasons: PublishabilityReason[] };

export type TargetSource = {
  key: string;
  platform: Platform | undefined;
  label: string;
  format: ContentFormat;
  caption: string | null;
  automatic: boolean;
};

export const instagramTargets = (sources: TargetSource[], baseCaption: string): InstagramTarget[] =>
  sources
    .filter((source) => source.platform === Platform.Instagram)
    .map((source) => ({
      key: source.key,
      label: source.label,
      format: source.format,
      caption: source.caption?.trim() ? source.caption : baseCaption,
      automatic: source.automatic,
    }));

export const targetProblems = (
  targets: InstagramTarget[],
  media: PublishableMedia[],
): TargetProblem[] =>
  targets.flatMap((target) => {
    const reasons = publishabilityReasons({
      format: target.format,
      caption: target.caption,
      media,
    });
    return reasons.length === 0 ? [] : [{ ...target, reasons }];
  });
