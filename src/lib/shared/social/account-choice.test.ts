import { describe, expect, it } from "vitest";
import { AccountRefusal, chooseAccount } from "@/lib/shared/social/account-choice";

const aurora = { id: "111", username: "aurora.cafe" };
const other = { id: "222", username: "outra.marca" };
const both = [aurora, other];

const channel = { profileName: "Café Aurora", profileUrl: null, externalId: null };
const mismatch = { ok: false, code: AccountRefusal.Mismatch };
const notIdentified = { ok: false, code: AccountRefusal.NotIdentified };

describe("chooseAccount", () => {
  it("does not take a single account that does not match", () => {
    expect(chooseAccount([other], channel)).toEqual(notIdentified);
    expect(chooseAccount([other], { ...channel, profileName: "aurora.cafe" })).toEqual(
      notIdentified,
    );
    expect(chooseAccount([], channel)).toEqual(notIdentified);
  });

  it("matches a numeric external id against the account id", () => {
    expect(chooseAccount(both, { ...channel, externalId: "222" })).toEqual({
      ok: true,
      account: other,
    });
  });

  it("matches the profile link, then the external id, then the name", () => {
    const expected = { ok: true, account: aurora };
    const profileUrl = "https://www.instagram.com/Aurora.Cafe/?hl=pt";
    expect(chooseAccount(both, { ...channel, profileUrl })).toEqual(expected);
    expect(chooseAccount(both, { ...channel, externalId: "@aurora.cafe" })).toEqual(expected);
    expect(chooseAccount(both, { ...channel, profileName: "@AURORA.cafe" })).toEqual(expected);
  });

  it("lets the stronger identifier win over a conflicting weaker one", () => {
    const profileUrl = "https://instagram.com/aurora.cafe";
    expect(
      chooseAccount(both, { profileName: "outra.marca", profileUrl, externalId: "222" }),
    ).toEqual({ ok: true, account: other });
    expect(
      chooseAccount(both, { profileName: "outra.marca", profileUrl, externalId: "outra.marca" }),
    ).toEqual({ ok: true, account: aurora });
  });

  it("refuses when the stronger identifier does not match, even if a weaker one does", () => {
    const profileUrl = "https://instagram.com/aurora.cafe";
    expect(chooseAccount(both, { ...channel, profileUrl, externalId: "999" })).toEqual(mismatch);
    expect(
      chooseAccount([other], { profileName: "outra.marca", profileUrl, externalId: null }),
    ).toEqual(mismatch);
    expect(
      chooseAccount([other], { ...channel, profileName: "outra.marca", externalId: "aurora.cafe" }),
    ).toEqual(mismatch);
  });

  it("ignores links that do not name a profile", () => {
    for (const profileUrl of ["https://example.com/outra.marca", "https://instagram.com/p/abc/"]) {
      expect(chooseAccount(both, { ...channel, profileUrl })).toEqual(notIdentified);
    }
  });
});
