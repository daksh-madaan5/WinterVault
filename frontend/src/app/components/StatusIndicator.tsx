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
  ok: "border-success/35 bg-success-soft text-success",
  warn: "border-warning/35 bg-warning-soft text-warning",
  danger: "border-error/35 bg-error-soft text-error",
  info: "border-info/35 bg-info-soft text-info",
  neutral: "border-border-strong/40 bg-surface-soft text-muted",
};

export function StatusIndicator({
  tone,
  label,
  compact = false,
}: StatusIndicatorProps) {
  const iconClass = "h-3.5 w-3.5 shrink-0";

  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-xs border font-ui font-medium ${
        compact ? "px-xs py-0.5 text-caption" : "px-sm py-1 text-ui"
      } ${TONE_CLASSES[tone]}`}
    >
      {tone === "ok" && (
        <CheckCircle2 aria-hidden="true" className={iconClass} />
      )}
      {tone === "warn" && (
        <AlertTriangle aria-hidden="true" className={iconClass} />
      )}
      {tone === "danger" && (
        <XOctagon aria-hidden="true" className={iconClass} />
      )}
      {tone === "info" && <Info aria-hidden="true" className={iconClass} />}
      {tone === "neutral" && (
        <CloudOff aria-hidden="true" className={iconClass} />
      )}
      <span>{label}</span>
    </span>
  );
}
