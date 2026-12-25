import { Plus, Trash2, Save } from "lucide-react";
import { FormColorPicker } from "lost-ui/forms/form-color-picker";
import { BrandLogoField } from "@/components/marketing/brands/brand-logo-field";
import { useState } from "react";
import { toast } from "sonner";
import { FormError } from "@/components/shared/admin/auth-shell";
import { FormActions } from "@/components/shared/admin/form-actions";
import { InfoTip } from "@/components/shared/admin/info-tip";
import { TextField } from "@/components/shared/admin/form-fields";
import { TagInputField } from "@/components/shared/admin/tag-input-field";
import { RichTextEditor } from "@/components/shared/admin/rich-text-editor";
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
import { type RichDoc, richDocFromText, richDocToText } from "@/lib/shared/rich-text/types";

type ColorDraft = { name: string; hex: string };

const changed = (doc: RichDoc | null, saved: string | null) =>
  richDocToText(doc) !== richDocToText(richDocFromText(saved));

const stored = (doc: RichDoc | null, saved: string | null) =>
  changed(doc, saved) ? richDocToText(doc) : (saved ?? "");

function IdentityForm({ brand, canEdit }: { brand: BrandDetail; canEdit: boolean }) {
  const { formRef, errors, error, busy, submit } = useFormSubmit();
  const [description, setDescription] = useState(() => richDocFromText(brand.description));
  const [audience, setAudience] = useState(() => richDocFromText(brand.targetAudience));
  const [tone, setTone] = useState(() => richDocFromText(brand.toneOfVoice));
  const [objectives, setObjectives] = useState(() => richDocFromText(brand.objectives));
  const [references, setReferences] = useState(() => richDocFromText(brand.referencesNotes));
  const [colors, setColors] = useState<ColorDraft[]>(brand.visualIdentity.colors);
  const [fonts, setFonts] = useState(brand.visualIdentity.fonts);
  const [guidelines, setGuidelines] = useState(brand.visualIdentity.guidelinesUrl);

  const dirty =
    changed(description, brand.description) ||
    changed(audience, brand.targetAudience) ||
    changed(tone, brand.toneOfVoice) ||
    changed(objectives, brand.objectives) ||
    changed(references, brand.referencesNotes) ||
    JSON.stringify(colors) !== JSON.stringify(brand.visualIdentity.colors) ||
    JSON.stringify(fonts) !== JSON.stringify(brand.visualIdentity.fonts) ||
    guidelines !== brand.visualIdentity.guidelinesUrl;
  useUnsavedChanges(dirty && !busy);

  const updateColor = (index: number, patch: Partial<ColorDraft>) =>
    setColors((current) =>
      current.map((color, position) => (position === index ? { ...color, ...patch } : color)),
    );

  return (
    <form
      ref={formRef}
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        void submit(
          saveBrandSchema,
          {
            id: brand.id,
            clientId: brand.clientId,
            name: brand.name,
            timezone: brand.timezone,
            expectedVersion: brand.version,
            description: stored(description, brand.description),
            targetAudience: stored(audience, brand.targetAudience),
            toneOfVoice: stored(tone, brand.toneOfVoice),
            objectives: stored(objectives, brand.objectives),
            referencesNotes: stored(references, brand.referencesNotes),
            visualIdentity: {
              colors,
              fonts,
              guidelinesUrl: guidelines,
            },
          },
          (data) => saveBrand({ data }),
          () => {
            toast.success("Identidade salva.");
          },
        );
      }}
      className="space-y-4"
    >
      <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <SectionCard as="div" title="Posicionamento">
          <RichTextEditor
            id="brand-description"
            label="Sobre a marca"
            value={description}
            onValueChange={setDescription}
            error={errors["description"]}
            disabled={!canEdit}
          />
          <RichTextEditor
            id="brand-audience"
            label="Público"
            value={audience}
            onValueChange={setAudience}
            error={errors["targetAudience"]}
            disabled={!canEdit}
          />
          <RichTextEditor
            id="brand-tone"
            label="Tom de voz"
            value={tone}
            onValueChange={setTone}
            error={errors["toneOfVoice"]}
            disabled={!canEdit}
          />
          <RichTextEditor
            id="brand-objectives"
            label="Objetivos"
            value={objectives}
            onValueChange={setObjectives}
            error={errors["objectives"]}
            disabled={!canEdit}
          />
          <RichTextEditor
            id="brand-references"
            label="Referências"
            value={references}
            onValueChange={setReferences}
            error={errors["referencesNotes"]}
            disabled={!canEdit}
          />
        </SectionCard>
        <SectionCard as="div" title="Identidade visual">
          <div className="space-y-2">
            <div className="flex items-center gap-1.5">
              <p className="text-sm font-medium">Cores da marca</p>
              <InfoTip label="Ajuda sobre as cores">
                Servem de referência para a equipe. Não alteram as cores da Aura Creative.
              </InfoTip>
            </div>
            {colors.map((color, index) => (
              <div
                key={index}
                className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] items-end gap-2"
              >
                <TextField
                  id={`color-name-${index}`}
                  label="Nome"
                  value={color.name}
                  onValueChange={(value) => updateColor(index, { name: value })}
                  disabled={!canEdit}
                  maxLength={40}
                />
                <FormColorPicker
                  id={`color-hex-${index}`}
                  label="Cor"
                  value={color.hex}
                  onValueChange={(value) => updateColor(index, { hex: value })}
                  disabled={!canEdit}
                />
                {canEdit ? (
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    className="size-11"
                    aria-label={`Remover cor ${color.name}`}
                    onClick={() =>
                      setColors((current) => current.filter((_, position) => position !== index))
                    }
                  >
                    <Trash2 aria-hidden="true" />
                  </Button>
                ) : null}
              </div>
            ))}
            {canEdit && colors.length < 12 ? (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setColors((current) => [...current, { name: "", hex: "" }])}
              >
                <Plus aria-hidden="true" /> Adicionar cor
              </Button>
            ) : null}
            {errors["visualIdentity"] ? (
              <p className="text-xs text-destructive">{errors["visualIdentity"]}</p>
            ) : null}
          </div>

          <TagInputField
            id="brand-fonts"
            label="Fontes"
            value={fonts}
            onValueChange={setFonts}
            maxItems={8}
            maxLength={60}
            disabled={!canEdit}
          />
          <TextField
            id="brand-guidelines"
            label="Link do manual da marca"
            value={guidelines}
            onValueChange={setGuidelines}
            disabled={!canEdit}
            placeholder="https://"
          />
        </SectionCard>
      </div>
      <FormError message={error} />
      {canEdit ? (
        <FormActions className="items-center border-t border-border bg-background py-3 md:sticky md:bottom-0 md:z-10">
          <p role="status" className="mr-auto text-sm text-muted-foreground">
            {dirty ? "Há alterações não salvas." : ""}
          </p>
          <Button type="submit" loading={busy} disabled={busy || !dirty}>
            <Save aria-hidden="true" />
            Salvar
          </Button>
        </FormActions>
      ) : null}
    </form>
  );
}

export function BrandIdentityTab({ brandId }: { brandId: string }) {
  const auth = useAuth();
  const query = useBrand(brandId);
  if (!query.data) return <PageSkeleton rows={3} />;
  const canEdit = can(auth, Action.Brands.Update) && !query.data.archived;
  return (
    <div className="space-y-6">
      <BrandLogoField brand={query.data} canEdit={canEdit} />
      <IdentityForm key={query.data.version} brand={query.data} canEdit={canEdit} />
    </div>
  );
}
