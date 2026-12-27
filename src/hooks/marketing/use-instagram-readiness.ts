import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  type InstagramTarget,
  type TargetProblem,
  targetProblems,
} from "@/lib/marketing/content/instagram-targets";
import { getPublishMedia } from "@/lib/marketing/content/publishing.functions";
import { Action } from "@/lib/shared/auth/actions";
import { can } from "@/lib/shared/auth/permissions";
import { useAuth } from "@/lib/shared/auth/use-auth";
import { ContentFormat } from "@/lib/shared/enums";
import { logError } from "@/lib/shared/logger";
import { confirmPublishCopy, requestPublishCopy } from "@/lib/shared/media/publish-copy.functions";
import { makePublishCopy } from "@/lib/shared/media/resize";
import { QueryKey } from "@/lib/shared/query-keys";
import { unwrapResult } from "@/lib/shared/result-client";
import {
  JPEG_MIME,
  MAX_IMAGE_BYTES,
  MAX_PUBLISH_WIDTH,
  type PublishableMedia,
  needsPublishCopy,
} from "@/lib/shared/social/publishability";
import { browserStorage } from "@/lib/shared/storage/browser-storage";

const prepareCopy = async (versionId: string): Promise<boolean> => {
  const requested = await requestPublishCopy({ data: { versionId } });
  if (!requested.ok) return false;
  if (requested.plan.ready) return true;
  const storage = browserStorage();
  const source = await storage.download(requested.plan.sourceUrl);
  if (source === null) return false;
  const copy = await makePublishCopy(source, MAX_PUBLISH_WIDTH, MAX_IMAGE_BYTES);
  if (copy === null) return false;
  const sent = await storage.upload(requested.plan.target, copy, JPEG_MIME);
  if (!sent.ok) return false;
  return (await confirmPublishCopy({ data: { versionId } })).ok;
};

const prepareAll = async (versionIds: string[]): Promise<boolean> => {
  let complete = true;
  for (const versionId of versionIds) {
    const done = await prepareCopy(versionId).catch((error: unknown) => {
      logError(error);
      return false;
    });
    complete = complete && done;
  }
  return complete;
};

export type InstagramReadiness = {
  problems: TargetProblem[];
  hasStory: boolean;
  checking: boolean;
  failed: boolean;
  preparing: boolean;
  preparationFailed: boolean;
  canPrepare: boolean;
  needsPreparation: boolean;
  retry: () => void;
};

export const useInstagramReadiness = (
  targets: InstagramTarget[],
  versionIds: string[],
): InstagramReadiness => {
  const auth = useAuth();
  const queryClient = useQueryClient();
  const canPrepare = can(auth, Action.Media.Upload);
  const enabled = targets.length > 0 && versionIds.length > 0;
  const query = useQuery({
    queryKey: QueryKey.Content.publishMedia(versionIds),
    queryFn: async () => unwrapResult(await getPublishMedia({ data: { versionIds } })).media,
    enabled,
  });
  const media = versionIds.flatMap((id): PublishableMedia[] => {
    const found = query.data?.[id];
    return found ? [found] : [];
  });
  const pending = versionIds.filter((id) => {
    const found = query.data?.[id];
    return found !== undefined && found.available && needsPublishCopy(found) && !found.publishBytes;
  });
  const pendingKey = pending.join(",");
  const attempted = useRef("");
  const [preparing, setPreparing] = useState(false);
  const [preparationFailed, setPreparationFailed] = useState(false);
  const refetch = query.refetch;

  const prepare = useCallback(
    async (ids: string[]) => {
      setPreparing(true);
      setPreparationFailed(false);
      const complete = await prepareAll(ids);
      await refetch();
      await queryClient.invalidateQueries({ queryKey: QueryKey.Content.all() });
      setPreparationFailed(!complete);
      setPreparing(false);
    },
    [queryClient, refetch],
  );

  useEffect(() => {
    if (!canPrepare || pendingKey === "" || attempted.current === pendingKey) return;
    attempted.current = pendingKey;
    void prepare(pendingKey.split(","));
  }, [canPrepare, pendingKey, prepare]);

  const loaded = media.length === versionIds.length;
  const incomplete = query.data !== undefined && !loaded;
  return {
    problems: loaded ? targetProblems(targets, media) : [],
    hasStory: targets.some((target) => target.format === ContentFormat.Story),
    checking: enabled && query.isPending,
    failed: query.isError || incomplete,
    preparing,
    preparationFailed,
    canPrepare,
    needsPreparation: pending.length > 0,
    retry: () => void (query.isError || incomplete ? refetch() : prepare(pending)),
  };
};
