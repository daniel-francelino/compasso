import {
  BarChart3,
  CalendarDays,
  FileText,
  Images,
  KeyRound,
  LayoutDashboard,
  Palette,
  Radio,
  Settings2,
  Star,
  Users,
  type LucideIcon,
} from "lucide-react";
import type { NavSection } from "lost-ui/app/app-nav";
import { can } from "@/lib/shared/auth/permissions";
import type { AuthState } from "@/lib/shared/auth/types";
import { type BrandSection, brandPath, brandSections } from "@/lib/shared/brands/brand-navigation";

const icons: Record<string, LucideIcon> = {
  "": LayoutDashboard,
  content: FileText,
  calendar: CalendarDays,
  library: Images,
  metrics: BarChart3,
  feedback: Star,
  identity: Palette,
  channels: Radio,
  accesses: KeyRound,
  members: Users,
  settings: Settings2,
};

const itemsOf = (auth: AuthState, brandId: string, group: BrandSection["group"]) =>
  brandSections
    .filter((section) => section.group === group && can(auth, section.action))
    .map((section) => {
      const Icon = icons[section.segment] ?? LayoutDashboard;
      return {
        title: section.title,
        to: brandPath(brandId, section.segment),
        icon: <Icon aria-hidden="true" />,
        ...(section.segment === "" ? { exact: true } : {}),
        ...(section.alsoActive ? { alsoActive: [brandPath(brandId, section.alsoActive)] } : {}),
      };
    });

export const brandNavSections = (auth: AuthState, brandId: string): NavSection[] =>
  [
    { items: itemsOf(auth, brandId, "work") },
    { label: "Ajustes da marca", items: itemsOf(auth, brandId, "settings") },
  ].filter((section) => section.items.length > 0);
