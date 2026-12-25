import { Link, useRouterState } from "@tanstack/react-router";
import { ArrowLeft, ChevronsUpDown } from "lucide-react";
import { useState } from "react";
import { BrandAvatar } from "@/components/shared/admin/brand-avatar";
import { useSidebar } from "lost-ui/app/sidebar";
import { useBrandOptions } from "@/hooks/shared/use-brand-options";
import type { BrandDetail } from "@/lib/marketing/brands/brands.functions";
import { sameSectionPath } from "@/lib/shared/brands/brand-navigation";
import { AppRoute } from "@/lib/shared/routes";
import { cn } from "@/lib/shared/utils";

const rowClass =
  "flex min-h-11 w-full items-center gap-2 rounded-md px-2 text-left text-sm hover:bg-accent hover:text-accent-foreground";

export function BrandSidebarHeader({ brand }: { brand: BrandDetail }) {
  const pathname = useRouterState({ select: (state) => state.location.pathname });
  const { setOpenMobile } = useSidebar();
  const [open, setOpen] = useState(false);
  const options = useBrandOptions(open);
  const others = (options.data ?? []).filter((option) => option.id !== brand.id);
  const close = () => {
    setOpen(false);
    setOpenMobile(false);
  };

  return (
    <div className="grid gap-1 group-data-[collapsible=icon]:hidden">
      <Link to={AppRoute.Brands} onClick={close} className={cn(rowClass, "text-muted-foreground")}>
        <ArrowLeft className="size-4 shrink-0" aria-hidden="true" />
        Todas as marcas
      </Link>
      <button
        type="button"
        aria-expanded={open}
        aria-label={`Trocar de marca. Marca atual: ${brand.name}`}
        onClick={() => setOpen((current) => !current)}
        className={cn(rowClass, "py-1.5")}
      >
        <BrandAvatar name={brand.name} logoUrl={brand.logoUrl} />
        <span className="min-w-0 flex-1">
          <span className="block truncate font-semibold">{brand.name}</span>
          <span className="block truncate text-xs text-muted-foreground">
            {brand.archived ? "Arquivada" : brand.clientName}
          </span>
        </span>
        <ChevronsUpDown className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
      </button>
      {open ? (
        <ul className="max-h-[40dvh] overflow-y-auto rounded-md border border-border p-1">
          {others.map((option) => (
            <li key={option.id}>
              <Link to={sameSectionPath(pathname, option.id)} onClick={close} className={rowClass}>
                <BrandAvatar name={option.name} logoUrl={option.logoUrl} size="sm" />
                <span className="truncate">{option.name}</span>
              </Link>
            </li>
          ))}
          {others.length === 0 ? (
            <li role="status" className="px-2 py-2 text-xs text-muted-foreground">
              {options.isPending
                ? "Carregando…"
                : options.isError
                  ? "Não foi possível carregar as marcas."
                  : "Nenhuma outra marca."}
            </li>
          ) : null}
        </ul>
      ) : null}
    </div>
  );
}
