import { TriangleAlert } from "lucide-react";
import { Label } from "lost-ui/ui/label";
import { Switch } from "lost-ui/ui/switch";
import { DateTimeField } from "@/components/shared/admin/date-time-field";
import { DatePickerField } from "@/components/shared/ui/date-picker-field";
import type { ContentDraft, DraftRow } from "@/hooks/marketing/use-content-draft";
import type { WhenToPublish } from "@/hooks/marketing/use-when-to-publish";
import type { ChannelRow } from "@/lib/marketing/channels/channels.functions";
import { isInPast } from "@/lib/shared/dates";
import { contentFormatLabels, platformLabels } from "@/lib/shared/labels";

const PAST_WARNING = "Este horário já passou.";

function PastWarning({ instant }: { instant: string | null }) {
  if (instant === null || !isInPast(instant)) return null;
  return (
    <p className="flex items-center gap-1.5 text-sm text-foreground" role="status">
      <TriangleAlert aria-hidden="true" className="size-4 text-warning" />
      {PAST_WARNING}
    </p>
  );
}

export function WhenToPublishField({
  idPrefix,
  draft,
  schedule,
  channels,
  disabled,
  errors,
  showChannelTimes,
}: {
  idPrefix: string;
  draft: ContentDraft;
  schedule: WhenToPublish;
  channels: ChannelRow[];
  disabled: boolean;
  errors: Record<string, string>;
  showChannelTimes: boolean;
}) {
  const { rows, publishDate } = draft.values;
  const { zone, perChannel, shared } = schedule;

  if (rows.length === 0) {
    return (
      <div className="space-y-1.5">
        <DatePickerField
          id={`${idPrefix}-day`}
          label="Dia"
          value={publishDate ?? ""}
          onChange={(value) => schedule.setDay(value === "" ? null : value)}
          disabled={disabled}
          clearable
          error={errors["publishDate"]}
        />
        <p className="text-xs text-muted-foreground">
          Ao escolher um canal, o horário começa em 09:00. Você pode mudar.
        </p>
      </div>
    );
  }

  const open = rows.filter((row) => !row.published);
  const errorOf = (row: DraftRow) => errors[`channels.${rows.indexOf(row)}.plannedAt`];
  const nameOf = (row: DraftRow) => {
    const channel = channels.find((candidate) => candidate.id === row.channelId);
    const platform = channel ? platformLabels[channel.platform] : "Canal";
    return `${platform} · ${contentFormatLabels[row.format]}`;
  };

  return (
    <div className="space-y-3">
      {perChannel ? null : (
        <>
          <DateTimeField
            id={`${idPrefix}-shared`}
            label="Dia"
            value={shared.plannedAt}
            timeZone={shared.plannedTimezone ?? zone}
            disabled={disabled || open.length === 0}
            onValueChange={(value) =>
              schedule.setShared({
                plannedAt: value,
                plannedTimezone: value === null ? null : (shared.plannedTimezone ?? zone),
              })
            }
            error={open.map(errorOf).find((message) => message !== undefined)}
          />
          <PastWarning instant={shared.plannedAt} />
        </>
      )}
      {open.length > 1 ? (
        <div className="flex items-center gap-2">
          <Switch
            id={`${idPrefix}-per-channel`}
            checked={perChannel}
            disabled={disabled}
            onCheckedChange={schedule.setPerChannel}
          />
          <Label htmlFor={`${idPrefix}-per-channel`} className="text-sm">
            Horários diferentes por canal
          </Label>
        </div>
      ) : null}
      {open.length > 1 && perChannel ? (
        <p className="text-xs text-muted-foreground">
          Ao desligar, todas as publicações passam a usar o horário mais cedo.
        </p>
      ) : null}
      {perChannel && showChannelTimes ? (
        <ul className="space-y-3">
          {open.map((row) => (
            <li key={row.key} className="space-y-1.5 rounded-xl border border-border p-3">
              <p className="text-sm font-medium">{nameOf(row)}</p>
              <DateTimeField
                id={`${idPrefix}-${row.key}`}
                label="Dia"
                value={row.plannedAt}
                timeZone={row.plannedTimezone ?? zone}
                disabled={disabled}
                onValueChange={(value) =>
                  schedule.setRows(
                    rows.map((other) =>
                      other.key === row.key
                        ? {
                            ...other,
                            plannedAt: value,
                            plannedTimezone:
                              value === null ? null : (other.plannedTimezone ?? zone),
                          }
                        : other,
                    ),
                  )
                }
                error={errorOf(row)}
              />
              <PastWarning instant={row.plannedAt} />
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
