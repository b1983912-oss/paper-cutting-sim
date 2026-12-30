import { isInsideDomain } from './folds.js';

const CALLIGRAPHY_ANGLE = -Math.PI / 5; // -36 deg traditional brush tilt
const COS_T = Math.cos(CALLIGRAPHY_ANGLE);
const SIN_T = Math.sin(CALLIGRAPHY_ANGLE);

/**
 * Computes target brush radius (in domain pixels) for round vs calligraphy brush shapes
 * using pointer velocity and (when available) stylus pressure.
 */
export function computeBrushRadius(baseRadiusPx, options = {}) {
  const {
    shape = 'round',
    speedNorm = 0,
    pressure = 0.5,
    pointerType = 'mouse',
  } = options;

  if (shape !== 'calligraphy') {
    return baseRadiusPx;
  }

  // Slower motion swells the stroke; faster sweeps slim it down
  const speedScale = Math.max(0.32, Math.min(1.30, 1.26 - speedNorm * 0.62));
  const hasRealPressure =
    pointerType === 'pen' || (Number.isFinite(pressure) && pressure > 0 && Math.abs(pressure - 0.5) > 0.02);

  const scale = hasRealPressure
    ? 0.6 * (0.35 + Math.min(1, Math.max(0, pressure)) * 1.15) + 0.4 * speedScale
    : speedScale;

  return Math.max(1.2, baseRadiusPx * scale);
}

/**
 * Stamps a single brush dab onto `mask` within the fundamental fold domain.
 */
export function stampBrushDab(mask, foldId, domainSize, u, v, radiusPx, value, shape = 'round') {
  const denom = domainSize - 1;
  const cx = Math.round(u * denom);
  const cy = Math.round(v * denom);
  const rad = Math.max(1.2, radiusPx);
  const bound = Math.ceil(rad * (shape === 'calligraphy' ? 1.15 : 1));

  const y0 = Math.max(0, cy - bound);
  const y1 = Math.min(domainSize - 1, cy + bound);
  const x0 = Math.max(0, cx - bound);
  const x1 = Math.min(domainSize - 1, cx + bound);

  if (shape === 'calligraphy') {
    const invA2 = 1 / ((rad * 1.08) * (rad * 1.08));
    const invB2 = 1 / ((rad * 0.64) * (rad * 0.64));
    for (let y = y0; y <= y1; y++) {
      const dy = y - cy;
      for (let x = x0; x <= x1; x++) {
        const dx = x - cx;
        const rx = dx * COS_T + dy * SIN_T;
        const ry = -dx * SIN_T + dy * COS_T;
        if (rx * rx * invA2 + ry * ry * invB2 <= 1 && isInsideDomain(foldId, x / denom, y / denom)) {
          mask[y * domainSize + x] = value;
        }
      }
    }
    return;
  }

  const r2 = rad * rad;
  for (let y = y0; y <= y1; y++) {
    const dy = y - cy;
    for (let x = x0; x <= x1; x++) {
      const dx = x - cx;
      if (dx * dx + dy * dy <= r2 && isInsideDomain(foldId, x / denom, y / denom)) {
        mask[y * domainSize + x] = value;
      }
    }
  }
}

/**
 * Interpolates brush dabs and radius smoothly along a stroke segment [p0 -> p1].
 */
export function paintBrushStrokeSegment(mask, foldId, domainSize, p0, p1, r0, r1, value, shape = 'round') {
  const dist = Math.hypot(p1.u - p0.u, p1.v - p0.v);
  const steps = Math.max(1, Math.ceil(dist * domainSize * 1.1));
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const u = p0.u + (p1.u - p0.u) * t;
    const v = p0.v + (p1.v - p0.v) * t;
    const r = r0 + (r1 - r0) * t;
    stampBrushDab(mask, foldId, domainSize, u, v, r, value, shape);
  }
}
