import { ArrowDownRight, ArrowUpRight, Info } from "lucide-react";
import { HighlightTone, highlightGroupLabels } from "@/lib/shared/metrics/highlights";

const icons = {
  [HighlightTone.Good]: ArrowUpRight,
  [HighlightTone.Bad]: ArrowDownRight,
  [HighlightTone.Neutral]: Info,
} as const;

const UNCOMPARED_IDS = ["coverage", "little-data"];

export function HighlightList({
  items,
}: {
  items: { id: string; text: string; tone: HighlightTone }[];
}) {
  const unchanged = !items.some(
    (item) => item.tone !== HighlightTone.Neutral || UNCOMPARED_IDS.includes(item.id),
  );
  const groups = Object.values(HighlightTone)
    .map((tone) => ({ tone, entries: items.filter((item) => item.tone === tone) }))
    .filter((group) => group.entries.length > 0);
  return (
    <div className="space-y-3">
      {unchanged ? (
        <p className="text-sm text-muted-foreground">Nenhuma mudança relevante neste período.</p>
      ) : null}
      {groups.map((group) => {
        const Icon = icons[group.tone];
        return (
          <div key={group.tone} className="space-y-1.5">
            <h3 className="text-sm font-semibold text-foreground">
              {highlightGroupLabels[group.tone]}
            </h3>
            <ul className="space-y-2">
              {group.entries.map((item) => (
                <li key={item.id} className="flex items-start gap-2 text-sm text-foreground">
                  <Icon
                    className="mt-0.5 size-4 shrink-0 text-muted-foreground"
                    aria-hidden="true"
                  />
                  {item.text}
                </li>
              ))}
            </ul>
          </div>
        );
      })}
    </div>
  );
}
