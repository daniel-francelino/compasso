import { InfoTip } from "@/components/shared/admin/info-tip";
import { earliestTimeOf } from "@/lib/marketing/content/publish-date";
import type { ChannelSummary } from "@/lib/marketing/content/types";
import { formatDateOnly, formatInZone } from "@/lib/shared/format";

const FALLBACK_ZONE = "America/Sao_Paulo";

export function PublishTime({
  channels,
  publishDate,
  empty,
}: {
  channels: ChannelSummary[];
  publishDate: string | null;
  empty: string;
}) {
  const time = earliestTimeOf(channels);
  if (time?.plannedAt === null || time === null) {
    return <>{publishDate === null ? empty : formatDateOnly(publishDate)}</>;
  }
  const zone = time.plannedTimezone ?? FALLBACK_ZONE;
  return (
    <span className="inline-flex items-center gap-1">
      {formatInZone(time.plannedAt, zone)}
      <InfoTip label={`Fuso horário: ${zone}`}>Fuso horário: {zone}</InfoTip>
    </span>
  );
}
