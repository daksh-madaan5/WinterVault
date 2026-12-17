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
  warn: "bg-warn-bg text-warn-ink",
  danger: "bg-light-error-container text-light-on-error-container",
  info: "bg-light-surface-container-low text-dark-green-ink border border-light-outline-variant/60",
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
      className={`flex flex-col gap-gutter-sm rounded-panel px-gutter-lg py-gutter-sm sm:flex-row sm:items-center sm:justify-between ${VARIANT_STYLES[variant]}`}
    >
      <div className="flex items-start gap-2.5">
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
          <Info aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0 text-deep-forest" />
        )}
        <div className="space-y-0.5 font-body text-body-sm">
          <p className="font-label text-label-md font-semibold">{title}</p>
          <div>{children}</div>
        </div>
      </div>

      <div className="flex shrink-0 flex-wrap items-center gap-2">
        {action}
        {onDismiss && (
          <button
            type="button"
            onClick={onDismiss}
            aria-label={`Dismiss ${title}`}
            className="wv-transition inline-flex min-h-[34px] min-w-[34px] items-center justify-center rounded-full bg-black/5 px-1.5 hover:bg-black/10"
          >
            <X aria-hidden="true" className="h-4 w-4" />
          </button>
        )}
      </div>
    </div>
  );
}
