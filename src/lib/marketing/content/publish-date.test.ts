import { describe, expect, it } from "vitest";
import { EditorStep, stepToShow, stepsWithErrors } from "@/lib/marketing/content/editor-steps";
import {
  applyTime,
  plannedOnDay,
  publishDayOf,
  timeForNewRow,
  timesDiffer,
} from "@/lib/marketing/content/publish-date";

const ZONE = "America/Sao_Paulo";

const row = (plannedAt: string | null, published = false, plannedTimezone = ZONE) => ({
  plannedAt,
  plannedTimezone: plannedAt === null ? null : plannedTimezone,
  published,
});

const early = plannedOnDay("2026-11-03", ZONE);
const late = plannedOnDay("2026-11-05", ZONE);

describe("one publish date", () => {
  it("derives the day from the earliest row, each in its own zone", () => {
    expect(publishDayOf([row(late), row(early)], ZONE)).toBe("2026-11-03");
    expect(publishDayOf([row("2026-11-03T23:00:00Z", false, "Asia/Tokyo")], ZONE)).toBe(
      "2026-11-04",
    );
    expect(publishDayOf([row(null)], ZONE)).toBeNull();
  });

  it("tells when channels have different times, ignoring published rows", () => {
    expect(timesDiffer([row(early), row(early)])).toBe(false);
    expect(timesDiffer([row(early), row(late)])).toBe(true);
    expect(timesDiffer([row(early), row(null)])).toBe(true);
    expect(timesDiffer([row(early), row(late, true)])).toBe(false);
  });

  it("copies one time to every unpublished row", () => {
    const [first, second, published] = applyTime([row(null), row(late), row(late, true)], {
      plannedAt: early,
      plannedTimezone: ZONE,
    });
    expect(first?.plannedAt).toBe(early);
    expect(second?.plannedAt).toBe(early);
    expect(published?.plannedAt).toBe(late);
  });

  it("gives a new row the earliest time, or the chosen day at the default hour", () => {
    expect(timeForNewRow([row(late), row(early)], null, ZONE).plannedAt).toBe(early);
    expect(timeForNewRow([], "2026-11-03", ZONE)).toEqual({
      plannedAt: early,
      plannedTimezone: ZONE,
    });
    expect(timeForNewRow([], null, ZONE)).toEqual({ plannedAt: null, plannedTimezone: null });
  });
});

describe("editor step of a field error", () => {
  it("sends a forgotten title from the content step to the planning step", () => {
    expect(stepToShow({ title: "Informe o nome." }, false, EditorStep.Content)).toBe(
      EditorStep.Planning,
    );
  });

  it("stays on the current step when it already has an error", () => {
    expect(stepToShow({ title: "x", caption: "y" }, true, EditorStep.Content)).toBeNull();
  });

  it("maps the channel selection by whether rows exist", () => {
    expect([...stepsWithErrors({ channels: "x" }, false)]).toEqual([EditorStep.Planning]);
    expect([...stepsWithErrors({ channels: "x" }, true)]).toEqual([EditorStep.Content]);
  });
});
