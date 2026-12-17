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
  ok: "bg-[#ECFDF3] text-[#14532D] border-[#86EFAC]",
  warn: "bg-[#FFF7ED] text-[#7C2D12] border-[#FDBA74]",
  danger: "bg-[#FEF2F2] text-[#991B1B] border-[#FCA5A5]",
  info: "bg-[#F0F9FF] text-[#0C4A6E] border-[#7DD3FC]",
  neutral: "bg-[#F1F5F9] text-[#334155] border-[#CBD5E1]",
};

export function StatusIndicator({
  tone,
  label,
  compact = false,
}: StatusIndicatorProps) {
  const iconClass = "h-3.5 w-3.5 shrink-0";

  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded border font-medium ${
        compact ? "px-2 py-0.5 text-compact" : "px-2.5 py-1 text-compact"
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
