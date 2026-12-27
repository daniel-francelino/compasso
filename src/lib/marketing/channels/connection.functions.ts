import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import {
  type ChannelConnection,
  brandIdSchema,
  completeConnectionSchema,
  connectionRowSchema,
  connectionSettingsSchema,
  disconnectSchema,
  startConnectionSchema,
  testConnectionSchema,
  toConnection,
} from "@/lib/marketing/channels/connection-schemas";
import { Action } from "@/lib/shared/auth/actions";
import { requireActionServer } from "@/lib/shared/auth/server-guards.server";
import { instagramConfig } from "@/lib/shared/env.server";
import { logInfo } from "@/lib/shared/logger";
import { type Result, denied, fail, invalid, parseOutput } from "@/lib/shared/server-utils";
import { type StoredAccount, storeConnection } from "@/lib/shared/jobs/connection-store.server";
import { probeConnection } from "@/lib/shared/jobs/connection-test.server";
import { chooseAccount } from "@/lib/shared/social/account-choice";
import {
  exchangeCode,
  getGrantedScopes,
  getProfile,
  instagramAuthorizeUrl,
  listAccounts,
} from "@/lib/shared/social/instagram.server";
import { signState, verifyState } from "@/lib/shared/social/oauth-state.server";
import { encryptToken } from "@/lib/shared/social/token-crypto.server";

const NOT_CONFIGURED = "A integração com o Instagram ainda não foi configurada.";
const EXPIRED_LINK = "Este pedido de conexão expirou. Tente conectar de novo.";
const REFUSED = "O Instagram não autorizou a conexão. Tente de novo.";

const logConnectStep = (step: string, outcome: string): void => {
  logInfo(`instagram connect: step=${step} ${outcome}`);
};

const listSchema = z.object({ connections: z.array(connectionRowSchema) });
const listedSchema = z.array(z.object({ channel_id: z.string() }));

export const listChannelConnections = createServerFn({ method: "GET" })
  .validator(brandIdSchema)
  .handler(async ({ data }): Promise<Result<{ connections: ChannelConnection[] }>> => {
    const caller = await requireActionServer(Action.Channels.View);
    if (caller === null) return denied;
    const { data: rows, error } = await caller.supabase.rpc("channel_connection_list", {
      p_brand: data.brandId,
    });
    if (error) return fail(error);
    const parsed = parseOutput(listSchema, { connections: rows });
    return parsed.ok ? { ok: true, connections: parsed.connections.map(toConnection) } : parsed;
  });

export const startInstagramConnection = createServerFn({ method: "POST" })
  .validator(startConnectionSchema)
  .handler(async ({ data }): Promise<Result<{ url: string }>> => {
    const caller = await requireActionServer(Action.Channels.Connect);
    if (caller === null) return denied;
    const config = instagramConfig();
    if (config === null) return invalid(NOT_CONFIGURED);
    const state = signState({ channelId: data.channelId, userId: caller.userId }, config.appSecret);
    return { ok: true, url: instagramAuthorizeUrl(config, state) };
  });

export const completeInstagramConnection = createServerFn({ method: "POST" })
  .validator(completeConnectionSchema)
  .handler(async ({ data }): Promise<Result<StoredAccount>> => {
    const caller = await requireActionServer(Action.Channels.Connect);
    if (caller === null) return denied;
    const config = instagramConfig();
    if (config === null) return invalid(NOT_CONFIGURED);
    const state = verifyState(data.state, config.appSecret);
    if (state === null || state.userId !== caller.userId) {
      logConnectStep("state", "failed reason=invalid_or_expired");
      return invalid(EXPIRED_LINK);
    }

    const { data: channel, error } = await caller.supabase
      .from("channels")
      .select("profile_name, profile_url, external_id")
      .eq("id", state.channelId)
      .maybeSingle();
    if (error) return fail(error);
    if (channel === null) return fail({ message: "not_found" });
    const exchanged = await exchangeCode(config, data.code);
    if (!exchanged.ok) {
      logConnectStep("code_exchange", "failed");
      return invalid(REFUSED);
    }
    logConnectStep("code_exchange", `ok expiry=${exchanged.data.expiresAt ? "set" : "none"}`);
    const accounts = await listAccounts(exchanged.data.token);
    if (!accounts.ok) {
      logConnectStep("account_list", "failed");
      return invalid(REFUSED);
    }
    logConnectStep("account_list", `ok accounts=${accounts.data.length}`);
    const choice = chooseAccount(accounts.data, {
      profileName: channel.profile_name,
      profileUrl: channel.profile_url,
      externalId: channel.external_id,
    });
    if (!choice.ok) {
      logConnectStep("account_match", `failed reason=${choice.code}`);
      return fail({ message: choice.code });
    }
    logConnectStep("account_match", "ok");
    const profile = await getProfile(exchanged.data.token, choice.account.id);
    if (!profile.ok) {
      logConnectStep("profile", "failed");
      return invalid(REFUSED);
    }
    const sealed = encryptToken(exchanged.data.token, config.tokenKey);
    if (sealed === null) {
      logConnectStep("token_encryption", "failed");
      return invalid(NOT_CONFIGURED);
    }
    const scopes = await getGrantedScopes(exchanged.data.token);

    const stored = await storeConnection({
      channelId: state.channelId,
      actorId: caller.userId,
      accountId: profile.data.accountId,
      username: profile.data.username,
      displayName: profile.data.displayName,
      followersCount: profile.data.followersCount,
      tokenEncrypted: sealed,
      expiresAt: exchanged.data.expiresAt,
      scopes,
    });
    logConnectStep("store", stored.ok ? `ok scopes=${scopes.join(",") || "none"}` : "failed");
    return stored;
  });

export const saveConnectionSettings = createServerFn({ method: "POST" })
  .validator(connectionSettingsSchema)
  .handler(async ({ data }): Promise<Result> => {
    const caller = await requireActionServer(Action.Channels.Connect);
    if (caller === null) return denied;
    const { error } = await caller.supabase.rpc("channel_connection_settings", {
      p_channel: data.channelId,
      p_auto_publish_default: data.autoPublishDefault,
      p_collect_metrics: data.collectMetrics,
      p_expected_version: data.expectedVersion,
    });
    if (error) return fail(error);
    return { ok: true };
  });

export const disconnectChannel = createServerFn({ method: "POST" })
  .validator(disconnectSchema)
  .handler(async ({ data }): Promise<Result> => {
    const caller = await requireActionServer(Action.Channels.Connect);
    if (caller === null) return denied;
    const { error } = await caller.supabase.rpc("channel_connection_disconnect", {
      p_channel: data.channelId,
    });
    if (error) return fail(error);
    return { ok: true };
  });

export const testChannelConnection = createServerFn({ method: "POST" })
  .validator(testConnectionSchema)
  .handler(async ({ data }): Promise<Result<{ username: string; followers: number | null }>> => {
    const caller = await requireActionServer(Action.Channels.Connect);
    if (caller === null) return denied;
    const { data: listed, error } = await caller.supabase.rpc("channel_connection_list", {
      p_brand: data.brandId,
    });
    if (error) return fail(error);
    const known = listedSchema.safeParse(listed);
    if (!known.success || !known.data.some((row) => row.channel_id === data.channelId)) {
      return fail({ message: "not_found" });
    }
    return probeConnection(data.channelId);
  });
