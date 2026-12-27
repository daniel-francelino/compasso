import { Action, type ActionKey } from "@/lib/shared/auth/actions";
import { AppRoute } from "@/lib/shared/routes";

export type BrandSection = {
  segment: string;
  title: string;
  action: ActionKey;
  group: "work" | "settings";
  alsoActive?: string;
};

export const brandSections: BrandSection[] = [
  { segment: "", title: "Visão geral", action: Action.Brands.View, group: "work" },
  { segment: "content", title: "Conteúdos", action: Action.Content.View, group: "work" },
  { segment: "calendar", title: "Calendário", action: Action.Calendar.View, group: "work" },
  { segment: "library", title: "Biblioteca de Mídia", action: Action.Media.View, group: "work" },
  {
    segment: "metrics",
    title: "Métricas",
    action: Action.Metrics.View,
    group: "work",
    alsoActive: "metrics-report",
  },
  { segment: "feedback", title: "Feedbacks", action: Action.Feedback.View, group: "work" },
  { segment: "identity", title: "Identidade", action: Action.Brands.View, group: "settings" },
  { segment: "channels", title: "Canais", action: Action.Channels.View, group: "settings" },
  { segment: "accesses", title: "Acessos", action: Action.Accesses.View, group: "settings" },
  { segment: "members", title: "Membros", action: Action.Brands.View, group: "settings" },
  { segment: "settings", title: "Configurações", action: Action.Brands.Update, group: "settings" },
];

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const partsAfterBrands = (pathname: string): string[] =>
  pathname.startsWith(`${AppRoute.Brands}/`)
    ? pathname.slice(AppRoute.Brands.length + 1).split("/")
    : [];

export const brandIdOfPath = (pathname: string): string | null => {
  const id = partsAfterBrands(pathname)[0];
  return id !== undefined && UUID.test(id) ? id : null;
};

export const brandPath = (brandId: string, segment = ""): string =>
  segment === "" ? `${AppRoute.Brands}/${brandId}` : `${AppRoute.Brands}/${brandId}/${segment}`;

export const brandSectionOfPath = (pathname: string): BrandSection | null => {
  if (brandIdOfPath(pathname) === null) return null;
  const segment = partsAfterBrands(pathname)[1] ?? "";
  return (
    brandSections.find(
      (section) => section.segment === segment || section.alsoActive === segment,
    ) ?? null
  );
};

export const sameSectionPath = (pathname: string, brandId: string): string =>
  brandPath(brandId, brandSectionOfPath(pathname)?.segment ?? "");

type Trail = { label: string; to?: string };

export const brandTrail = (trail: Trail[], brand: { id: string; name: string }): Trail[] => {
  const rest = trail.filter(
    (crumb) =>
      crumb.to !== AppRoute.Admin && crumb.label !== "Marcas" && crumb.label !== brand.name,
  );
  return [
    { label: "Início", to: AppRoute.Admin },
    { label: "Marcas", to: AppRoute.Brands },
    { label: brand.name, to: brandPath(brand.id) },
    ...rest,
  ];
};
