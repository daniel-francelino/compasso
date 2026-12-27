import { z } from "zod";
import { logError } from "@/lib/shared/logger";
import { PublishErrorCode } from "@/lib/shared/social/publish-codes";

export const INSTAGRAM_API_VERSION = "v27.0";
export const GRAPH_BASE = `https://graph.facebook.com/${INSTAGRAM_API_VERSION}`;

export type MetaFailure = {
  ok: false;
  code: PublishErrorCode;
  provider: string;
  transient: boolean;
  accessDenied: boolean;
};

export type MetaResult<T> = { ok: true; data: T } | MetaFailure;

const errorBodySchema = z.object({
  error: z
    .object({
      message: z.string().optional(),
      code: z.number().optional(),
      error_subcode: z.number().optional(),
    })
    .optional(),
});

const RATE_LIMIT_CODES = new Set([4, 17, 32, 613]);
const TOKEN_CODES = new Set([102, 190]);
const MEDIA_DOWNLOAD_CODES = new Set([9004, 9007]);
const MAX_POSTS_SUBCODE = 2207042;
const PERMISSION_CODE = 10;
const PERMISSION_CODES_FROM = 200;
const PERMISSION_CODES_TO = 299;
const OBJECT_CODE = 100;
const OBJECT_ACCESS_SUBCODE = 33;
const PROVIDER_LIMIT = 200;
const HTTP_UNAUTHORIZED = 401;
const HTTP_SERVER_ERROR = 500;
const REQUEST_TIMEOUT_MS = 20_000;
export const UNREADABLE_REPLY = "invalid_response";

const failure = (
  code: PublishErrorCode,
  provider: string,
  transient: boolean,
  accessDenied = false,
): MetaFailure => ({
  ok: false,
  code,
  provider: provider.slice(0, PROVIDER_LIMIT),
  transient,
  accessDenied,
});

const isAccessError = (code: number | undefined, subcode: number | undefined): boolean => {
  if (code === undefined) return false;
  if (code === OBJECT_CODE) return subcode === OBJECT_ACCESS_SUBCODE;
  const inRange = code >= PERMISSION_CODES_FROM && code <= PERMISSION_CODES_TO;
  return code === PERMISSION_CODE || inRange;
};

export const classifyFailure = (status: number, body: unknown): MetaFailure => {
  const parsed = errorBodySchema.safeParse(body);
  const error = parsed.success ? parsed.data.error : undefined;
  const code = error?.code;
  const subcode = error?.error_subcode;
  const provider = `${code ?? status}/${subcode ?? 0} ${error?.message ?? ""}`.trim();
  const isToken = code !== undefined && TOKEN_CODES.has(code);
  if (status === HTTP_UNAUTHORIZED || isToken) {
    return failure(PublishErrorCode.ConnectionExpired, provider, false);
  }
  if (subcode === MAX_POSTS_SUBCODE) return failure(PublishErrorCode.LimitReached, provider, false);
  if (code !== undefined && RATE_LIMIT_CODES.has(code)) {
    return failure(PublishErrorCode.Unavailable, provider, true);
  }
  if (code !== undefined && MEDIA_DOWNLOAD_CODES.has(code)) {
    return failure(PublishErrorCode.MediaNotReady, provider, false);
  }
  if (status >= HTTP_SERVER_ERROR) return failure(PublishErrorCode.Unavailable, provider, true);
  return failure(PublishErrorCode.Rejected, provider, false, isAccessError(code, subcode));
};

const respond = async <T>(
  response: Response,
  path: string,
  schema: z.ZodType<T>,
): Promise<MetaResult<T>> => {
  const json: unknown = await response.json().catch(() => null);
  if (!response.ok) return classifyFailure(response.status, json);
  const parsed = schema.safeParse(json);
  if (parsed.success) return { ok: true, data: parsed.data };
  logError("instagram: unexpected response shape", path);
  return failure(PublishErrorCode.Rejected, UNREADABLE_REPLY, false);
};

const networkFailure = (path: string, error: unknown): MetaFailure => {
  logError("instagram: request failed", path, error instanceof Error ? error.name : "unknown");
  return failure(PublishErrorCode.Unavailable, "network", true);
};

export const graphGet = async <T>(
  url: string,
  token: string | null,
  params: Record<string, string>,
  schema: z.ZodType<T>,
): Promise<MetaResult<T>> => {
  const target = new URL(url);
  for (const [key, value] of Object.entries(params)) target.searchParams.set(key, value);
  if (token !== null) target.searchParams.set("access_token", token);
  try {
    const response = await fetch(target, {
      method: "GET",
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
    return await respond(response, target.pathname, schema);
  } catch (error) {
    return networkFailure(target.pathname, error);
  }
};

export const graphPost = async <T>(
  url: string,
  token: string,
  params: Record<string, string>,
  schema: z.ZodType<T>,
): Promise<MetaResult<T>> => {
  const target = new URL(url);
  try {
    const response = await fetch(target, {
      method: "POST",
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      headers: {
        authorization: `Bearer ${token}`,
        "content-type": "application/x-www-form-urlencoded",
      },
      body: new URLSearchParams(params),
    });
    return await respond(response, target.pathname, schema);
  } catch (error) {
    return networkFailure(target.pathname, error);
  }
};
