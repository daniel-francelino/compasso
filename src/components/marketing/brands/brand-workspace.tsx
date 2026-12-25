import { useRouterState } from "@tanstack/react-router";
import { useState, type ReactNode } from "react";
import { BrandSidebarHeader } from "@/components/marketing/brands/brand-sidebar-header";
import { AdminBackoffice } from "@/components/shared/admin/admin-backoffice";
import { BrandScopeContext } from "@/components/shared/admin/brand-scope-context";
import { useBrand } from "@/hooks/marketing/use-brand";
import type { AdminSpace } from "@/components/shared/admin/nav-config";
import { Action } from "@/lib/shared/auth/actions";
import { can } from "@/lib/shared/auth/permissions";
import type { AuthState } from "@/lib/shared/auth/types";
import { brandIdOfPath } from "@/lib/shared/brands/brand-navigation";

export function BrandWorkspace({
  auth,
  space,
  fullScreen,
  fullWidth,
  children,
}: {
  auth: AuthState;
  space: AdminSpace;
  fullScreen: boolean;
  fullWidth: boolean;
  children: ReactNode;
}) {
  const pathname = useRouterState({ select: (state) => state.location.pathname });
  const [recordBrandId, setRecordBrandId] = useState<string | null>(null);
  const brandId = brandIdOfPath(pathname) ?? recordBrandId;
  const query = useBrand(brandId ?? "", brandId !== null && can(auth, Action.Brands.View));
  const brand = brandId === null || query.isError ? undefined : query.data;

  return (
    <BrandScopeContext.Provider value={setRecordBrandId}>
      <AdminBackoffice
        auth={auth}
        space={space}
        fullScreen={fullScreen}
        fullWidth={fullWidth}
        brand={
          brand
            ? { id: brand.id, name: brand.name, header: <BrandSidebarHeader brand={brand} /> }
            : undefined
        }
      >
        {children}
      </AdminBackoffice>
    </BrandScopeContext.Provider>
  );
}
