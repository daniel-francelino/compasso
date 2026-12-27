import { z } from "zod";
import { logError } from "@/lib/shared/logger";
import { sanitizeMetaMessage } from "@/lib/shared/social/meta-log";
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
const TOO_FEW_VIEWERS = /not enough viewers/i;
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

export const isTooFewViewers = (failed: MetaFailure): boolean =>
  failed.provider.startsWith(`${PERMISSION_CODE}/`) && TOO_FEW_VIEWERS.test(failed.provider);

const errorOf = (body: unknown) => {
  const parsed = errorBodySchema.safeParse(body);
  return parsed.success ? parsed.data.error : undefined;
};

export const classifyFailure = (
  status: number,
  body: unknown,
  secrets: string[] = [],
): MetaFailure => {
  const error = errorOf(body);
  const code = error?.code;
  const subcode = error?.error_subcode;
  const message = sanitizeMetaMessage(error?.message ?? "", secrets);
  const provider = `${code ?? status}/${subcode ?? 0} ${message}`.trim();
  const tooFewViewers = code === PERMISSION_CODE && TOO_FEW_VIEWERS.test(message);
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
  const accessDenied = !tooFewViewers && isAccessError(code, subcode);
  return failure(PublishErrorCode.Rejected, provider, false, accessDenied);
};

const logFailedCall = (
  path: string,
  status: number,
  body: unknown,
  secrets: string[] = [],
): void => {
  const error = errorOf(body);
  const message = sanitizeMetaMessage(error?.message ?? "", secrets);
  logError(
    `meta: call failed path=${path} status=${status} code=${error?.code ?? "none"} subcode=${error?.error_subcode ?? "none"} message=${message}`,
  );
};

const respond = async <T>(
  response: Response,
  path: string,
  schema: z.ZodType<T>,
  secrets: string[],
): Promise<MetaResult<T>> => {
  const json: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    logFailedCall(path, response.status, json, secrets);
    return classifyFailure(response.status, json, secrets);
  }
  const parsed = schema.safeParse(json);
  if (parsed.success) return { ok: true, data: parsed.data };
  logError(`meta: unexpected response shape path=${path} status=${response.status}`);
  return failure(PublishErrorCode.Rejected, UNREADABLE_REPLY, false);
};

const networkFailure = (path: string, error: unknown): MetaFailure => {
  const name = error instanceof Error ? error.name : "unknown";
  logError(`meta: request failed path=${path} error=${name}`);
  return failure(PublishErrorCode.Unavailable, "network", true);
};

const secretsOf = (token: string | null, params: Record<string, string>): string[] =>
  [token, params["client_secret"], params["code"]].filter(
    (value): value is string => typeof value === "string",
  );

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
    return await respond(response, target.pathname, schema, secretsOf(token, params));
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
    return await respond(response, target.pathname, schema, secretsOf(token, params));
  } catch (error) {
    return networkFailure(target.pathname, error);
  }
};
