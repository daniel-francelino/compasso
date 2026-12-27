import type { InstagramAccount } from "@/lib/shared/social/instagram.server";

const PROFILE_HOSTS = new Set(["instagram.com", "www.instagram.com"]);
const HANDLE_PATTERN = /^[a-z0-9._]+$/;

export type ChannelIdentity = {
  profileName: string;
  profileUrl: string | null;
  externalId: string | null;
};

const normalize = (value: string): string => value.trim().replace(/^@/, "").toLowerCase();

const handleFromUrl = (value: string | null): string => {
  if (value === null || !URL.canParse(value)) return "";
  const url = new URL(value);
  if (!PROFILE_HOSTS.has(url.hostname)) return "";
  return url.pathname.split("/")[1] ?? "";
};

export const channelHandles = (channel: ChannelIdentity): Set<string> =>
  new Set(
    [channel.profileName, handleFromUrl(channel.profileUrl), channel.externalId ?? ""]
      .map(normalize)
      .filter((handle) => HANDLE_PATTERN.test(handle)),
  );

export const chooseAccount = (
  accounts: InstagramAccount[],
  handles: Set<string>,
): InstagramAccount | null => {
  const [only, ...others] = accounts;
  if (only !== undefined && others.length === 0) return only;
  const matches = accounts.filter(
    (account) => account.username !== null && handles.has(normalize(account.username)),
  );
  return matches.length === 1 ? (matches[0] ?? null) : null;
};
