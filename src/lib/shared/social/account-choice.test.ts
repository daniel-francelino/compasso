import { describe, expect, it } from "vitest";
import { channelHandles, chooseAccount } from "@/lib/shared/social/account-choice";

const aurora = { id: "1", username: "aurora.cafe" };
const other = { id: "2", username: "outra.marca" };

const channel = { profileName: "Café Aurora", profileUrl: null, externalId: null };

describe("channelHandles", () => {
  it("reads the handle from the name, the URL and the external id", () => {
    const handles = channelHandles({
      profileName: "@Aurora.Cafe",
      profileUrl: "https://www.instagram.com/aurora_loja/?hl=pt",
      externalId: "aurora.antiga",
    });
    expect([...handles]).toEqual(["aurora.cafe", "aurora_loja", "aurora.antiga"]);
  });

  it("ignores names with spaces and URLs of other sites", () => {
    const handles = channelHandles({ ...channel, profileUrl: "https://example.com/aurora" });
    expect(handles.size).toBe(0);
  });
});

describe("chooseAccount", () => {
  it("takes the only account granted", () => {
    expect(chooseAccount([other], channelHandles(channel))).toEqual(other);
  });

  it("takes the single account that matches the channel", () => {
    const handles = channelHandles({ ...channel, profileName: "@AURORA.cafe" });
    expect(chooseAccount([other, aurora], handles)).toEqual(aurora);
  });

  it("refuses no account, no match and two matches", () => {
    const both = channelHandles({
      ...channel,
      profileName: "aurora.cafe",
      externalId: "outra.marca",
    });
    expect(chooseAccount([], both)).toBeNull();
    expect(chooseAccount([aurora, other], channelHandles(channel))).toBeNull();
    expect(chooseAccount([aurora, other], both)).toBeNull();
  });
});
