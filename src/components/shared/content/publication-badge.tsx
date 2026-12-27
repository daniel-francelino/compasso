import { StatusBadge } from "@/components/shared/admin/status-badge";
import { publicationStateStyles } from "@/components/shared/content/status-styles";
import {
  type PublicationState,
  publicationStateLabels,
} from "@/lib/shared/social/publication-state";

export function PublicationBadge({ state }: { state: PublicationState | null }) {
  if (state === null) return null;
  const style = publicationStateStyles[state];
  return (
    <StatusBadge tone={style.tone} icon={style.icon}>
      {publicationStateLabels[state]}
    </StatusBadge>
  );
}
