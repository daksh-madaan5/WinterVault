import type { Source, SourceKind } from "@contracts/ts/index";

interface SourceBadgeProps {
  source: Source;
  showReference?: boolean;
}

const KIND_STYLES: Record<SourceKind, { label: string; classes: string }> = {
  historical: {
    label: "Historical",
    classes: "bg-light-surface-container-low text-deep-forest",
  },
  forecast: {
    label: "Forecast",
    classes: "bg-alpine-sage/80 text-dark-green-ink",
  },
  operator: {
    label: "Operator",
    classes: "bg-pale-lime/75 text-dark-green-ink",
  },
  synthetic: {
    label: "Synthetic",
    classes: "bg-light-surface-container-low text-light-on-surface-variant",
  },
  derived: {
    label: "Derived",
    classes: "bg-warn-bg/85 text-warn-ink",
  },
};

export function SourceBadge({
  source,
  showReference = false,
}: SourceBadgeProps) {
  const style = KIND_STYLES[source.kind];
  return (
    <span className="inline-flex flex-col gap-1">
      <span
        className={`inline-flex w-fit items-center rounded-full px-2.5 py-0.5 font-label text-label-sm font-semibold ${style.classes}`}
      >
        {style.label}
      </span>
      {showReference && (
        <span className="font-body text-body-sm text-light-on-surface-variant">
          {source.reference}
        </span>
      )}
    </span>
  );
}
