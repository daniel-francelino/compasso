import { useQuery } from "@tanstack/react-query";
import { ExternalLink, KeyRound, Pencil, Plus, Trash2 } from "lucide-react";
import { useState } from "react";
import { AccessEditor } from "@/components/marketing/accesses/access-editor";
import { AccessPassword } from "@/components/marketing/accesses/access-password";
import { ConfirmDialog } from "@/components/shared/admin/confirm-dialog";
import { type DataTableAction, DataTableRowActions } from "@/components/shared/admin/data-table";
import { EmptyState } from "@/components/shared/admin/empty-state";
import { SectionCard } from "@/components/shared/admin/section-card";
import { PageSkeleton } from "@/components/shared/admin/skeletons";
import { Button } from "@/components/shared/ui/button";
import { useEditorSheet } from "@/hooks/shared/use-editor-sheet";
import { useServerAction } from "@/hooks/shared/use-server-action";
import {
  type AccessRow,
  deleteAccess,
  listAccesses,
} from "@/lib/marketing/accesses/accesses.functions";
import { Action } from "@/lib/shared/auth/actions";
import { can } from "@/lib/shared/auth/permissions";
import { useAuth } from "@/lib/shared/auth/use-auth";
import { QueryKey } from "@/lib/shared/query-keys";
import { unwrapResult } from "@/lib/shared/result-client";

export function AccessesTab({ brandId }: { brandId: string }) {
  const auth = useAuth();
  const { run, busy } = useServerAction();
  const [deleting, setDeleting] = useState<AccessRow | null>(null);
  const sheet = useEditorSheet<AccessRow>(QueryKey.Accesses.list(brandId));

  const query = useQuery({
    queryKey: QueryKey.Accesses.list(brandId),
    queryFn: async () => unwrapResult(await listAccesses({ data: { brandId } })).accesses,
  });

  const canManage = can(auth, Action.Accesses.Manage);
  const canReveal = can(auth, Action.Accesses.Reveal);
  const actions: DataTableAction<AccessRow>[] = [
    { id: "edit", label: "Editar", icon: Pencil, onSelect: (item) => sheet.open(item) },
    { id: "delete", label: "Excluir", icon: Trash2, destructive: true, onSelect: setDeleting },
  ];

  const newButton = canManage ? (
    <Button onClick={() => sheet.open()}>
      <Plus aria-hidden="true" />
      Novo acesso
    </Button>
  ) : null;

  const accesses = query.data ?? [];

  return (
    <div className="space-y-4">
      {query.error ? (
        <EmptyState
          icon={KeyRound}
          title="Não foi possível carregar os acessos"
          description={query.error.message}
          action={
            <Button variant="outline" onClick={() => void query.refetch()}>
              Tentar novamente
            </Button>
          }
        />
      ) : query.isPending ? (
        <PageSkeleton rows={2} />
      ) : accesses.length === 0 ? (
        <EmptyState
          icon={KeyRound}
          title="Nenhum acesso cadastrado"
          description="Guarde aqui os logins das contas desta marca, como Instagram e Gmail."
          action={newButton}
        />
      ) : (
        <>
          <div className="flex justify-end">{newButton}</div>
          <ul className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
            {accesses.map((access) => (
              <SectionCard key={access.id} as="li" padding="sm" className="space-y-3">
                <div className="flex items-center gap-2">
                  <span className="inline-flex size-11 shrink-0 items-center justify-center rounded-xl bg-secondary text-foreground">
                    <KeyRound aria-hidden="true" className="size-5" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <h2 className="truncate text-sm font-medium text-foreground">
                      {access.service}
                    </h2>
                    <p className="truncate text-xs text-muted-foreground">
                      {access.login ?? "Sem login"}
                    </p>
                  </div>
                  {canManage ? (
                    <DataTableRowActions
                      row={access}
                      label={access.service}
                      actions={actions}
                      forceMenu
                    />
                  ) : null}
                </div>
                {access.hasPassword ? (
                  canReveal ? (
                    <AccessPassword access={access} />
                  ) : (
                    <p className="text-xs text-muted-foreground">
                      Senha guardada. Você não tem permissão para vê-la.
                    </p>
                  )
                ) : (
                  <p className="text-xs text-muted-foreground">Sem senha guardada</p>
                )}
                {access.notes ? (
                  <p className="whitespace-pre-wrap break-words text-xs text-muted-foreground">
                    {access.notes}
                  </p>
                ) : null}
                {access.url ? (
                  <a
                    href={access.url}
                    target="_blank"
                    rel="noreferrer noopener"
                    className="inline-flex min-h-11 items-center gap-1.5 text-sm text-primary underline-offset-4 hover:underline md:min-h-0"
                  >
                    <ExternalLink aria-hidden="true" className="size-4" />
                    Abrir o site
                  </a>
                ) : null}
              </SectionCard>
            ))}
          </ul>
        </>
      )}
      {sheet.editor ? (
        <AccessEditor
          brandId={brandId}
          access={sheet.editor.item}
          onClose={() => void sheet.close()}
          onDirtyChange={sheet.setFormState}
          onSaved={() => void sheet.saved()}
          restoreFocus={sheet.restoreFocus}
        />
      ) : null}
      <ConfirmDialog
        open={deleting !== null}
        onOpenChange={(open) => !open && setDeleting(null)}
        title="Excluir acesso"
        description={`O acesso ${deleting?.service ?? ""} e a senha guardada serão excluídos. Não é possível desfazer.`}
        confirmLabel="Excluir"
        destructive
        busy={busy}
        onConfirm={async () => {
          if (deleting === null) return false;
          const result = await run(() => deleteAccess({ data: { id: deleting.id } }), {
            success: "Acesso excluído.",
            invalidate: [QueryKey.Accesses.list(brandId)],
          });
          return result.ok;
        }}
      />
    </div>
  );
}
