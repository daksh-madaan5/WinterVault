interface BrandMarkProps {
  className?: string;
}

/**
 * Original geometric WinterVault Alpine Field Manual mark:
 * crisp mountain ridge silhouette anchored over a supply vault bar.
 */
export function BrandMark({ className = "h-8 w-8" }: BrandMarkProps) {
  return (
    <span
      className={`inline-flex shrink-0 items-center justify-center rounded-sm border border-action/45 bg-deep-teal text-action ${className}`}
    >
      <svg
        width="18"
        height="18"
        viewBox="0 0 24 24"
        fill="none"
        aria-hidden="true"
        focusable="false"
      >
        <path
          d="M3 16.5L9.5 7.5L13.5 13L16.5 9.5L21 16.5"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="square"
          strokeLinejoin="miter"
        />
        <path
          d="M4 19.5H20"
          stroke="#FFFFFF"
          strokeWidth="2"
          strokeLinecap="square"
        />
      </svg>
    </span>
  );
}
