import { useState } from "react";
import type { ContentDraft, DraftRow } from "@/hooks/marketing/use-content-draft";
import {
  type RowTime,
  applyTime,
  earliestTimeOf,
  publishDayOf,
  timeForNewRow,
  timesDiffer,
} from "@/lib/marketing/content/publish-date";

export const useWhenToPublish = (draft: ContentDraft, zone: string) => {
  const [split, setSplit] = useState(false);
  const { rows, publishDate } = draft.values;
  const open = rows.filter((row) => !row.published);
  const perChannel = split || timesDiffer(rows);

  const setRows = (next: DraftRow[]) => {
    draft.set("rows", next);
    if (next.length > 0) draft.set("publishDate", publishDayOf(next, zone) ?? publishDate);
  };

  return {
    zone,
    perChannel,
    shared: earliestTimeOf(open) ?? { plannedAt: null, plannedTimezone: null },
    setRows,
    setDay: (day: string | null) => draft.set("publishDate", day),
    setShared: (time: RowTime) => setRows(applyTime(rows, time)),
    setPerChannel: (next: boolean) => {
      setSplit(next);
      if (next) return;
      setRows(applyTime(rows, timeForNewRow(rows, publishDate, zone)));
    },
    timeForNewRow: () => timeForNewRow(rows, publishDate, zone),
  };
};

export type WhenToPublish = ReturnType<typeof useWhenToPublish>;
