export interface CurvesPoint {
  x: number; // 0 to 255
  y: number; // 0 to 255
}

export interface CurvesParams {
  channel: 'rgb' | 'r' | 'g' | 'b';
  pointsRgb: CurvesPoint[];
  pointsR: CurvesPoint[];
  pointsG: CurvesPoint[];
  pointsB: CurvesPoint[];
}

export function getDefaultCurvesPoints(): CurvesPoint[] {
  return [
    { x: 0, y: 0 },
    { x: 255, y: 255 },
  ];
}

function clampByte(v: number): number {
  return v <= 0 ? 0 : v >= 255 ? 255 : Math.round(v);
}

/**
 * Evaluates a monotonic cubic Hermite spline (Fritsch-Carlson method) across
 * control points to build a smooth, overshoot-free 256-entry lookup table (LUT).
 */
export function buildCurvesLUT(points: CurvesPoint[]): Uint8Array {
  const lut = new Uint8Array(256);
  if (!points || points.length === 0) {
    for (let i = 0; i < 256; i++) lut[i] = i;
    return lut;
  }

  // Sort by x ascending and deduplicate identical x coordinates (keeping last)
  const rawSorted = [...points]
    .map((p) => ({
      x: Math.max(0, Math.min(255, p.x)),
      y: Math.max(0, Math.min(255, p.y)),
    }))
    .sort((a, b) => a.x - b.x);

  const sorted: CurvesPoint[] = [];
  for (const pt of rawSorted) {
    if (sorted.length > 0 && sorted[sorted.length - 1].x === pt.x) {
      sorted[sorted.length - 1] = pt;
    } else {
      sorted.push(pt);
    }
  }

  // Flat-extend endpoints to 0 and 255
  if (sorted[0].x > 0) {
    sorted.unshift({ x: 0, y: sorted[0].y });
  }
  if (sorted[sorted.length - 1].x < 255) {
    sorted.push({ x: 255, y: sorted[sorted.length - 1].y });
  }

  const n = sorted.length;
  if (n === 1) {
    lut.fill(clampByte(sorted[0].y));
    return lut;
  }

  if (n === 2) {
    const p0 = sorted[0];
    const p1 = sorted[1];
    const dx = p1.x - p0.x || 1;
    for (let i = 0; i < 256; i++) {
      const t = (i - p0.x) / dx;
      lut[i] = clampByte(p0.y + t * (p1.y - p0.y));
    }
    return lut;
  }

  // Secant slopes between consecutive points
  const dx: number[] = new Array(n - 1);
  const m: number[] = new Array(n - 1);
  for (let i = 0; i < n - 1; i++) {
    dx[i] = sorted[i + 1].x - sorted[i].x;
    m[i] = (sorted[i + 1].y - sorted[i].y) / dx[i];
  }

  // Initial tangents
  const tangents: number[] = new Array(n);
  tangents[0] = m[0];
  tangents[n - 1] = m[n - 2];
  for (let i = 1; i < n - 1; i++) {
    if (m[i - 1] * m[i] <= 0) {
      tangents[i] = 0;
    } else {
      tangents[i] = (m[i - 1] + m[i]) * 0.5;
    }
  }

  // Fritsch-Carlson monotonicity constraint to prevent overshoot/ringing
  for (let i = 0; i < n - 1; i++) {
    if (Math.abs(m[i]) < 1e-6) {
      tangents[i] = 0;
      tangents[i + 1] = 0;
    } else {
      const alpha = tangents[i] / m[i];
      const beta = tangents[i + 1] / m[i];
      const hypot = Math.hypot(alpha, beta);
      if (hypot > 3) {
        const tau = 3 / hypot;
        tangents[i] = tau * alpha * m[i];
        tangents[i + 1] = tau * beta * m[i];
      }
    }
  }

  // Sample spline into 256-entry LUT
  let seg = 0;
  for (let x = 0; x < 256; x++) {
    while (seg < n - 2 && x > sorted[seg + 1].x) {
      seg++;
    }
    const p0 = sorted[seg];
    const p1 = sorted[seg + 1];
    const h = dx[seg];
    const t = (x - p0.x) / h;
    const t2 = t * t;
    const t3 = t2 * t;

    const h00 = 2 * t3 - 3 * t2 + 1;
    const h10 = t3 - 2 * t2 + t;
    const h01 = -2 * t3 + 3 * t2;
    const h11 = t3 - t2;

    const val = h00 * p0.y + h10 * h * tangents[seg] + h01 * p1.y + h11 * h * tangents[seg + 1];
    lut[x] = clampByte(val);
  }

  return lut;
}

/**
 * Checks whether a curve deviates meaningfully from the identity diagonal (0,0)->(255,255).
 */
export function isIdentityCurve(points: CurvesPoint[] | undefined): boolean {
  if (!points || points.length === 0) return true;
  if (points.length === 2) {
    return (
      points[0].x === 0 &&
      points[0].y === 0 &&
      points[1].x === 255 &&
      points[1].y === 255
    );
  }
  return false;
}
