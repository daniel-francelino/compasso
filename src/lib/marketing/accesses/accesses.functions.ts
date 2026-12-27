import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { Action } from "@/lib/shared/auth/actions";
import { requireActionServer } from "@/lib/shared/auth/server-guards.server";
import { accessVaultKey } from "@/lib/shared/env.server";
import { type Result, denied, fail, parseOutput } from "@/lib/shared/server-utils";
import { decryptToken, encryptToken } from "@/lib/shared/social/token-crypto.server";
import { accessIdSchema, listAccessesSchema, saveAccessSchema } from "./schemas";

export type AccessRow = {
  id: string;
  service: string;
  login: string | null;
  url: string | null;
  notes: string | null;
  hasPassword: boolean;
  version: number;
};

const savedSchema = z.object({ id: z.string().uuid(), version: z.number().int() });

const secretChange = (
  password: string | undefined,
  remove: boolean,
): { secret_cipher?: string | null } | null => {
  if (password === undefined || password === "") return remove ? { secret_cipher: null } : {};
  const key = accessVaultKey();
  const cipher = key === null ? null : encryptToken(password, key);
  return cipher === null ? null : { secret_cipher: cipher };
};

export const listAccesses = createServerFn({ method: "GET" })
  .validator(listAccessesSchema)
  .handler(async ({ data }): Promise<Result<{ accesses: AccessRow[] }>> => {
    const caller = await requireActionServer(Action.Accesses.View);
    if (caller === null) return denied;

    const { data: rows, error } = await caller.supabase
      .from("brand_accesses")
      .select("id, service, login, url, notes, has_secret, version")
      .eq("brand_id", data.brandId)
      .order("service")
      .order("created_at");
    if (error) return fail(error);
    return {
      ok: true,
      accesses: rows.map((row) => ({
        id: row.id,
        service: row.service,
        login: row.login,
        url: row.url,
        notes: row.notes,
        hasPassword: row.has_secret === true,
        version: row.version,
      })),
    };
  });

export const saveAccess = createServerFn({ method: "POST" })
  .validator(saveAccessSchema)
  .handler(async ({ data }): Promise<Result<{ id: string; version: number }>> => {
    const caller = await requireActionServer(Action.Accesses.Manage);
    if (caller === null) return denied;

    const secret = secretChange(data.password, data.removePassword === true);
    if (secret === null) return fail({ message: "access_vault_not_configured" });

    const { data: row, error } = await caller.supabase.rpc("brand_access_save", {
      p_access: {
        ...(data.id === undefined ? {} : { id: data.id }),
        brand_id: data.brandId,
        service: data.service,
        login: data.login ?? null,
        url: data.url ?? null,
        notes: data.notes ?? null,
        ...secret,
        ...(data.expectedVersion === undefined ? {} : { expected_version: data.expectedVersion }),
      },
    });
    if (error) return fail(error);
    const saved = parseOutput(savedSchema, row);
    return saved.ok ? { ok: true, id: saved.id, version: saved.version } : saved;
  });

export const deleteAccess = createServerFn({ method: "POST" })
  .validator(accessIdSchema)
  .handler(async ({ data }): Promise<Result> => {
    const caller = await requireActionServer(Action.Accesses.Manage);
    if (caller === null) return denied;
    const { error } = await caller.supabase.rpc("brand_access_delete", { p_access: data.id });
    if (error) return fail(error);
    return { ok: true };
  });

export const revealAccessPassword = createServerFn({ method: "POST" })
  .validator(accessIdSchema)
  .handler(async ({ data }): Promise<Result<{ password: string }>> => {
    const caller = await requireActionServer(Action.Accesses.Reveal);
    if (caller === null) return denied;
    const key = accessVaultKey();
    if (key === null) return fail({ message: "access_vault_not_configured" });
    const { data: cipher, error } = await caller.supabase.rpc("brand_access_reveal", {
      p_access: data.id,
    });
    if (error) return fail(error);
    const password = typeof cipher === "string" ? decryptToken(cipher, key) : null;
    if (password === null) return fail({ message: "access_secret_unreadable" });
    return { ok: true, password };
  });
