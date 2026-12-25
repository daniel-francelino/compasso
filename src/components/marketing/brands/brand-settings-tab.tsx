import { useQueryClient } from "@tanstack/react-query";
import { useRouter } from "@tanstack/react-router";
import { Archive, Save, Trash2, Undo2 } from "lucide-react";
import { useMemo, useState } from "react";
import { toast } from "sonner";
import { BrandLifecycleDialogs } from "@/components/marketing/brands/brand-lifecycle-dialogs";
import { FormError } from "@/components/shared/admin/auth-shell";
import { FormActions } from "@/components/shared/admin/form-actions";
import { SelectField, TextField } from "@/components/shared/admin/form-fields";
import { SectionCard } from "@/components/shared/admin/section-card";
import { PageSkeleton } from "@/components/shared/admin/skeletons";
import { Button } from "@/components/shared/ui/button";
import { useBrand } from "@/hooks/marketing/use-brand";
import { useFormSubmit } from "@/hooks/shared/use-form-submit";
import { useUnsavedChanges } from "@/hooks/shared/use-unsaved-changes";
import { type BrandDetail, saveBrand } from "@/lib/marketing/brands/brands.functions";
import { saveBrandSchema } from "@/lib/marketing/brands/schemas";
import { Action } from "@/lib/shared/auth/actions";
import { can } from "@/lib/shared/auth/permissions";
import { useAuth } from "@/lib/shared/auth/use-auth";
import { QueryKey } from "@/lib/shared/query-keys";
import { AppRoute } from "@/lib/shared/routes";
import { timezoneOptions } from "@/lib/shared/timezones";

function SettingsForm({ brand }: { brand: BrandDetail }) {
  const queryClient = useQueryClient();
  const { formRef, errors, error, busy, submit } = useFormSubmit();
  const [name, setName] = useState(brand.name);
  const [timezone, setTimezone] = useState(brand.timezone);
  const zones = useMemo(() => timezoneOptions(), []);
  const dirty = name !== brand.name || timezone !== brand.timezone;
  useUnsavedChanges(dirty && !busy);

  return (
    <SectionCard
      as="form"
      ref={formRef}
      noValidate
      title="Dados da marca"
      onSubmit={(event) => {
        event.preventDefault();
        void submit(
          saveBrandSchema,
          {
            id: brand.id,
            clientId: brand.clientId,
            name,
            timezone,
            expectedVersion: brand.version,
            description: brand.description ?? "",
            targetAudience: brand.targetAudience ?? "",
            toneOfVoice: brand.toneOfVoice ?? "",
            objectives: brand.objectives ?? "",
            referencesNotes: brand.referencesNotes ?? "",
            visualIdentity: brand.visualIdentity,
          },
          (data) => saveBrand({ data }),
          async () => {
            toast.success("Marca salva.");
            await queryClient.invalidateQueries({ queryKey: QueryKey.Brands.all() });
          },
        );
      }}
    >
      <TextField
        id="settings-name"
        label="Nome"
        required
        value={name}
        onValueChange={setName}
        maxLength={120}
        error={errors["name"]}
      />
      <SelectField
        id="settings-timezone"
        label="Fuso horário"
        required
        value={timezone}
        onValueChange={setTimezone}
        options={zones}
        error={errors["timezone"]}
      />
      {timezone !== brand.timezone ? (
        <p role="status" className="rounded-md border border-border bg-muted p-3 text-sm">
          Mudar o fuso vale para os próximos planejamentos. O que já foi agendado mantém o horário
          em que foi marcado.
        </p>
      ) : null}
      <FormError message={error} />
      <FormActions>
        <Button type="submit" loading={busy} disabled={busy || !dirty}>
          <Save aria-hidden="true" />
          Salvar
        </Button>
      </FormActions>
    </SectionCard>
  );
}

function LifecycleCard({ brand }: { brand: BrandDetail }) {
  const auth = useAuth();
  const router = useRouter();
  const [pending, setPending] = useState<"archive" | "delete" | null>(null);
  const hasChannels = brand.channelCount > 0;

  return (
    <SectionCard as="div" title="Situação da marca">
      <div className="space-y-2">
        <p className="text-sm font-medium">{brand.archived ? "Marca arquivada" : "Marca ativa"}</p>
        <p className="text-sm text-muted-foreground">
          {brand.archived
            ? "Não aceita novos conteúdos. O histórico continua disponível."
            : "Arquivar impede novos conteúdos e mantém todo o histórico."}
        </p>
        <Button variant="outline" onClick={() => setPending("archive")}>
          {brand.archived ? <Undo2 aria-hidden="true" /> : <Archive aria-hidden="true" />}
          {brand.archived ? "Reativar marca" : "Arquivar marca"}
        </Button>
      </div>
      {can(auth, Action.Brands.Delete) ? (
        <div className="space-y-2 border-t border-border pt-3">
          <p className="text-sm font-medium">Excluir marca</p>
          <p className="text-sm text-muted-foreground">
            {hasChannels
              ? "Marcas com canais não podem ser excluídas."
              : "Não pode ser desfeito. Só vale para marcas sem histórico."}
          </p>
          <Button
            variant="outline"
            className="text-destructive hover:text-destructive"
            disabled={hasChannels}
            onClick={() => setPending("delete")}
          >
            <Trash2 aria-hidden="true" />
            Excluir marca
          </Button>
        </div>
      ) : null}
      <BrandLifecycleDialogs
        archiving={pending === "archive" ? brand : null}
        deleting={pending === "delete" ? brand : null}
        onClose={() => setPending(null)}
        onDeleted={() => router.navigate({ to: AppRoute.Brands })}
      />
    </SectionCard>
  );
}

export function BrandSettingsTab({ brandId }: { brandId: string }) {
  const query = useBrand(brandId);

  if (!query.data) return <PageSkeleton rows={2} />;
  const brand = query.data;
  return (
    <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
      <SettingsForm key={brand.version} brand={brand} />
      <LifecycleCard brand={brand} />
    </div>
  );
}
