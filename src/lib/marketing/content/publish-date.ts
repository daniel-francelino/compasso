import { localDayOf, resolveLocalTime } from "@/lib/shared/calendar/reschedule";
import { toIso, toMs } from "@/lib/shared/dates";

export const DEFAULT_PUBLISH_HOUR = "09:00";

export type RowTime = { plannedAt: string | null; plannedTimezone: string | null };

type RowDates = RowTime & { published: boolean };

export const plannedOnDay = (day: string | null, zone: string): string | null => {
  if (day === null) return null;
  const resolved = resolveLocalTime(`${day}T${DEFAULT_PUBLISH_HOUR}`, zone);
  return resolved.ok ? toIso(resolved.instant) : null;
};

export const earliestTimeOf = (rows: RowTime[]): RowTime | null => {
  const [first] = rows
    .filter((row) => row.plannedAt !== null)
    .sort((a, b) => toMs(a.plannedAt ?? "") - toMs(b.plannedAt ?? ""));
  return first === undefined
    ? null
    : { plannedAt: first.plannedAt, plannedTimezone: first.plannedTimezone };
};

export const publishDayOf = (rows: RowTime[], zone: string): string | null => {
  const [first] = rows
    .flatMap((row) =>
      row.plannedAt === null ? [] : [localDayOf(row.plannedAt, row.plannedTimezone ?? zone)],
    )
    .sort();
  return first ?? null;
};

const timeKey = (row: RowTime): string =>
  row.plannedAt === null ? "" : `${toMs(row.plannedAt)}|${row.plannedTimezone ?? ""}`;

export const timesDiffer = (rows: RowDates[]): boolean =>
  new Set(rows.filter((row) => !row.published).map(timeKey)).size > 1;

export const applyTime = <T extends RowDates>(rows: T[], time: RowTime): T[] =>
  rows.map((row) => (row.published ? row : { ...row, ...time }));

export const timeForNewRow = (
  rows: RowDates[],
  publishDate: string | null,
  zone: string,
): RowTime => {
  const open = rows.filter((row) => !row.published);
  const shared = earliestTimeOf(open);
  if (shared !== null) return shared;
  const plannedAt = plannedOnDay(publishDate, zone);
  return { plannedAt, plannedTimezone: plannedAt === null ? null : zone };
};
