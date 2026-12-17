import type { Source, SourceKind } from "@contracts/ts/index";

interface SourceBadgeProps {
  source: Source;
  showReference?: boolean;
}

const KIND_STYLES: Record<SourceKind, { label: string; classes: string }> = {
  historical: {
    label: "Historical",
    classes: "bg-[#F0F9FF] text-[#0C4A6E] border-[#BAE6FD]",
  },
  forecast: {
    label: "Forecast",
    classes: "bg-[#ECFEFF] text-[#155E75] border-[#A5F3FC]",
  },
  operator: {
    label: "Operator",
    classes: "bg-[#ECFDF3] text-[#14532D] border-[#86EFAC]",
  },
  synthetic: {
    label: "Synthetic",
    classes: "bg-[#F1F5F9] text-[#334155] border-[#CBD5E1]",
  },
  derived: {
    label: "Derived",
    classes: "bg-[#FFFBEB] text-[#78350F] border-[#FDE68A]",
  },
};

export function SourceBadge({
  source,
  showReference = false,
}: SourceBadgeProps) {
  const style = KIND_STYLES[source.kind];
  return (
    <span className="inline-flex flex-col gap-0.5">
      <span
        className={`inline-flex w-fit items-center rounded border px-2 py-0.5 text-compact font-medium ${style.classes}`}
      >
        {style.label}
      </span>
      {showReference && (
        <span className="text-compact text-ink-muted">{source.reference}</span>
      )}
    </span>
  );
}
