import type React from "react";

/**
 * Shared WAI-ARIA APG keyboard navigation helper for horizontal `role="tablist"`
 * controls (selection-follows-focus with roving tabindex).
 *
 * Handles ArrowLeft, ArrowRight, Home, and End, updates the selected tab, and
 * moves DOM focus to the corresponding tab button inside the same tablist.
 */
export function handleTablistKeyDown<T extends string>(
  event: React.KeyboardEvent<HTMLButtonElement>,
  keys: readonly T[],
  currentKey: T,
  onSelect: (nextKey: T) => void
): void {
  if (keys.length === 0) return;

  const currentIdx = keys.indexOf(currentKey);
  let nextIdx = -1;

  switch (event.key) {
    case "ArrowRight":
      nextIdx = currentIdx < 0 ? 0 : (currentIdx + 1) % keys.length;
      break;
    case "ArrowLeft":
      nextIdx =
        currentIdx < 0 ? keys.length - 1 : (currentIdx - 1 + keys.length) % keys.length;
      break;
    case "Home":
      nextIdx = 0;
      break;
    case "End":
      nextIdx = keys.length - 1;
      break;
    default:
      return;
  }

  event.preventDefault();
  const nextKey = keys[nextIdx];
  onSelect(nextKey);

  const tablist = event.currentTarget.closest('[role="tablist"]');
  if (tablist) {
    const tabs = tablist.querySelectorAll<HTMLButtonElement>('[role="tab"]');
    tabs[nextIdx]?.focus();
  }
}
