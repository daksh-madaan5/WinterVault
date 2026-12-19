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

/**
 * High-contrast Alpine Field Manual carbon chart tooltip overlay.
 * Exported under both names to preserve import compatibility.
 */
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
    <div className="min-w-[190px] rounded-md border border-white/15 bg-ink px-sm py-xs text-on-rail shadow-overlay">
      {title && (
        <p className="font-ui text-ui font-semibold text-on-rail">{title}</p>
      )}
      {subtitle && (
        <p className="mt-0.5 font-mono text-technical text-action">
          {subtitle}
        </p>
      )}
      <div className="mt-xs flex flex-col gap-1 border-t border-white/12 pt-xs tabular-nums">
        {items.map((item, idx) => (
          <div
            key={`${item.label}-${idx}`}
            className="flex items-center justify-between gap-md font-ui text-caption"
          >
            <span className="inline-flex items-center gap-1.5 text-on-rail/80">
              {item.color && (
                <span
                  aria-hidden="true"
                  className="h-2 w-2 shrink-0 rounded-xs border border-white/40"
                  style={{ backgroundColor: item.color }}
                />
              )}
              <span>{item.label}</span>
            </span>
            <strong className="font-mono text-technical font-medium text-on-rail">
              {item.value}
            </strong>
          </div>
        ))}
      </div>
    </div>
  );
}
