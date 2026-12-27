import type { CalendarEntry } from "@/lib/shared/calendar/types";
import { AutoPublishState, CalendarEntryKind, PublishMode } from "@/lib/shared/enums";
import {
  PublicationState,
  type PublicationView,
  publicationStateOf,
} from "@/lib/shared/social/publication-state";

const publicationKinds: readonly CalendarEntryKind[] = [
  CalendarEntryKind.Publication,
  CalendarEntryKind.Published,
];

export const entryPublication = (entry: CalendarEntry): PublicationView | null => {
  const { publication } = entry;
  if (publication === null || !publicationKinds.includes(entry.kind)) return null;
  const view = publicationStateOf(publication);
  const automatic = publication.mode === PublishMode.Automatic;
  if (view.state === null) {
    return automatic ? { ...view, state: PublicationState.NeedsAttention } : null;
  }
  const relevant =
    automatic ||
    entry.kind === CalendarEntryKind.Published ||
    publication.state === AutoPublishState.Failed ||
    publication.state === AutoPublishState.Publishing;
  return relevant ? view : null;
};
