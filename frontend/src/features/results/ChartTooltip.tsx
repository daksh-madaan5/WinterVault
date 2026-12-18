export interface TooltipItem {
  label: string;
  value: string;
  color?: string;
}

export interface SoftAlpineTooltipProps {
  active?: boolean;
  title?: string;
  subtitle?: string;
  items: TooltipItem[];
}

export function SoftAlpineTooltipCard({
  active,
  title,
  subtitle,
  items,
}: SoftAlpineTooltipProps) {
  if (!active || items.length === 0) {
    return null;
  }

  return (
    <div className="min-w-[180px] rounded-secondary bg-deep-forest px-3.5 py-2.5 text-white shadow-lg ring-1 ring-white/15">
      {title && (
        <p className="font-headline text-label-md font-semibold text-white">
          {title}
        </p>
      )}
      {subtitle && (
        <p className="mt-0.5 font-label text-[11px] text-pale-lime">
          {subtitle}
        </p>
      )}
      <div className="mt-2 flex flex-col gap-1 tabular-nums">
        {items.map((item, idx) => (
          <div
            key={`${item.label}-${idx}`}
            className="flex items-center justify-between gap-4 font-label text-label-sm"
          >
            <span className="inline-flex items-center gap-1.5 text-pale-lime">
              {item.color && (
                <span
                  aria-hidden="true"
                  className="h-2 w-2 shrink-0 rounded-full ring-1 ring-white/40"
                  style={{ backgroundColor: item.color }}
                />
              )}
              <span>{item.label}</span>
            </span>
            <strong className="font-semibold text-white">{item.value}</strong>
          </div>
        ))}
      </div>
    </div>
  );
}
