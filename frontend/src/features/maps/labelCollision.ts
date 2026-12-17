/**
 * Pure screen-space label collision solver for MapLibre HTML markers.
 * Never alters geographic node coordinates — only chooses a non-overlapping
 * offset placement ("bottom" | "top" | "right" | "left") or collapses
 * lower-priority labels when dense nodes crowd inside narrow viewports.
 */

export type LabelPlacement = "bottom" | "top" | "right" | "left" | "hidden";

export interface ProjectedLabelCandidate {
  id: string;
  x: number;
  y: number;
  dotRadius: number;
  pillWidth: number;
  pillHeight: number;
  priority: number;
}

export interface LabelViewportBounds {
  width: number;
  height: number;
  insetTop: number;
  insetBottom: number;
  insetLeft: number;
  insetRight: number;
}

interface Box {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

const GAP = 5;
const MARGIN = 4;

function candidateBox(
  c: ProjectedLabelCandidate,
  placement: Exclude<LabelPlacement, "hidden">
): Box {
  const r = c.dotRadius;
  const w = c.pillWidth;
  const h = c.pillHeight;
  switch (placement) {
    case "bottom":
      return {
        left: c.x - w / 2,
        top: c.y + r + GAP,
        right: c.x + w / 2,
        bottom: c.y + r + GAP + h,
      };
    case "top":
      return {
        left: c.x - w / 2,
        top: c.y - r - GAP - h,
        right: c.x + w / 2,
        bottom: c.y - r - GAP,
      };
    case "right":
      return {
        left: c.x + r + GAP,
        top: c.y - h / 2,
        right: c.x + r + GAP + w,
        bottom: c.y + h / 2,
      };
    case "left":
      return {
        left: c.x - r - GAP - w,
        top: c.y - h / 2,
        right: c.x - r - GAP,
        bottom: c.y + h / 2,
      };
  }
}

function boxesOverlap(a: Box, b: Box): boolean {
  return !(
    a.right + MARGIN <= b.left ||
    a.left >= b.right + MARGIN ||
    a.bottom + MARGIN <= b.top ||
    a.top >= b.bottom + MARGIN
  );
}

function isInsideViewport(box: Box, bounds: LabelViewportBounds): boolean {
  return (
    box.left >= bounds.insetLeft &&
    box.right <= bounds.width - bounds.insetRight &&
    box.top >= bounds.insetTop &&
    box.bottom <= bounds.height - bounds.insetBottom
  );
}

/**
 * Resolves non-overlapping placements for projected markers in descending priority.
 * Also protects every marker's own dot footprint from being covered by another
 * node's text pill.
 */
export function resolveLabelPlacements(
  candidates: ProjectedLabelCandidate[],
  bounds: LabelViewportBounds
): Map<string, LabelPlacement> {
  const result = new Map<string, LabelPlacement>();
  if (bounds.width <= 0 || bounds.height <= 0) {
    for (const c of candidates) {
      result.set(c.id, "bottom");
    }
    return result;
  }

  // Reserve dot circles as small obstacles so a neighbor's text pill never covers a node dot
  const dotBoxes = new Map<string, Box>(
    candidates.map((c) => [
      c.id,
      {
        left: c.x - c.dotRadius,
        top: c.y - c.dotRadius,
        right: c.x + c.dotRadius,
        bottom: c.y + c.dotRadius,
      },
    ])
  );

  const placedPillBoxes: Box[] = [];
  const ordered = [...candidates].sort((a, b) => b.priority - a.priority);
  const placementsToTry: Array<Exclude<LabelPlacement, "hidden">> = [
    "bottom",
    "top",
    "right",
    "left",
  ];

  for (const c of ordered) {
    let chosen: LabelPlacement = "hidden";

    for (const dir of placementsToTry) {
      const box = candidateBox(c, dir);
      if (!isInsideViewport(box, bounds)) continue;

      let collides = false;
      for (const existing of placedPillBoxes) {
        if (boxesOverlap(box, existing)) {
          collides = true;
          break;
        }
      }
      if (collides) continue;

      for (const [otherId, dotBox] of dotBoxes.entries()) {
        if (otherId === c.id) continue;
        if (boxesOverlap(box, dotBox)) {
          collides = true;
          break;
        }
      }
      if (collides) continue;

      chosen = dir;
      placedPillBoxes.push(box);
      break;
    }

    // Selected node (priority >= 100) always remains visible even if viewport is ultra-tight
    if (chosen === "hidden" && c.priority >= 100) {
      const fallbackDir =
        c.y < bounds.height / 2 ? ("bottom" as const) : ("top" as const);
      chosen = fallbackDir;
      placedPillBoxes.push(candidateBox(c, fallbackDir));
    }

    result.set(c.id, chosen);
  }

  return result;
}
