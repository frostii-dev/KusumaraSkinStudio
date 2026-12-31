import type { BodyPartId, UVRect } from '../types/skin';

export interface UVBoundarySegment {
  orientation: 'h' | 'v';
  /** Fixed coordinate in texture space (y for horizontal, x for vertical). */
  coord: number;
  /** Start coordinate along the edge in texture space. */
  start: number;
  /** End coordinate along the edge in texture space. */
  end: number;
  part: BodyPartId;
  color: string;
  highlighted: boolean;
}

export interface ScreenSpaceLineBar {
  /** Backing-store pixel X coordinate. */
  x: number;
  /** Backing-store pixel Y coordinate. */
  y: number;
  /** Backing-store pixel width. */
  w: number;
  /** Backing-store pixel height. */
  h: number;
  color: string;
  highlighted: boolean;
}

/**
 * Splits a list of UVRects into deduplicated unit-edge segments ordered so
 * highlighted body-part boundaries win over non-highlighted neighbors and
 * shared edges are never double-drawn (preventing thick overlapping seams).
 */
export function buildDeduplicatedUVBoundarySegments(
  rects: UVRect[],
  partColors: Record<BodyPartId, string>,
  activeBodyPart: BodyPartId | null,
): UVBoundarySegment[] {
  // Store 1px unit segments keyed by orientation:coord:unitStart so shared edges collapse cleanly
  const edgeMap = new Map<string, UVBoundarySegment>();

  const registerEdge = (
    orientation: 'h' | 'v',
    coord: number,
    start: number,
    end: number,
    part: BodyPartId,
    highlighted: boolean,
  ) => {
    const color = highlighted ? '#a3e635' : `${partColors[part]}cc`;
    for (let u = start; u < end; u++) {
      const key = `${orientation}:${coord}:${u}`;
      const existing = edgeMap.get(key);
      if (!existing || (highlighted && !existing.highlighted)) {
        edgeMap.set(key, {
          orientation,
          coord,
          start: u,
          end: u + 1,
          part,
          color,
          highlighted,
        });
      }
    }
  };

  for (const r of rects) {
    const highlighted = activeBodyPart === r.part;
    registerEdge('h', r.y, r.x, r.x + r.w, r.part, highlighted);
    registerEdge('h', r.y + r.h, r.x, r.x + r.w, r.part, highlighted);
    registerEdge('v', r.x, r.y, r.y + r.h, r.part, highlighted);
    registerEdge('v', r.x + r.w, r.y, r.y + r.h, r.part, highlighted);
  }

  // Coalesce contiguous collinear unit edges of matching color & highlight into clean spans
  const sorted = Array.from(edgeMap.values()).sort((a, b) => {
    if (a.highlighted !== b.highlighted) return a.highlighted ? 1 : -1; // draw highlights on top
    if (a.orientation !== b.orientation) return a.orientation < b.orientation ? -1 : 1;
    if (a.coord !== b.coord) return a.coord - b.coord;
    if (a.color !== b.color) return a.color < b.color ? -1 : 1;
    return a.start - b.start;
  });

  const merged: UVBoundarySegment[] = [];
  for (const seg of sorted) {
    const prev = merged[merged.length - 1];
    if (
      prev &&
      prev.orientation === seg.orientation &&
      prev.coord === seg.coord &&
      prev.color === seg.color &&
      prev.highlighted === seg.highlighted &&
      prev.end === seg.start
    ) {
      prev.end = seg.end;
    } else {
      merged.push({ ...seg });
    }
  }
  return merged;
}

/**
 * Computes exact screen-space rectangle geometry in backing-store pixels so every
 * UV boundary line maintains a constant 1 CSS pixel visual thickness at ALL zoom
 * levels and ALL device pixel ratios (including fractional DPR like 1.25 / 1.5).
 *
 * Clamps edge coordinates inside `[0, backingSize - thicknessPx]` so outer borders
 * never get clipped off the canvas edge at low zoom or low viewport resolutions.
 */
export function projectUVSegmentToScreenBar(
  seg: UVBoundarySegment,
  zoom: number,
  dpr: number,
  canvasCssW: number,
  canvasCssH: number,
): ScreenSpaceLineBar {
  const safeDpr = Number.isFinite(dpr) && dpr > 0 ? dpr : 1;
  // Exact 1 CSS pixel thickness expressed in backing-store pixels
  const thicknessPx = Math.max(1, Math.round(safeDpr));
  const backingW = Math.max(thicknessPx, Math.round(canvasCssW * safeDpr));
  const backingH = Math.max(thicknessPx, Math.round(canvasCssH * safeDpr));
  const scale = zoom * safeDpr;

  if (seg.orientation === 'h') {
    const rawY = Math.round(seg.coord * scale);
    const y = Math.max(0, Math.min(backingH - thicknessPx, rawY));
    const x0 = Math.max(0, Math.min(backingW, Math.round(seg.start * scale)));
    const x1 = Math.max(x0 + thicknessPx, Math.min(backingW, Math.round(seg.end * scale)));
    return {
      x: x0,
      y,
      w: x1 - x0,
      h: thicknessPx,
      color: seg.color,
      highlighted: seg.highlighted,
    };
  }

  const rawX = Math.round(seg.coord * scale);
  const x = Math.max(0, Math.min(backingW - thicknessPx, rawX));
  const y0 = Math.max(0, Math.min(backingH, Math.round(seg.start * scale)));
  const y1 = Math.max(y0 + thicknessPx, Math.min(backingH, Math.round(seg.end * scale)));
  return {
    x,
    y: y0,
    w: thicknessPx,
    h: y1 - y0,
    color: seg.color,
    highlighted: seg.highlighted,
  };
}
