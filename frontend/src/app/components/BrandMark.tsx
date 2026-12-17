interface BrandMarkProps {
  className?: string;
}

export function BrandMark({ className = "h-7 w-7" }: BrandMarkProps) {
  return (
    <svg
      aria-hidden="true"
      focusable="false"
      viewBox="0 0 32 32"
      fill="none"
      className={className}
    >
      <rect width="32" height="32" rx="7" fill="#9FE870" />
      <path
        d="M5.5 23L12.75 10.5L17.2 18L20.4 13.2L26.5 23H5.5Z"
        fill="#0F291E"
      />
      <path
        d="M12.75 10.5L15.1 14.5H10.4L12.75 10.5Z"
        fill="#F2F7F3"
      />
      <rect x="6" y="24.5" width="20" height="2" rx="1" fill="#0F291E" />
    </svg>
  );
}
