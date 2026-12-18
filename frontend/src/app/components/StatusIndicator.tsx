import {
  AlertTriangle,
  CheckCircle2,
  CloudOff,
  Info,
  XOctagon,
} from "lucide-react";

export type StatusTone = "ok" | "warn" | "danger" | "info" | "neutral";

interface StatusIndicatorProps {
  tone: StatusTone;
  label: string;
  compact?: boolean;
}

const TONE_CLASSES: Record<StatusTone, string> = {
  ok: "bg-pale-lime/70 text-dark-green-ink",
  warn: "bg-warn-bg text-warn-ink",
  danger: "bg-light-error-container text-light-on-error-container",
  info: "bg-light-surface-container-low text-deep-forest",
  neutral: "bg-alpine-sage/75 text-light-on-surface-variant",
};

export function StatusIndicator({
  tone,
  label,
  compact = false,
}: StatusIndicatorProps) {
  const iconClass = "h-3.5 w-3.5 shrink-0";

  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full font-label font-semibold ${
        compact ? "px-2.5 py-0.5 text-label-sm" : "px-3 py-1 text-label-md"
      } ${TONE_CLASSES[tone]}`}
    >
      {tone === "ok" && <CheckCircle2 aria-hidden="true" className={iconClass} />}
      {tone === "warn" && <AlertTriangle aria-hidden="true" className={iconClass} />}
      {tone === "danger" && <XOctagon aria-hidden="true" className={iconClass} />}
      {tone === "info" && <Info aria-hidden="true" className={iconClass} />}
      {tone === "neutral" && <CloudOff aria-hidden="true" className={iconClass} />}
      <span>{label}</span>
    </span>
  );
}
