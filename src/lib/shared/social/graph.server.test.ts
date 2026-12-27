import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { logError } from "@/lib/shared/logger";
import {
  classifyFailure,
  graphGet,
  graphPost,
  isTooFewViewers,
} from "@/lib/shared/social/graph.server";

vi.mock("@/lib/shared/logger", () => ({ logError: vi.fn() }));

const TOKEN = "EAAGtokenValue123";
const SECRET = "app-secret-value";
const CODE = "one-time-code-value";
const LONG_TOKEN = "EAABsbCS1iHgBO7abcdefghij1234567890XYZabcdef";
const schema = z.object({ id: z.string() });

const failWith = (message: string) => {
  vi.stubGlobal("fetch", async () => {
    const error = { message, code: 100, error_subcode: 33 };
    return new Response(JSON.stringify({ error }), { status: 400 });
  });
};

const logged = (): string => JSON.stringify(vi.mocked(logError).mock.calls);

const echo = [
  `token ${TOKEN}`,
  `secret ${SECRET}`,
  `code=${CODE}`,
  `other ${LONG_TOKEN}`,
  "access_token=short123",
  "Bearer abc.def",
  "https://files.example/a.jpg?X-Amz-Signature=abc",
].join(" ");

const leaks = [TOKEN, SECRET, CODE, LONG_TOKEN, "short123", "abc.def", "X-Amz", "files.example"];

beforeEach(() => {
  vi.mocked(logError).mockClear();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("logging a failed call to Meta", () => {
  it("records path, status, codes and message of a read without any secret", async () => {
    failWith(`Bad request: ${echo}`);

    const result = await graphGet(
      "https://graph.facebook.com/v27.0/oauth/access_token",
      TOKEN,
      { client_secret: SECRET, code: CODE },
      schema,
    );

    expect(logged()).toContain(
      "path=/v27.0/oauth/access_token status=400 code=100 subcode=33 message=Bad request",
    );
    for (const secret of leaks) {
      expect(logged()).not.toContain(secret);
      expect(JSON.stringify(result)).not.toContain(secret);
    }
  });

  it("records a failed write without the token or the body", async () => {
    failWith(`Refused ${TOKEN}`);

    await graphPost(
      "https://graph.facebook.com/v27.0/17/media",
      TOKEN,
      { caption: "private caption" },
      schema,
    );

    expect(logged()).toContain("path=/v27.0/17/media status=400");
    expect(logged()).not.toContain(TOKEN);
    expect(logged()).not.toContain("private caption");
  });
});

describe("classifyFailure for a story with too few viewers", () => {
  const body = (message: string) => ({ error: { code: 10, message } });

  it("is not an access problem", () => {
    const failed = classifyFailure(400, body("(#10) Not enough viewers for the media to show"));

    expect(failed.accessDenied).toBe(false);
    expect(isTooFewViewers(failed)).toBe(true);
  });

  it("keeps every other code 10 as access denied", () => {
    const failed = classifyFailure(400, body("(#10) Application does not have permission"));

    expect(failed.accessDenied).toBe(true);
    expect(isTooFewViewers(failed)).toBe(false);
  });
});
