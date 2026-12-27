import type { BrowserStorage, BrowserUploadResult } from "@/lib/shared/storage/types";

const STALL_TIMEOUT_MS = 90_000;

export const browserStorage = (): BrowserStorage => ({
  async download(url) {
    try {
      const response = await fetch(url);
      return response.ok ? await response.blob() : null;
    } catch {
      return null;
    }
  },
  upload(target, body, contentType, onProgress) {
    return new Promise<BrowserUploadResult>((resolve) => {
      const request = new XMLHttpRequest();
      request.open("PUT", target.url);
      request.setRequestHeader("Content-Type", contentType);
      let stall = setTimeout(() => request.abort(), STALL_TIMEOUT_MS);
      request.onloadend = () => clearTimeout(stall);
      request.upload.onprogress = (event) => {
        clearTimeout(stall);
        stall = setTimeout(() => request.abort(), STALL_TIMEOUT_MS);
        if (onProgress && event.lengthComputable) onProgress(event.loaded / event.total);
      };
      request.onload = () =>
        resolve(
          request.status >= 200 && request.status < 300
            ? { ok: true }
            : { ok: false, status: request.status },
        );
      request.onerror = () => resolve({ ok: false, status: 0 });
      request.onabort = () => resolve({ ok: false, status: 0 });
      request.send(body);
    });
  },
});
