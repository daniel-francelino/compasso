import { instantToLocalInput, localInputOccurrences } from "@/lib/shared/dates";
import { EditorialStatus } from "@/lib/shared/enums";

export const LocalTimeProblem = {
  Nonexistent: "nonexistent",
  Ambiguous: "ambiguous",
} as const;
export type LocalTimeProblem = (typeof LocalTimeProblem)[keyof typeof LocalTimeProblem];

export type LocalTimeResolution =
  | { ok: true; instant: Date }
  | { ok: false; problem: typeof LocalTimeProblem.Nonexistent }
  | { ok: false; problem: typeof LocalTimeProblem.Ambiguous; options: [Date, Date] };

export const resolveLocalTime = (local: string, zone: string): LocalTimeResolution => {
  const found = localInputOccurrences(local, zone);
  const [first, second] = found;
  if (first === undefined) return { ok: false, problem: LocalTimeProblem.Nonexistent };
  if (second === undefined) return { ok: true, instant: first };
  return { ok: false, problem: LocalTimeProblem.Ambiguous, options: [first, second] };
};

export const localDayOf = (instant: string, zone: string): string =>
  instantToLocalInput(instant, zone).slice(0, 10);

export type ZonedTime = { plannedAt: string | null; plannedTimezone: string | null };

export const sameLocalDay = (left: ZonedTime, right: ZonedTime, fallbackZone: string): boolean => {
  if (left.plannedAt === null || right.plannedAt === null)
    return left.plannedAt === right.plannedAt;
  const zone = left.plannedTimezone ?? fallbackZone;
  return localDayOf(left.plannedAt, zone) === localDayOf(right.plannedAt, zone);
};

export const needsNewApproval = (
  status: EditorialStatus,
  current: ZonedTime,
  next: ZonedTime,
  fallbackZone: string,
): boolean => {
  const sent = status === EditorialStatus.AwaitingApproval || status === EditorialStatus.Approved;
  return sent && !sameLocalDay(current, next, fallbackZone);
};

export const withCurrentTime = <T extends ZonedTime>(
  frozen: T,
  current: ZonedTime | undefined,
  fallbackZone: string,
): T => {
  if (current === undefined || current.plannedAt === null || frozen.plannedAt === null)
    return frozen;
  if (!sameLocalDay(frozen, current, fallbackZone)) return frozen;
  return { ...frozen, plannedAt: current.plannedAt, plannedTimezone: current.plannedTimezone };
};

export const moveToDay = (at: string, targetDay: string, zone: string): LocalTimeResolution =>
  resolveLocalTime(`${targetDay}${instantToLocalInput(at, zone).slice(10)}`, zone);
