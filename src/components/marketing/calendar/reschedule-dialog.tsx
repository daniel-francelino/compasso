import { useQueryClient } from "@tanstack/react-query";
import { CalendarClock, TriangleAlert } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { FormError } from "@/components/shared/admin/auth-shell";
import { DateTimeField } from "@/components/shared/admin/date-time-field";
import { InfoTip } from "@/components/shared/admin/info-tip";
import { FormDialog } from "@/components/shared/admin/form-dialog";
import { DatePickerField } from "@/components/shared/ui/date-picker-field";
import { Alert, AlertDescription } from "@/components/shared/ui/alert";
import { useFormSubmit } from "@/hooks/shared/use-form-submit";
import { deadlineSchema, rescheduleSchema } from "@/lib/marketing/calendar/schemas";
import {
  rescheduleProductionDeadline,
  rescheduleChannel,
} from "@/lib/marketing/calendar/calendar.functions";
import { needsNewApproval, resolveLocalTime } from "@/lib/shared/calendar/reschedule";
import { EditorialStatus } from "@/lib/shared/enums";
import { formatDateOnly, formatInZone } from "@/lib/shared/format";
import { QueryKey } from "@/lib/shared/query-keys";
import { isInPast, toIso } from "@/lib/shared/dates";

export type RescheduleTarget =
  | {
      kind: "publication";
      channelRowId: string;
      title: string;
      brandTimezone: string;
      editorialStatus: EditorialStatus;
      currentAt: string | null;
      currentTimezone: string | null;
      version: number;
      initialLocal?: string;
    }
  | {
      kind: "deadline";
      itemId: string;
      title: string;
      currentDate: string;
      version: number;
      initialDate?: string;
    };

const initialInstant = (target: RescheduleTarget): string | null => {
  if (target.kind !== "publication") return null;
  if (target.initialLocal === undefined) return target.currentAt;
  const resolved = resolveLocalTime(target.initialLocal, target.brandTimezone);
  return resolved.ok ? toIso(resolved.instant) : null;
};

export function RescheduleDialog({
  target,
  onOpenChange,
}: {
  target: RescheduleTarget;
  onOpenChange: (open: boolean) => void;
}) {
  const queryClient = useQueryClient();
  const { formRef, errors, error, busy, submit } = useFormSubmit();
  const [plannedAt, setPlannedAt] = useState<string | null>(() => initialInstant(target));
  const [date, setDate] = useState(
    target.kind === "deadline" ? (target.initialDate ?? target.currentDate) : "",
  );

  const refresh = () => queryClient.invalidateQueries({ queryKey: QueryKey.Calendar.all() });
  const publication = target.kind === "publication" ? target : null;
  const deadline = target.kind === "deadline" ? target : null;
  const zoned = publication && {
    plannedAt: publication.currentAt,
    plannedTimezone: publication.currentTimezone,
  };
  const chosen = publication && { plannedAt, plannedTimezone: publication.brandTimezone };
  const resubmits =
    publication !== null &&
    zoned !== null &&
    chosen !== null &&
    plannedAt !== null &&
    needsNewApproval(publication.editorialStatus, zoned, chosen, publication.brandTimezone);
  const keepsApproval =
    publication !== null &&
    plannedAt !== null &&
    !resubmits &&
    (publication.editorialStatus === EditorialStatus.Approved ||
      publication.editorialStatus === EditorialStatus.AwaitingApproval);
  const approved = publication?.editorialStatus === EditorialStatus.Approved;
  const inPast = plannedAt !== null && isInPast(plannedAt);

  return (
    <FormDialog
      open
      onOpenChange={onOpenChange}
      icon={CalendarClock}
      title={publication ? "Alterar quando publicar" : "Alterar prazo de produção"}
      description={target.title}
      submitLabel="Confirmar"
      busy={busy}
      form={{
        ref: formRef,
        noValidate: true,
        onSubmit: (event) => {
          event.preventDefault();
          if (publication) {
            void submit(
              rescheduleSchema,
              {
                channelRowId: publication.channelRowId,
                plannedAt,
                timezone: publication.brandTimezone,
                expectedVersion: publication.version,
              },
              (data) => rescheduleChannel({ data }),
              (result) => {
                toast.success(
                  result.resubmitted
                    ? "“Quando publicar” alterado. Uma nova versão foi enviada para aprovação."
                    : "“Quando publicar” alterado.",
                );
                void refresh();
                onOpenChange(false);
              },
            );
            return;
          }
          if (deadline === null) return;
          void submit(
            deadlineSchema,
            { itemId: deadline.itemId, date, expectedVersion: deadline.version },
            (data) => rescheduleProductionDeadline({ data }),
            () => {
              toast.success("Prazo alterado.");
              void refresh();
              onOpenChange(false);
            },
          );
        },
      }}
    >
      {publication ? (
        <>
          {publication.currentAt !== null ? (
            <p className="flex items-center gap-1.5 text-sm text-muted-foreground">
              Atual: {formatInZone(publication.currentAt, publication.brandTimezone)}
              <InfoTip label={`Fuso horário: ${publication.brandTimezone}`}>
                Fuso horário: {publication.brandTimezone}
              </InfoTip>
            </p>
          ) : (
            <p className="text-sm text-muted-foreground">Este conteúdo ainda não tem horário.</p>
          )}
          <DateTimeField
            id="reschedule-at"
            label="Novo dia"
            value={plannedAt}
            timeZone={publication.brandTimezone}
            initialLocal={publication.initialLocal}
            onValueChange={setPlannedAt}
            error={errors["plannedAt"]}
          />
          {plannedAt !== null ? (
            <p className="flex items-center gap-1.5 text-sm">
              Novo: <strong>{formatInZone(plannedAt, publication.brandTimezone)}</strong>
              <InfoTip label={`Fuso horário: ${publication.brandTimezone}`}>
                Fuso horário: {publication.brandTimezone}
              </InfoTip>
            </p>
          ) : null}
          {resubmits ? (
            <Alert>
              <TriangleAlert aria-hidden="true" className="size-4" />
              <AlertDescription>
                Mudar o dia cria uma nova versão e exige nova aprovação. A publicação automática
                fica parada até o cliente aprovar.
              </AlertDescription>
            </Alert>
          ) : null}
          {keepsApproval ? (
            <p className="text-sm text-muted-foreground">
              {approved
                ? "Só o horário muda: não é preciso nova aprovação."
                : "Só o horário muda: o pedido de aprovação continua valendo."}
            </p>
          ) : null}
          {inPast ? (
            <Alert>
              <TriangleAlert aria-hidden="true" className="size-4" />
              <AlertDescription>
                {approved && keepsApproval
                  ? "O horário escolhido já passou. Se a publicação for automática, ela sai em instantes quando o atraso for de até 6 horas; depois disso, falha."
                  : "O horário escolhido já passou."}
              </AlertDescription>
            </Alert>
          ) : null}
        </>
      ) : (
        <>
          <p className="text-sm text-muted-foreground">
            Prazo atual: {formatDateOnly(deadline?.currentDate ?? date)}
          </p>
          <DatePickerField
            id="reschedule-deadline"
            label="Novo prazo"
            value={date}
            onChange={setDate}
            error={errors["date"]}
          />
        </>
      )}
      <FormError message={error} />
    </FormDialog>
  );
}
