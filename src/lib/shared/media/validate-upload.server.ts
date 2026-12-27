import { inspectImage, inspectVideoFile } from "@/lib/shared/media/image-info";
import { MAX_DERIVATIVE_BYTES, MAX_PIXELS, MediaKind, kindOfMime } from "@/lib/shared/media/limits";
import { inspectPdf } from "@/lib/shared/media/pdf-info";
import type { ServerStorage } from "@/lib/shared/storage/types";

const HEAD_BYTES = 65_535;
const TAIL_BYTES = 2048;

export type UploadedVersion = {
  storageKey: string;
  thumbKey: string | null;
  displayKey: string | null;
  mimeType: string;
  sizeBytes: number;
};

export type UploadValidation =
  | {
      ok: true;
      checksum: string;
      width: number | null;
      height: number | null;
      derivativeBytes: number;
    }
  | { ok: false; code: UploadFailureCode };

type UploadFailureCode =
  | "upload_size_mismatch"
  | "upload_content_mismatch"
  | "upload_video_invalid"
  | "upload_not_received"
  | "storage_unavailable";

const failure = (code: UploadFailureCode) => ({ ok: false, code }) as const;

const validateImage = (
  head: Uint8Array,
  declaredMime: string,
): { width: number; height: number } | null => {
  const info = inspectImage(head);
  const acceptable =
    info !== null && info.mime === declaredMime && info.width * info.height <= MAX_PIXELS;
  return acceptable ? { width: info.width, height: info.height } : null;
};

const validateOriginal = async (
  storage: ServerStorage,
  version: UploadedVersion,
): Promise<{ width: number | null; height: number | null } | null> => {
  const kind = kindOfMime(version.mimeType);
  const head = await storage.readRange(
    version.storageKey,
    0,
    Math.min(HEAD_BYTES, version.sizeBytes - 1),
  );
  if (head === null) return null;

  if (kind === MediaKind.Image) return validateImage(head, version.mimeType);
  if (kind === MediaKind.Video) {
    return inspectVideoFile(head, version.mimeType) ? { width: null, height: null } : null;
  }

  const tailStart = Math.max(0, version.sizeBytes - TAIL_BYTES);
  const tail = await storage.readRange(version.storageKey, tailStart, version.sizeBytes - 1);
  if (tail === null) return null;
  const whole = new Uint8Array(head.length + tail.length);
  whole.set(head, 0);
  whole.set(tail, head.length);
  return inspectPdf(version.sizeBytes <= HEAD_BYTES ? head : whole)
    ? { width: null, height: null }
    : null;
};

const derivativeBytes = async (
  storage: ServerStorage,
  key: string | null,
): Promise<{ bytes: number } | "invalid" | null> => {
  if (key === null) return null;
  const info = await storage.stat(key);
  if (info === null) return null;
  if (info.size <= 0 || info.size > MAX_DERIVATIVE_BYTES) return "invalid";
  if (!(info.contentType ?? "").toLowerCase().startsWith("image/")) return "invalid";
  const head = await storage.readRange(key, 0, Math.min(HEAD_BYTES, info.size - 1));
  return head !== null && inspectImage(head) !== null ? { bytes: info.size } : "invalid";
};

export const validateUploadedVersion = async (
  storage: ServerStorage,
  version: UploadedVersion,
): Promise<UploadValidation> => {
  const info = await storage.stat(version.storageKey);
  if (info === null) return failure("upload_not_received");
  if (info.size !== version.sizeBytes) return failure("upload_size_mismatch");
  const storedType = (info.contentType ?? "").split(";")[0]?.trim().toLowerCase();
  if (storedType !== version.mimeType) return failure("upload_content_mismatch");

  const original = await validateOriginal(storage, version);
  if (original === null) {
    return failure(
      kindOfMime(version.mimeType) === MediaKind.Video
        ? "upload_video_invalid"
        : "upload_content_mismatch",
    );
  }

  let total = 0;
  for (const key of [version.thumbKey, version.displayKey]) {
    const result = await derivativeBytes(storage, key);
    if (result === "invalid") return failure("upload_content_mismatch");
    total += result?.bytes ?? 0;
  }

  const checksum = await storage.sha256(version.storageKey);
  if (checksum === null) return failure("storage_unavailable");
  return { ok: true, checksum, ...original, derivativeBytes: total };
};

const RATIO_DRIFT = 0.01;

export type PublishCopySpec = {
  width: number | null;
  height: number | null;
  maxWidth: number;
  maxBytes: number;
};

const sameShape = (copy: { width: number; height: number }, original: PublishCopySpec): boolean => {
  if (original.width === null || original.height === null) return true;
  const ratio = copy.width / copy.height;
  return [original.width / original.height, original.height / original.width].some(
    (expected) => Math.abs(ratio - expected) / expected <= RATIO_DRIFT,
  );
};

export const validatePublishCopy = async (
  storage: ServerStorage,
  key: string,
  spec: PublishCopySpec,
): Promise<{ ok: true; bytes: number } | { ok: false; code: UploadFailureCode }> => {
  const info = await storage.stat(key);
  if (info === null) return failure("upload_not_received");
  if (info.size <= 0 || info.size > spec.maxBytes) return failure("upload_size_mismatch");
  if ((info.contentType ?? "").toLowerCase() !== "image/jpeg") {
    return failure("upload_content_mismatch");
  }
  const head = await storage.readRange(key, 0, Math.min(HEAD_BYTES, info.size - 1));
  const image = head === null ? null : inspectImage(head);
  if (image === null || image.mime !== "image/jpeg") return failure("upload_content_mismatch");
  if (image.width > spec.maxWidth || !sameShape(image, spec)) {
    return failure("upload_content_mismatch");
  }
  return { ok: true, bytes: info.size };
};
