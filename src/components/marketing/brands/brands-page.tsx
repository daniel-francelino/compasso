import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { BrandAvatar } from "@/components/shared/admin/brand-avatar";
import { Link, useNavigate } from "@tanstack/react-router";
import { Archive, CircleCheck, Eye, Pencil, Plus, Tag, Trash2, Undo2 } from "lucide-react";
import { useState } from "react";
import { BrandLifecycleDialogs } from "@/components/marketing/brands/brand-lifecycle-dialogs";
import { type DataTableAction, DataTableRowActions } from "@/components/shared/admin/data-table";
import { EmptyState } from "@/components/shared/admin/empty-state";
import { PaginationBar } from "@/components/shared/admin/pagination-bar";
import { SearchableEmptyState } from "@/components/shared/admin/searchable-empty-state";
import { ListFilters } from "@/components/shared/admin/list-filters";
import { ListToolbar } from "@/components/shared/admin/list-toolbar";
import { PageHeader } from "@/components/shared/admin/page-header";
import { StatusBadge } from "@/components/shared/admin/status-badge";
import { Button } from "@/components/shared/ui/button";
import { Card } from "@/components/shared/ui/card";
import { Skeleton } from "@/components/shared/ui/skeleton";
import { useListState } from "@/hooks/shared/use-list-state";
import { type BrandRow, listBrands } from "@/lib/marketing/brands/brands.functions";
import { listClients } from "@/lib/marketing/clients/clients.functions";
import { Platform } from "@/lib/shared/enums";
import { platformLabels } from "@/lib/shared/labels";
import { BrandStatusFilter } from "@/lib/marketing/brands/schemas";
import { Action } from "@/lib/shared/auth/actions";
import { can } from "@/lib/shared/auth/permissions";
import { useAuth } from "@/lib/shared/auth/use-auth";
import { PAGE_SIZE } from "@/lib/shared/list-search";
import { QueryKey } from "@/lib/shared/query-keys";
import { unwrapResult } from "@/lib/shared/result-client";

const ALL = "all";
const gridClass = "grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4";
const CLIENT_OPTIONS = { search: "", page: 1, status: "active" } as const;

const isPlatform = (value: string | undefined): value is Platform =>
  Object.values(Platform).some((platform) => platform === value);

const tabs = [
  { value: BrandStatusFilter.Active, label: "Ativas", icon: CircleCheck },
  { value: BrandStatusFilter.Archived, label: "Arquivadas", icon: Archive },
];

export function BrandsPage() {
  const auth = useAuth();
  const navigate = useNavigate();
  const [archiving, setArchiving] = useState<BrandRow | null>(null);
  const [deleting, setDeleting] = useState<BrandRow | null>(null);
  const list = useListState<string>(BrandStatusFilter.Active);
  const request = {
    search: list.debouncedSearch,
    page: list.page,
    status: list.status,
    ...(list.filters.client ? { clientId: list.filters.client } : {}),
    ...(isPlatform(list.filters.platform) ? { platform: list.filters.platform } : {}),
  };
  const clients = useQuery({
    queryKey: QueryKey.Clients.list(CLIENT_OPTIONS),
    queryFn: async () => unwrapResult(await listClients({ data: CLIENT_OPTIONS })),
  });

  const query = useQuery({
    queryKey: QueryKey.Brands.list(request),
    queryFn: async () => unwrapResult(await listBrands({ data: request })),
    placeholderData: keepPreviousData,
  });

  const actions = (row: BrandRow): DataTableAction<BrandRow>[] => [
    {
      id: "open",
      label: "Abrir marca",
      icon: Eye,
      onSelect: (brand) =>
        void navigate({ to: "/admin/marketing/brands/$brandId", params: { brandId: brand.id } }),
    },
    ...(can(auth, Action.Brands.Update)
      ? [
          {
            id: "edit",
            label: "Editar marca",
            icon: Pencil,
            onSelect: (brand: BrandRow) =>
              void navigate({
                to: "/admin/marketing/brands/$brandId/settings",
                params: { brandId: brand.id },
              }),
          },
          {
            id: "archive",
            label: row.archived ? "Reativar marca" : "Arquivar marca",
            icon: row.archived ? Undo2 : Archive,
            onSelect: setArchiving,
          },
        ]
      : []),
    ...(can(auth, Action.Brands.Delete)
      ? [
          {
            id: "delete",
            label: "Excluir marca",
            icon: Trash2,
            destructive: true,
            disabled: row.channelCount > 0,
            disabledReason:
              row.channelCount > 0 ? "Marcas com canais não podem ser excluídas." : undefined,
            onSelect: setDeleting,
          },
        ]
      : []),
  ];

  const rows = query.data?.rows ?? [];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Marcas"
        description="Cada marca tem seus canais, conteúdos e pessoas. Quem não está ligado a uma marca não a enxerga."
        breadcrumbs={[{ label: "Marcas" }]}
        actions={
          can(auth, Action.Brands.Create) ? (
            <Button asChild>
              <Link to="/admin/marketing/brands/new">
                <Plus aria-hidden="true" />
                Nova marca
              </Link>
            </Button>
          ) : null
        }
      />
      <ListToolbar
        search={list.search}
        onSearchChange={list.setSearch}
        searchLabel="Buscar por nome"
        statusOptions={tabs}
        status={list.status}
        onStatusChange={list.setStatus}
        extra={
          <ListFilters
            groups={[
              {
                id: "client",
                label: "Cliente",
                value: list.filters.client ?? ALL,
                defaultValue: ALL,
                emptyText:
                  clients.data?.rows.length === 0 ? "Nenhum cliente cadastrado" : undefined,
                options: [
                  { value: ALL, label: "Todos" },
                  ...(clients.data?.rows ?? []).map((client) => ({
                    value: client.id,
                    label: client.name,
                  })),
                ],
                onChange: (value) =>
                  void list.setFilter("client", value === ALL ? undefined : value),
              },
              {
                id: "platform",
                label: "Plataforma",
                value: list.filters.platform ?? ALL,
                defaultValue: ALL,
                options: [
                  { value: ALL, label: "Todas" },
                  ...Object.values(Platform).map((platform) => ({
                    value: platform,
                    label: platformLabels[platform],
                  })),
                ],
                onChange: (value) =>
                  void list.setFilter("platform", value === ALL ? undefined : value),
              },
            ]}
          />
        }
      />
      {query.isPending ? (
        <div className={gridClass} aria-busy="true">
          {Array.from({ length: 8 }, (_, index) => (
            <Skeleton key={index} className="h-44 rounded-2xl" />
          ))}
        </div>
      ) : query.isError ? (
        <EmptyState
          icon={Tag}
          title="Não foi possível carregar as marcas"
          description={query.error.message}
          action={
            <Button variant="outline" onClick={() => void query.refetch()}>
              Tentar novamente
            </Button>
          }
        />
      ) : rows.length === 0 ? (
        <SearchableEmptyState
          icon={Tag}
          search={list.debouncedSearch}
          onClearSearch={() => list.setSearch("")}
          emptyTitle="Nenhuma marca ainda"
          emptyDescription="Crie a primeira marca de um cliente."
        />
      ) : (
        <ul aria-label="Marcas" aria-busy={query.isFetching} className={gridClass}>
          {rows.map((row) => (
            <li key={row.id} className="flex">
              <Card className="relative flex w-full flex-col items-center gap-2 p-5 text-center focus-within:ring-2 focus-within:ring-ring hover:border-primary">
                <BrandAvatar name={row.name} logoUrl={row.logoUrl} size="xl" />
                <Link
                  to="/admin/marketing/brands/$brandId"
                  params={{ brandId: row.id }}
                  className="max-w-full truncate font-semibold after:absolute after:inset-0"
                >
                  {row.name}
                </Link>
                <p className="max-w-full truncate text-sm text-muted-foreground">
                  {row.clientName}
                </p>
                <p className="text-xs text-muted-foreground">
                  {row.channelCount === 1 ? "1 canal" : `${row.channelCount} canais`}
                </p>
                {row.archived ? (
                  <StatusBadge tone="neutral" icon={Archive}>
                    Arquivada
                  </StatusBadge>
                ) : null}
                <div className="absolute right-1 top-1">
                  <DataTableRowActions
                    row={row}
                    label={row.name}
                    actions={actions(row)}
                    forceMenu
                  />
                </div>
              </Card>
            </li>
          ))}
        </ul>
      )}
      {query.data && query.data.total > 0 ? (
        <PaginationBar
          page={list.page}
          pageSize={PAGE_SIZE}
          total={query.data.total}
          onPageChange={list.setPage}
          disabled={query.isFetching}
        />
      ) : null}
      <BrandLifecycleDialogs
        archiving={archiving}
        deleting={deleting}
        onClose={() => {
          setArchiving(null);
          setDeleting(null);
        }}
      />
    </div>
  );
}
