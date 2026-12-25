import { Outlet, useRouterState } from "@tanstack/react-router";
import { Archive } from "lucide-react";
import { BrandAvatar } from "@/components/shared/admin/brand-avatar";
import { PageHeader } from "@/components/shared/admin/page-header";
import { RecordUnavailable } from "@/components/shared/admin/record-unavailable";
import { PageSkeleton } from "@/components/shared/admin/skeletons";
import { StatusBadge } from "@/components/shared/admin/status-badge";
import { useBrand } from "@/hooks/marketing/use-brand";
import { brandSectionOfPath } from "@/lib/shared/brands/brand-navigation";
import { AppRoute } from "@/lib/shared/routes";

const PAGES_WITH_HEADER = new Set(["content", "calendar", "library", "feedback"]);

export function BrandGate({ brandId }: { brandId: string }) {
  const pathname = useRouterState({ select: (state) => state.location.pathname });
  const query = useBrand(brandId);

  if (query.isPending) return <PageSkeleton />;
  if (query.isError) {
    return (
      <RecordUnavailable
        title="Marca não encontrada"
        message="Ela não existe ou você não tem acesso."
        backTo={AppRoute.Brands}
        backLabel="Voltar para marcas"
      />
    );
  }

  const brand = query.data;
  const section = brandSectionOfPath(pathname);
  const overview = section?.segment === "";
  const title = overview ? brand.name : (section?.title ?? brand.name);

  return (
    <div className="space-y-6">
      {section && PAGES_WITH_HEADER.has(section.segment) ? (
        <p className="text-sm font-medium text-muted-foreground sm:hidden">{brand.name}</p>
      ) : (
        <div data-print="hide">
          <PageHeader
            title={title}
            description={overview ? brand.clientName : brand.name}
            breadcrumbs={overview ? [] : [{ label: title }]}
            {...(overview
              ? { leading: <BrandAvatar name={brand.name} logoUrl={brand.logoUrl} size="lg" /> }
              : {})}
            actions={
              brand.archived ? (
                <StatusBadge tone="neutral" icon={Archive}>
                  Arquivada
                </StatusBadge>
              ) : null
            }
          />
        </div>
      )}
      <Outlet />
    </div>
  );
}
