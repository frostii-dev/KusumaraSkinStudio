export interface FloatingPosition {
  x: number;
  y: number;
}

export interface ClampBoundsOptions {
  x: number;
  y: number;
  width: number;
  height: number;
  boundsWidth: number;
  boundsHeight: number;
  margin?: number;
}

/**
 * Clamps a floating panel's (x, y) coordinates so it stays strictly inside
 * the workspace bounds with a safe outer margin.
 */
export function clampFloatingPosition({
  x,
  y,
  width,
  height,
  boundsWidth,
  boundsHeight,
  margin = 10,
}: ClampBoundsOptions): FloatingPosition {
  const safeMargin = Math.max(0, margin);
  const maxX = Math.max(safeMargin, boundsWidth - width - safeMargin);
  const maxY = Math.max(safeMargin, boundsHeight - height - safeMargin);

  return {
    x: Math.round(Math.max(safeMargin, Math.min(maxX, x))),
    y: Math.round(Math.max(safeMargin, Math.min(maxY, y))),
  };
}

/**
 * Parses clipboard or user-entered text into a normalized #rrggbb hex string,
 * or returns null when the text does not contain a valid 3- or 6-digit hex color.
 */
export function parseClipboardHex(raw: string): string | null {
  const trimmed = raw.trim();
  const match = trimmed.match(/^#?([0-9a-fA-F]{6}|[0-9a-fA-F]{3})$/);
  if (!match) return null;
  const digits = match[1];
  if (digits.length === 3) {
    const r = digits[0] + digits[0];
    const g = digits[1] + digits[1];
    const b = digits[2] + digits[2];
    return `#${r}${g}${b}`.toLowerCase();
  }
  return `#${digits}`.toLowerCase();
}
