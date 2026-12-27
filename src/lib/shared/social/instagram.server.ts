import { z } from "zod";
import type { InstagramConfig } from "@/lib/shared/env.server";
import { GRAPH_BASE, type MetaResult, graphGet } from "@/lib/shared/social/graph.server";
import { PublishErrorCode } from "@/lib/shared/social/publish-codes";
import { nowDate, plusMs } from "@/lib/shared/dates";

const AUTHORIZE_URL = "https://www.facebook.com/dialog/oauth";
const CODE_EXCHANGE_URL = `${GRAPH_BASE}/oauth/access_token`;
const ACCOUNT_PAGE_LIMIT = 5;
const GRANTED = "granted";
const BASIC_SCOPE = "instagram_basic";

export const instagramAuthorizeUrl = (config: InstagramConfig, state: string): string => {
  const url = new URL(AUTHORIZE_URL);
  url.searchParams.set("client_id", config.appId);
  url.searchParams.set("config_id", config.configId);
  url.searchParams.set("redirect_uri", config.redirectUri);
  url.searchParams.set("response_type", "code");
  url.searchParams.set("override_default_response_type", "true");
  url.searchParams.set("state", state);
  return url.toString();
};

const tokenSchema = z.object({
  access_token: z.string().min(1),
  expires_in: z.number().int().nonnegative().nullish(),
});

const accountsSchema = z.object({
  data: z.array(z.object({ id: z.string().min(1), username: z.string().optional() })),
  paging: z
    .object({
      cursors: z.object({ after: z.string().optional() }).optional(),
      next: z.string().optional(),
    })
    .optional(),
});

const profileSchema = z.object({
  username: z.string().min(1),
  name: z.string().optional(),
  followers_count: z.number().int().nonnegative().optional(),
});

const permissionsSchema = z.object({
  data: z.array(z.object({ permission: z.string(), status: z.string() })),
});

export type InstagramToken = { token: string; expiresAt: Date | null };

export type InstagramAccount = { id: string; username: string | null };

export type InstagramProfile = {
  accountId: string;
  username: string;
  displayName: string | null;
  followersCount: number | null;
};

const expiryOf = (seconds: number | null | undefined): Date | null =>
  seconds ? plusMs(nowDate(), seconds * 1000) : null;

export const exchangeCode = async (
  config: InstagramConfig,
  code: string,
): Promise<MetaResult<InstagramToken>> => {
  const result = await graphGet(
    CODE_EXCHANGE_URL,
    null,
    {
      client_id: config.appId,
      client_secret: config.appSecret,
      redirect_uri: config.redirectUri,
      code,
    },
    tokenSchema,
  );
  if (!result.ok) return result;
  return {
    ok: true,
    data: { token: result.data.access_token, expiresAt: expiryOf(result.data.expires_in) },
  };
};

export const listAccounts = async (token: string): Promise<MetaResult<InstagramAccount[]>> => {
  const accounts: InstagramAccount[] = [];
  let after: string | undefined;
  for (let page = 0; page < ACCOUNT_PAGE_LIMIT; page += 1) {
    const result = await graphGet(
      `${GRAPH_BASE}/me/assigned_instagram_accounts`,
      token,
      { fields: "id,username", ...(after === undefined ? {} : { after }) },
      accountsSchema,
    );
    if (!result.ok) return result;
    accounts.push(
      ...result.data.data.map((item) => ({ id: item.id, username: item.username ?? null })),
    );
    if (!result.data.paging?.next) return { ok: true, data: accounts };
    after = result.data.paging.cursors?.after;
    if (after === undefined) break;
  }
  return {
    ok: false,
    code: PublishErrorCode.Rejected,
    provider: "incomplete_account_list",
    transient: false,
    accessDenied: false,
  };
};

export const getGrantedScopes = async (token: string): Promise<string[]> => {
  const result = await graphGet(`${GRAPH_BASE}/me/permissions`, token, {}, permissionsSchema);
  if (!result.ok) return [];
  const granted = result.data.data
    .filter((item) => item.status === GRANTED)
    .map((item) => item.permission);
  return granted.includes(BASIC_SCOPE) ? granted : [];
};

export const getProfile = async (
  token: string,
  accountId: string,
): Promise<MetaResult<InstagramProfile>> => {
  const result = await graphGet(
    `${GRAPH_BASE}/${accountId}`,
    token,
    { fields: "username,name,followers_count" },
    profileSchema,
  );
  if (!result.ok) return result;
  return {
    ok: true,
    data: {
      accountId,
      username: result.data.username,
      displayName: result.data.name ?? null,
      followersCount: result.data.followers_count ?? null,
    },
  };
};
