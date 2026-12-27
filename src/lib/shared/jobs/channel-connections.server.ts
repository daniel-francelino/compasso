import { z } from "zod";
import { ConnectionStatus } from "@/lib/shared/enums";
import { instagramConfig } from "@/lib/shared/env.server";
import { markConnectionLost } from "@/lib/shared/jobs/connection-token.server";
import { logError } from "@/lib/shared/logger";
import { adminClient } from "@/lib/shared/supabase/admin.server";
import { msBetween, nowDate } from "@/lib/shared/dates";

const WARN_WITHIN_DAYS = 7;

const dueSchema = z.array(
  z.object({
    channel_id: z.string().uuid(),
    token_expires_at: z.string(),
  }),
);

export type ExpiryResult = { ok: boolean; skipped: boolean; expiring: number; expired: number };

export const runChannelExpiry = async (): Promise<ExpiryResult> => {
  const result: ExpiryResult = { ok: true, skipped: false, expiring: 0, expired: 0 };
  if (instagramConfig() === null) return { ...result, skipped: true };
  const admin = adminClient();
  const { data, error } = await admin.rpc("channel_connections_to_renew", {
    p_within_days: WARN_WITHIN_DAYS,
  });
  const due = dueSchema.safeParse(data);
  if (error || !due.success) {
    logError("channel expiry: could not list connections", error?.code ?? "invalid_output");
    return { ...result, ok: false };
  }

  for (const connection of due.data) {
    if (msBetween(nowDate(), connection.token_expires_at) <= 0) {
      const lost = await markConnectionLost(admin, connection.channel_id);
      result.ok = result.ok && lost;
      result.expired += lost ? 1 : 0;
      continue;
    }
    const warned = await admin.rpc("channel_connection_failed", {
      p_channel: connection.channel_id,
      p_status: ConnectionStatus.Expiring,
      p_code: null,
    });
    if (warned.error) {
      logError("channel expiry: could not warn", warned.error.code);
      result.ok = false;
      continue;
    }
    result.expiring += 1;
  }
  return result;
};
