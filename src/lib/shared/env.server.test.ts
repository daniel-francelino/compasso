import { afterEach, describe, expect, it, vi } from "vitest";
import { instagramConfig } from "@/lib/shared/env.server";

const configure = (redirectUri: string): void => {
  vi.stubEnv("META_APP_ID", "app");
  vi.stubEnv("META_APP_SECRET", "secret");
  vi.stubEnv("META_CONFIG_ID", "cfg");
  vi.stubEnv("META_REDIRECT_URI", redirectUri);
  vi.stubEnv("CHANNEL_TOKEN_KEY", "key");
};

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("instagramConfig", () => {
  it("accepts a redirect URI that ends with the callback route", () => {
    configure("https://app.example/admin/marketing/instagram/callback");
    expect(instagramConfig()).not.toBeNull();
  });

  it("refuses a redirect URI that points elsewhere", () => {
    configure("https://app.example/admin");
    expect(instagramConfig()).toBeNull();
  });
});
