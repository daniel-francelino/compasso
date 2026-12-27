const DERIVATIVE_QUALITY = 0.82;
const PUBLISH_QUALITIES = [0.92, 0.85, 0.75, 0.65];

const encode = (
  canvas: HTMLCanvasElement,
  type: string,
  quality = DERIVATIVE_QUALITY,
): Promise<Blob | null> => new Promise((resolve) => canvas.toBlob(resolve, type, quality));

const flatten = (canvas: HTMLCanvasElement): HTMLCanvasElement | null => {
  const flat = document.createElement("canvas");
  flat.width = canvas.width;
  flat.height = canvas.height;
  const context = flat.getContext("2d");
  if (!context) return null;
  context.fillStyle = "white";
  context.fillRect(0, 0, flat.width, flat.height);
  context.drawImage(canvas, 0, 0);
  return flat;
};

const encodeDerivative = async (canvas: HTMLCanvasElement): Promise<Blob | null> => {
  const webp = await encode(canvas, "image/webp");
  if (webp?.type === "image/webp") return webp;
  const flat = flatten(canvas);
  return flat === null ? null : encode(flat, "image/jpeg");
};

export const imagePixels = async (file: Blob): Promise<number | null> => {
  try {
    const bitmap = await createImageBitmap(file);
    const pixels = bitmap.width * bitmap.height;
    bitmap.close();
    return pixels;
  } catch {
    return null;
  }
};

const drawScaled = async (
  file: Blob,
  scaleOf: (width: number, height: number) => number,
): Promise<HTMLCanvasElement | null> => {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, scaleOf(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(bitmap.width * scale));
  canvas.height = Math.max(1, Math.round(bitmap.height * scale));
  const context = canvas.getContext("2d");
  context?.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  return context ? canvas : null;
};

export const makeDerivative = async (file: Blob, maxSide: number): Promise<Blob | null> => {
  try {
    const canvas = await drawScaled(file, (width, height) => maxSide / Math.max(width, height));
    return canvas === null ? null : await encodeDerivative(canvas);
  } catch {
    return null;
  }
};

export const makePublishCopy = async (
  file: Blob,
  maxWidth: number,
  maxBytes: number,
): Promise<Blob | null> => {
  try {
    const canvas = await drawScaled(file, (width) => maxWidth / width);
    const flat = canvas === null ? null : flatten(canvas);
    if (flat === null) return null;
    for (const quality of PUBLISH_QUALITIES) {
      const blob = await encode(flat, "image/jpeg", quality);
      if (blob !== null && blob.size <= maxBytes) return blob;
    }
    return null;
  } catch {
    return null;
  }
};

export type VideoInfo = { width: number; height: number; durationMs: number; cover: Blob | null };

const VIDEO_INSPECT_TIMEOUT_MS = 10_000;
const MAX_DURATION_MS = 86_400_000;

const durationOf = (seconds: number): number =>
  Number.isFinite(seconds) ? Math.min(MAX_DURATION_MS, Math.round(seconds * 1000)) : 0;

export const inspectVideo = (file: Blob, coverSide: number): Promise<VideoInfo | null> =>
  new Promise((resolve) => {
    const url = URL.createObjectURL(file);
    const video = document.createElement("video");
    video.preload = "metadata";
    video.muted = true;
    video.playsInline = true;
    video.src = url;

    const timer = setTimeout(() => finish(null), VIDEO_INSPECT_TIMEOUT_MS);
    const finish = (value: VideoInfo | null) => {
      clearTimeout(timer);
      URL.revokeObjectURL(url);
      resolve(value);
    };

    const captureCover = () => {
      const width = video.videoWidth;
      const height = video.videoHeight;
      if (width <= 0 || height <= 0) {
        finish(null);
        return;
      }
      const scale = Math.min(1, coverSide / Math.max(width, height));
      const canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.round(width * scale));
      canvas.height = Math.max(1, Math.round(height * scale));
      const context = canvas.getContext("2d");
      context?.drawImage(video, 0, 0, canvas.width, canvas.height);
      const blank = context?.getImageData(0, 0, 1, 1).data[3] === 0;
      const info = { width, height, durationMs: durationOf(video.duration) };
      if (blank) {
        finish({ ...info, cover: null });
        return;
      }
      void encodeDerivative(canvas).then((cover) => finish({ ...info, cover }));
    };

    video.onerror = () => finish(null);
    video.onloadedmetadata = () => {
      const seconds = Number.isFinite(video.duration) ? Math.min(1, video.duration / 10) : 0.1;
      video.currentTime = Math.max(0.05, seconds);
    };
    video.onseeked = captureCover;
  });
