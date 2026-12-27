import type { InstagramAccount } from "@/lib/shared/social/instagram.server";

const PROFILE_HOSTS = new Set(["instagram.com", "www.instagram.com"]);
const RESERVED_PATHS = new Set(["p", "reel", "reels", "stories", "explore"]);
const HANDLE_PATTERN = /^[a-z0-9._]+$/;
const NUMERIC_PATTERN = /^\d+$/;

export type ChannelIdentity = {
  profileName: string;
  profileUrl: string | null;
  externalId: string | null;
};

export const AccountRefusal = {
  Mismatch: "instagram_account_mismatch",
  NotIdentified: "instagram_account_not_identified",
} as const;
export type AccountRefusal = (typeof AccountRefusal)[keyof typeof AccountRefusal];

export type AccountChoice =
  { ok: true; account: InstagramAccount } | { ok: false; code: AccountRefusal };

const normalize = (value: string): string => value.trim().replace(/^@/, "").toLowerCase();

const usableHandle = (value: string): string | null => {
  const handle = normalize(value);
  return HANDLE_PATTERN.test(handle) ? handle : null;
};

const handleFromUrl = (value: string | null): string | null => {
  if (value === null || !URL.canParse(value)) return null;
  const url = new URL(value);
  if (!PROFILE_HOSTS.has(url.hostname)) return null;
  const handle = usableHandle(url.pathname.split("/")[1] ?? "");
  return handle === null || RESERVED_PATHS.has(handle) ? null : handle;
};

const chosen = (account: InstagramAccount | undefined, code: AccountRefusal): AccountChoice =>
  account === undefined ? { ok: false, code } : { ok: true, account };

const withHandle = (accounts: InstagramAccount[], handle: string): InstagramAccount | undefined =>
  accounts.find((account) => account.username !== null && normalize(account.username) === handle);

export const chooseAccount = (
  accounts: InstagramAccount[],
  channel: ChannelIdentity,
): AccountChoice => {
  const externalId = channel.externalId?.trim() ?? "";
  if (NUMERIC_PATTERN.test(externalId)) {
    const byId = accounts.find((account) => account.id === externalId);
    return chosen(byId, AccountRefusal.Mismatch);
  }
  const strong = handleFromUrl(channel.profileUrl) ?? usableHandle(externalId);
  if (strong !== null) return chosen(withHandle(accounts, strong), AccountRefusal.Mismatch);
  const name = usableHandle(channel.profileName);
  const byName = name === null ? undefined : withHandle(accounts, name);
  return chosen(byName, AccountRefusal.NotIdentified);
};
