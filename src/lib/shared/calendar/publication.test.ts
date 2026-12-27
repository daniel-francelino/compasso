import { describe, expect, it } from "vitest";
import { needsNewApproval, withCurrentTime } from "@/lib/shared/calendar/reschedule";
import { EditorialStatus } from "@/lib/shared/enums";

const ZONE = "America/Sao_Paulo";

const at = (plannedAt: string | null) => ({ plannedAt, plannedTimezone: ZONE });

const morning = at("2026-11-03T12:00:00Z");
const evening = at("2026-11-03T23:00:00Z");
const nextDay = at("2026-11-04T12:00:00Z");

describe("rescheduling sent content", () => {
  it("keeps the approval for another time on the same day", () => {
    expect(needsNewApproval(EditorialStatus.Approved, morning, evening, ZONE)).toBe(false);
    expect(needsNewApproval(EditorialStatus.AwaitingApproval, morning, evening, ZONE)).toBe(false);
  });

  it("asks for a new approval for another local day", () => {
    expect(needsNewApproval(EditorialStatus.Approved, morning, nextDay, ZONE)).toBe(true);
    expect(needsNewApproval(EditorialStatus.InProduction, morning, nextDay, ZONE)).toBe(false);
  });

  it("compares both days in the zone of the sent version", () => {
    const sent = { plannedAt: "2026-11-04T02:00:00Z", plannedTimezone: ZONE };
    const moved = { plannedAt: "2026-11-04T01:00:00Z", plannedTimezone: "Europe/Lisbon" };
    expect(needsNewApproval(EditorialStatus.Approved, sent, moved, "Asia/Tokyo")).toBe(false);
  });

  it("shows the current time only when the day did not change", () => {
    expect(withCurrentTime(morning, evening, ZONE).plannedAt).toBe(evening.plannedAt);
    expect(withCurrentTime(morning, nextDay, ZONE).plannedAt).toBe(morning.plannedAt);
    expect(withCurrentTime(morning, undefined, ZONE)).toEqual(morning);
  });
});
