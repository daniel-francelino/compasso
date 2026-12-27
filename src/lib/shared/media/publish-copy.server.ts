import { randomUUID } from "node:crypto";
import {
  type PublishCopySpec,
  validatePublishCopy,
} from "@/lib/shared/media/validate-upload.server";
import { type Result, fail } from "@/lib/shared/server-utils";
import type { ServerStorage } from "@/lib/shared/storage/types";
import { adminClient } from "@/lib/shared/supabase/admin.server";

export type PublishCopyUpload = {
  versionId: string;
  stagingKey: string;
  spec: PublishCopySpec;
};

export const lockPublishCopy = async (
  storage: ServerStorage,
  { versionId, stagingKey, spec }: PublishCopyUpload,
  connect: () => ReturnType<typeof adminClient> = adminClient,
): Promise<Result> => {
  const finalKey = `${stagingKey}-${randomUUID()}`;
  const copied = await storage.copy(stagingKey, finalKey);
  if (!copied.ok) return fail({ message: "upload_not_received" });

  const validation = await validatePublishCopy(storage, finalKey, spec);
  if (!validation.ok) {
    await storage.remove([stagingKey, finalKey]);
    return fail({ message: validation.code });
  }
  const { data: confirmed, error } = await connect().rpc("media_publish_copy_confirm", {
    p_version: versionId,
    p_key: finalKey,
    p_bytes: validation.bytes,
  });
  if (error) {
    await storage.remove([finalKey]);
    return fail(error);
  }
  await storage.remove(confirmed === true ? [stagingKey] : [stagingKey, finalKey]);
  return { ok: true };
};
