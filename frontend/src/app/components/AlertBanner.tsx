import React from "react";
import { AlertTriangle, Info, X, XOctagon } from "lucide-react";

export type BannerVariant = "warn" | "danger" | "info";

interface AlertBannerProps {
  variant: BannerVariant;
  title: string;
  children: React.ReactNode;
  action?: React.ReactNode;
  onDismiss?: () => void;
}

const VARIANT_STYLES: Record<BannerVariant, string> = {
  warn: "border-warning/35 border-l-warning bg-warning-soft text-warning",
  danger: "border-error/35 border-l-error bg-error-soft text-error",
  info: "border-info/35 border-l-info bg-info-soft text-info",
};

export function AlertBanner({
  variant,
  title,
  children,
  action,
  onDismiss,
}: AlertBannerProps) {
  const role = variant === "danger" ? "alert" : "status";

  return (
    <div
      role={role}
      className={`flex flex-col gap-sm rounded-md border border-l-[3px] px-md py-sm sm:flex-row sm:items-center sm:justify-between ${VARIANT_STYLES[variant]}`}
    >
      <div className="flex items-start gap-sm">
        {variant === "warn" && (
          <AlertTriangle
            aria-hidden="true"
            className="mt-0.5 h-4 w-4 shrink-0"
          />
        )}
        {variant === "danger" && (
          <XOctagon aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0" />
        )}
        {variant === "info" && (
          <Info aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0" />
        )}
        <div className="space-y-xxs font-body text-ui">
          <p className="font-semibold text-ink">{title}</p>
          <div className="text-caption text-body">{children}</div>
        </div>
      </div>

      <div className="flex shrink-0 flex-wrap items-center gap-xs">
        {action}
        {onDismiss && (
          <button
            type="button"
            onClick={onDismiss}
            aria-label={`Dismiss ${title}`}
            className="wv-transition inline-flex min-h-[36px] min-w-[36px] items-center justify-center rounded-sm border border-border-strong/50 bg-surface/80 text-ink hover:bg-surface"
          >
            <X aria-hidden="true" className="h-4 w-4" />
          </button>
        )}
      </div>
    </div>
  );
}
