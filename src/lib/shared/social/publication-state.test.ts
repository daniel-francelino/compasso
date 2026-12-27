import { describe, expect, it } from "vitest";
import { dbErrorMessage } from "@/lib/shared/auth/errors";
import { AutoPublishState, PublicationStatus, PublishMode, PublishedVia } from "@/lib/shared/enums";
import {
  type PublicationInput,
  PublicationAction,
  PublicationState,
  publicationStateOf,
} from "@/lib/shared/social/publication-state";
import { PublishErrorCode } from "@/lib/shared/social/publish-codes";

const waiting: PublicationInput = {
  publicationStatus: PublicationStatus.Planned,
  publishedVia: null,
  mode: PublishMode.Automatic,
  state: null,
  lastErrorCode: null,
  connected: true,
  approved: true,
};

const failed = (lastErrorCode: string, connected = true) =>
  publicationStateOf({ ...waiting, state: AutoPublishState.Failed, lastErrorCode, connected });

describe("publicationStateOf", () => {
  it("asks to connect a channel that was never connected", () => {
    const view = publicationStateOf({ ...waiting, connected: false, hasConnection: false });
    expect(view).toMatchObject({
      message: "O Instagram deste canal não está conectado. Conecte para publicar automaticamente.",
      action: PublicationAction.Connect,
    });
  });

  it.each<[string, Partial<PublicationInput>, PublicationState | null, PublicationAction | null]>([
    ["waiting", {}, PublicationState.Waiting, PublicationAction.PublishNow],
    ["not approved", { approved: false }, PublicationState.AwaitingApproval, null],
    ["publishing", { state: AutoPublishState.Publishing }, PublicationState.Publishing, null],
    [
      "published by the app",
      {
        publicationStatus: PublicationStatus.PublishedManually,
        publishedVia: PublishedVia.InstagramApi,
      },
      PublicationState.Published,
      PublicationAction.View,
    ],
    [
      "recorded by hand",
      { publicationStatus: PublicationStatus.PublishedManually },
      PublicationState.PublishedManually,
      null,
    ],
    [
      "cancelled",
      { publicationStatus: PublicationStatus.Cancelled },
      PublicationState.Cancelled,
      null,
    ],
    ["manual row", { mode: PublishMode.Manual }, null, null],
    ["disconnected", { connected: false }, null, PublicationAction.Reconnect],
    [
      "disconnected manual row",
      { connected: false, mode: PublishMode.Manual },
      null,
      PublicationAction.Reconnect,
    ],
  ])("%s", (_name, change, state, action) => {
    expect(publicationStateOf({ ...waiting, ...change })).toMatchObject({ state, action });
  });

  it.each(Object.values(PublishErrorCode))(
    "explains %s with one message and one action",
    (code) => {
      const result = failed(code);
      expect(result.message).toBeTruthy();
      expect(result.message).not.toContain(code);
      expect(result.message).not.toBe(dbErrorMessage({ message: "unknown" }));
      expect(result.action).not.toBeNull();
    },
  );

  it("asks to check Instagram when the post may be there", () => {
    for (const code of [PublishErrorCode.Uncertain, PublishErrorCode.Stuck]) {
      expect(failed(code)).toMatchObject({
        state: PublicationState.NeedsAttention,
        action: PublicationAction.CheckInstagram,
      });
    }
  });

  it("asks to reconnect while the connection is lost", () => {
    expect(failed(PublishErrorCode.ConnectionExpired, false)).toMatchObject({
      state: PublicationState.Failed,
      action: PublicationAction.Reconnect,
    });
  });

  it("never shows an unknown internal code", () => {
    expect(failed("something_internal").message).toBe(dbErrorMessage({ message: "unknown" }));
  });

  it("says that a post held by the daily limit goes out by itself", () => {
    const result = publicationStateOf({
      ...waiting,
      lastErrorCode: PublishErrorCode.LimitReached,
    });
    expect(result.message).toContain("Será publicado automaticamente.");
    expect(result.action).toBeNull();
  });
});
