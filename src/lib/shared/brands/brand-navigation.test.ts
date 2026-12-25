import { describe, expect, it } from "vitest";
import {
  brandIdOfPath,
  brandSectionOfPath,
  brandTrail,
  sameSectionPath,
} from "@/lib/shared/brands/brand-navigation";

const first = "11111111-1111-4111-8111-111111111111";
const second = "22222222-2222-4222-8222-222222222222";

describe("brand workspace navigation", () => {
  it("reads the brand of a brand address only", () => {
    expect(brandIdOfPath(`/admin/marketing/brands/${first}`)).toBe(first);
    expect(brandIdOfPath(`/admin/marketing/brands/${first}/content`)).toBe(first);
    expect(brandIdOfPath("/admin/marketing/brands/new")).toBeNull();
    expect(brandIdOfPath("/admin/marketing/brands")).toBeNull();
    expect(brandIdOfPath(`/admin/marketing/content/${first}`)).toBeNull();
  });

  it("treats the report builder as part of metrics", () => {
    const path = `/admin/marketing/brands/${first}/metrics-report/${second}`;
    expect(brandSectionOfPath(path)?.title).toBe("Métricas");
  });

  it("keeps the section when the brand changes", () => {
    expect(sameSectionPath(`/admin/marketing/brands/${first}/calendar`, second)).toBe(
      `/admin/marketing/brands/${second}/calendar`,
    );
    expect(sameSectionPath(`/admin/marketing/brands/${first}/metrics-report/x`, second)).toBe(
      `/admin/marketing/brands/${second}/metrics`,
    );
    expect(sameSectionPath("/admin/marketing/content/x", second)).toBe(
      `/admin/marketing/brands/${second}`,
    );
  });

  it("puts the brand in the trail once", () => {
    const trail = brandTrail(
      [
        { label: "Início", to: "/admin" },
        { label: "Marcas", to: "/admin/marketing/brands" },
        { label: "Aurora" },
        { label: "Canais" },
      ],
      { id: first, name: "Aurora" },
    );
    expect(trail.map((crumb) => crumb.label)).toEqual(["Início", "Marcas", "Aurora", "Canais"]);
  });
});
