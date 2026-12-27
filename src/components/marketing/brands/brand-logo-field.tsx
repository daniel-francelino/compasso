import { useQueryClient } from "@tanstack/react-query";
import { Images, Trash2 } from "lucide-react";
import { useState } from "react";
import { SectionCard } from "@/components/shared/admin/section-card";
import { MediaPicker } from "@/components/shared/media/media-picker";
import { Button } from "@/components/shared/ui/button";
import { useServerAction } from "@/hooks/shared/use-server-action";
import { type BrandDetail, setBrandLogo } from "@/lib/marketing/brands/brands.functions";
import { MediaScope } from "@/lib/shared/enums";
import { MediaKind } from "@/lib/shared/media/limits";
import { QueryKey } from "@/lib/shared/query-keys";
import { cn } from "@/lib/shared/utils";

const IMAGE_ONLY = [MediaKind.Image] as const;

export function BrandLogoField({ brand, canEdit }: { brand: BrandDetail; canEdit: boolean }) {
  const queryClient = useQueryClient();
  const { run, busy } = useServerAction();
  const [picking, setPicking] = useState(false);

  const save = async (versionId: string | null, success: string) => {
    const result = await run(() => setBrandLogo({ data: { brandId: brand.id, versionId } }), {
      success,
      invalidate: [QueryKey.Brands.all()],
    });
    if (result.ok) await queryClient.invalidateQueries({ queryKey: QueryKey.Media.all() });
  };

  return (
    <SectionCard as="div" title="Logo">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center">
        <button
          type="button"
          aria-label={brand.logoVersionId ? "Trocar logo" : "Escolher logo"}
          disabled={!canEdit || busy}
          onClick={() => setPicking(true)}
          className={cn(
            "flex h-40 w-full shrink-0 flex-col items-center justify-center gap-2 overflow-hidden rounded-xl border-2 border-input bg-background p-3 text-sm text-muted-foreground transition-colors enabled:hover:border-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-default sm:w-64",
            brand.logoUrl ? "" : "border-dashed",
          )}
        >
          {brand.logoUrl ? (
            <img src={brand.logoUrl} alt="" className="size-full object-contain" />
          ) : (
            <>
              <Images className="size-8" aria-hidden="true" />
              {canEdit ? "Escolher logo" : "Sem logo"}
            </>
          )}
        </button>
        <div className="space-y-3">
          <p className="max-w-md text-sm text-muted-foreground">
            Aparece no menu da marca, na lista de marcas e no portal do cliente. Prefira uma imagem
            com fundo transparente.
          </p>
          {canEdit ? (
            <div className="flex flex-wrap gap-2">
              <Button
                type="button"
                variant="outline"
                disabled={busy}
                onClick={() => setPicking(true)}
              >
                <Images aria-hidden="true" />
                {brand.logoVersionId ? "Trocar logo" : "Escolher logo"}
              </Button>
              {brand.logoVersionId ? (
                <Button
                  type="button"
                  variant="ghost"
                  disabled={busy}
                  onClick={() => void save(null, "Logo removido.")}
                >
                  <Trash2 aria-hidden="true" />
                  Remover
                </Button>
              ) : null}
            </div>
          ) : null}
        </div>
      </div>
      {picking ? (
        <MediaPicker
          open
          onOpenChange={setPicking}
          scope={MediaScope.Brand}
          brandId={brand.id}
          kinds={IMAGE_ONLY}
          onConfirm={(items) => {
            const picked = items[0];
            if (picked !== undefined) void save(picked.versionId, "Logo atualizado.");
          }}
        />
      ) : null}
    </SectionCard>
  );
}
