import { Minus, TrendingDown, TrendingUp } from "lucide-react";
import { type Delta, Trend } from "@/lib/shared/metrics/comparison";
import { deltaLabel } from "@/lib/shared/metrics/delta-text";

function TrendMark({ delta, subject }: { delta: Delta; subject: string }) {
  if (delta.trend === Trend.Blocked || delta.trend === Trend.None) {
    return <p className="text-xs text-muted-foreground">{deltaLabel(delta)}</p>;
  }
  const Icon =
    delta.trend === Trend.Up ? TrendingUp : delta.trend === Trend.Down ? TrendingDown : Minus;
  return (
    <p className="flex items-start gap-1 text-sm font-medium text-foreground">
      <Icon className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
      <span>
        {subject}
        {deltaLabel(delta)}
      </span>
    </p>
  );
}

export function StatTile({
  label,
  value,
  explanation,
  caption,
  coverage,
  delta,
  subject = "",
}: {
  label: string;
  value: string | null;
  explanation: string;
  caption?: string | undefined;
  coverage?: string | undefined;
  delta?: Delta | undefined;
  subject?: string;
}) {
  return (
    <div className="min-w-0 space-y-1 rounded-xl border border-border bg-card p-4">
      <p className="text-sm font-semibold text-foreground">{label}</p>
      <p className="text-2xl font-semibold break-words text-foreground">{value ?? "Sem dados"}</p>
      <p className="text-xs text-muted-foreground">{explanation}</p>
      {caption ? <p className="text-xs text-foreground">{caption}</p> : null}
      {value === null || delta === undefined ? null : <TrendMark delta={delta} subject={subject} />}
      {coverage ? <p className="text-xs text-muted-foreground">{coverage}</p> : null}
    </div>
  );
}
