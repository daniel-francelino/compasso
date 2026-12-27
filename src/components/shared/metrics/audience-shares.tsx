import { BarChart3 } from "lucide-react";
import { EmptyState } from "@/components/shared/admin/empty-state";
import { formatPercent } from "@/lib/shared/format";
import { audienceSections } from "@/lib/shared/metrics/audience";
import type { AudienceRow } from "@/lib/shared/metrics/dto";

export function AudienceShares({ rows }: { rows: AudienceRow[] }) {
  const sections = audienceSections(rows);
  if (sections.length === 0) {
    return (
      <EmptyState
        compact
        icon={BarChart3}
        title="Audiência indisponível"
        description="O Instagram só entrega esses dados para perfis com 100 seguidores ou mais."
      />
    );
  }
  return (
    <div className="space-y-3">
      <p className="text-xs text-muted-foreground">
        Parte dos seguidores que têm esse dado informado pelo Instagram.
      </p>
      <div className="grid gap-6 md:grid-cols-2">
        {sections.map((section) => (
          <div key={section.title} className="space-y-2">
            <h3 className="text-sm font-semibold text-foreground">{section.title}</h3>
            <ul className="space-y-2">
              {section.items.map((item) => (
                <li key={item.key} className="space-y-1">
                  <p className="flex justify-between gap-3 text-sm text-foreground">
                    <span className="min-w-0 break-words">{item.label}</span>
                    <span className="font-semibold">{formatPercent(item.share)}</span>
                  </p>
                  <div className="h-2 rounded-full bg-muted" aria-hidden="true">
                    <div
                      className="h-2 rounded-full bg-chart-1"
                      style={{ width: `${Math.round(item.share * 100)}%` }}
                    />
                  </div>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>
    </div>
  );
}
