import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { Action } from "@/lib/shared/auth/actions";
import { type Caller, requireActionServer } from "@/lib/shared/auth/server-guards.server";
import { INTERNAL_URL_SECONDS } from "@/lib/shared/media/limits";
import { lockPublishCopy } from "@/lib/shared/media/publish-copy.server";
import { type Result, denied, fail, parseOutput } from "@/lib/shared/server-utils";
import { MAX_IMAGE_BYTES, MAX_PUBLISH_WIDTH } from "@/lib/shared/social/publishability";
import { serverStorage } from "@/lib/shared/storage/server-storage.server";
import type { UploadTarget } from "@/lib/shared/storage/types";

const versionSchema = z.object({ versionId: z.string().uuid() });
const versionsSchema = z.object({ versionIds: z.array(z.string().uuid()).min(1).max(60) });

const requestedSchema = z.object({
  ready: z.boolean(),
  storage_key: z.string(),
  publish_key: z.string().nullable(),
});

export type PublishCopyPlan =
  { ready: true } | { ready: false; sourceUrl: string; target: UploadTarget };

const requestCopy = async (supabase: Caller["supabase"], versionId: string) => {
  const { data: row, error } = await supabase.rpc("media_publish_copy_request", {
    p_version: versionId,
  });
  return error ? fail(error) : parseOutput(requestedSchema, row);
};

export const requestPublishCopy = createServerFn({ method: "POST" })
  .validator(versionSchema)
  .handler(async ({ data }): Promise<Result<{ plan: PublishCopyPlan }>> => {
    const caller = await requireActionServer(Action.Media.Upload);
    if (caller === null) return denied;
    const storage = serverStorage();
    if (storage === null) return fail({ message: "storage_unavailable" });
    const requested = await requestCopy(caller.supabase, data.versionId);
    if (!requested.ok) return requested;
    if (requested.ready || requested.publish_key === null) {
      return { ok: true, plan: { ready: true } };
    }
    const signed = await storage.signUrls([requested.storage_key], INTERNAL_URL_SECONDS);
    const sourceUrl = signed.get(requested.storage_key);
    const target = await storage.createUploadTarget(requested.publish_key);
    if (sourceUrl === undefined || target === null) {
      return fail({ message: "storage_unavailable" });
    }
    return { ok: true, plan: { ready: false, sourceUrl, target } };
  });

export const confirmPublishCopy = createServerFn({ method: "POST" })
  .validator(versionSchema)
  .handler(async ({ data }): Promise<Result> => {
    const caller = await requireActionServer(Action.Media.Upload);
    if (caller === null) return denied;
    const storage = serverStorage();
    if (storage === null) return fail({ message: "storage_unavailable" });
    const requested = await requestCopy(caller.supabase, data.versionId);
    if (!requested.ok) return requested;
    if (requested.ready) return { ok: true };
    if (requested.publish_key === null) return fail({ message: "not_found" });
    const { data: version, error } = await caller.supabase
      .from("media_versions")
      .select("width, height")
      .eq("id", data.versionId)
      .maybeSingle();
    if (error) return fail(error);
    if (version === null) return fail({ message: "not_found" });

    return lockPublishCopy(storage, {
      versionId: data.versionId,
      stagingKey: requested.publish_key,
      spec: {
        width: version.width,
        height: version.height,
        maxWidth: MAX_PUBLISH_WIDTH,
        maxBytes: MAX_IMAGE_BYTES,
      },
    });
  });

export const signPublishCopies = createServerFn({ method: "POST" })
  .validator(versionsSchema)
  .handler(async ({ data }): Promise<Result<{ urls: Record<string, string> }>> => {
    const caller = await requireActionServer(Action.Media.View);
    if (caller === null) return denied;
    const storage = serverStorage();
    if (storage === null) return fail({ message: "storage_unavailable" });
    const { data: rows, error } = await caller.supabase
      .from("media_versions")
      .select("id, publish_key")
      .in("id", data.versionIds)
      .gt("publish_bytes", 0);
    if (error) return fail(error);
    const signed = await storage.signUrls(
      rows.map((row) => row.publish_key),
      INTERNAL_URL_SECONDS,
    );
    const urls: Record<string, string> = {};
    for (const row of rows) {
      const url = row.publish_key === null ? undefined : signed.get(row.publish_key);
      if (url !== undefined) urls[row.id] = url;
    }
    return { ok: true, urls };
  });
