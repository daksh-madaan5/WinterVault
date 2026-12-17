interface BrandMarkProps {
  className?: string;
}

/**
 * Approved Soft Alpine WinterVault circular emblem (Deep Forest + Vibrant Lime ridge arcs).
 */
export function BrandMark({ className = "h-9 w-9" }: BrandMarkProps) {
  return (
    <span
      className={`inline-flex shrink-0 items-center justify-center rounded-full bg-deep-forest text-vibrant-lime ${className}`}
    >
      <svg
        width="20"
        height="20"
        viewBox="0 0 24 24"
        fill="none"
        aria-hidden="true"
        focusable="false"
      >
        <path
          d="M3.5 17.5C6.5 10.5 9.5 7 12 7C14.5 7 17.5 10.5 20.5 17.5"
          stroke="currentColor"
          strokeWidth="2.2"
          strokeLinecap="round"
        />
        <path
          d="M7.5 17.5C9.3 13.8 10.7 12.2 12 12.2C13.3 12.2 14.7 13.8 16.5 17.5"
          stroke="currentColor"
          strokeWidth="1.6"
          strokeLinecap="round"
          opacity="0.7"
        />
        <circle cx="12" cy="15.5" r="2.2" fill="currentColor" />
      </svg>
    </span>
  );
}
