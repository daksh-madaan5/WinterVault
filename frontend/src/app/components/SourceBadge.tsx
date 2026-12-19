import type { Source, SourceKind } from "@contracts/ts/index";

interface SourceBadgeProps {
  source: Source;
  showReference?: boolean;
}

const KIND_STYLES: Record<SourceKind, { label: string; classes: string }> = {
  historical: {
    label: "Historical",
    classes: "border-border-strong/40 bg-surface-soft text-ink",
  },
  forecast: {
    label: "Forecast",
    classes: "border-info/35 bg-info-soft text-info",
  },
  operator: {
    label: "Operator",
    classes: "border-action-strong/40 bg-action-soft text-deep-teal",
  },
  synthetic: {
    label: "Synthetic",
    classes: "border-border-strong/40 bg-surface-soft text-muted",
  },
  derived: {
    label: "Derived",
    classes: "border-warning/35 bg-warning-soft text-warning",
  },
};

export function SourceBadge({
  source,
  showReference = false,
}: SourceBadgeProps) {
  const style = KIND_STYLES[source.kind];
  return (
    <span className="inline-flex flex-col gap-xxs">
      <span
        className={`inline-flex w-fit items-center rounded-xs border px-xs py-0.5 font-mono text-technical font-medium ${style.classes}`}
      >
        {style.label}
      </span>
      {showReference && (
        <span className="font-body text-caption text-muted">
          {source.reference}
        </span>
      )}
    </span>
  );
}
