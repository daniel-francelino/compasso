import { useQueryClient } from "@tanstack/react-query";
import { ConfirmDialog } from "@/components/shared/admin/confirm-dialog";
import { useServerAction } from "@/hooks/shared/use-server-action";
import { deleteBrand, setBrandArchived } from "@/lib/marketing/brands/brands.functions";
import { QueryKey } from "@/lib/shared/query-keys";

export type BrandTarget = { id: string; name: string; archived: boolean };

export function BrandLifecycleDialogs({
  archiving,
  deleting,
  onClose,
  onDeleted,
}: {
  archiving: BrandTarget | null;
  deleting: BrandTarget | null;
  onClose: () => void;
  onDeleted?: () => Promise<void>;
}) {
  const queryClient = useQueryClient();
  const { run, busy } = useServerAction();

  return (
    <>
      <ConfirmDialog
        open={archiving !== null}
        onOpenChange={(open) => !open && onClose()}
        title={archiving?.archived ? "Reativar marca" : "Arquivar marca"}
        description={
          archiving?.archived
            ? "A marca volta a aceitar novos conteúdos."
            : "A marca deixa de aceitar novos conteúdos. O histórico continua disponível."
        }
        confirmLabel={archiving?.archived ? "Reativar" : "Arquivar"}
        busy={busy}
        onConfirm={async () => {
          if (archiving === null) return false;
          const result = await run(
            () => setBrandArchived({ data: { id: archiving.id, archived: !archiving.archived } }),
            {
              success: archiving.archived ? "Marca reativada." : "Marca arquivada.",
              invalidate: [QueryKey.Brands.all()],
            },
          );
          return result.ok;
        }}
      />
      <ConfirmDialog
        open={deleting !== null}
        onOpenChange={(open) => !open && onClose()}
        title={`Excluir “${deleting?.name ?? ""}”?`}
        description="Esta ação não pode ser desfeita. Só é possível excluir marcas sem canais ou histórico."
        confirmLabel="Excluir"
        destructive
        busy={busy}
        onConfirm={async () => {
          if (deleting === null) return false;
          const result = await run(() => deleteBrand({ data: { id: deleting.id } }), {
            success: "Marca excluída.",
            invalidate: [QueryKey.Brands.all()],
          });
          if (!result.ok) return false;
          queryClient.removeQueries({ queryKey: QueryKey.Brands.detail(deleting.id) });
          await onDeleted?.();
          return true;
        }}
      />
    </>
  );
}
