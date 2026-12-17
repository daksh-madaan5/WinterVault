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
  warn: "bg-[#FFF7ED] border-[#FDBA74] text-[#7C2D12]",
  danger: "bg-[#FEF2F2] border-[#FCA5A5] text-[#991B1B]",
  info: "bg-[#F0F9FF] border-[#7DD3FC] text-[#0C4A6E]",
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
      className={`flex flex-col gap-3 rounded-md border px-4 py-3 sm:flex-row sm:items-start sm:justify-between ${VARIANT_STYLES[variant]}`}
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
          <Info aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0" />
        )}
        <div className="space-y-1 text-compact">
          <p className="font-semibold">{title}</p>
          <div>{children}</div>
        </div>
      </div>

      <div className="flex shrink-0 items-center gap-2">
        {action}
        {onDismiss && (
          <button
            type="button"
            onClick={onDismiss}
            aria-label={`Dismiss ${title}`}
            className="wv-transition inline-flex min-h-[32px] min-w-[32px] items-center justify-center rounded border border-current/25 px-1.5 hover:bg-black/5"
          >
            <X aria-hidden="true" className="h-4 w-4" />
          </button>
        )}
      </div>
    </div>
  );
}
