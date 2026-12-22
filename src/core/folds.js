/**
 * Fold presets and geometric mappings for 2, 4, 6, 8, and 12-fold symmetry.
 *
 * Canonical fundamental-domain canvas is a square [0, size) x [0, size) in normalized
 * coordinates (u, v) in [0, 1] x [0, 1]:
 * - fold2:  Full height, half width. Fold axis on left edge (u = 0).
 * - fold4:  Quarter square. Fold axes on left edge (u = 0) and top edge (v = 0).
 * - fold6:  60-degree wedge (D3 symmetry, 6 sectors). Apex at bottom-left (0, 1) ->Wait:
 *           Let's place apex at (0.1, 0.9) or bottom-left (0, 1)?
 *           Using bottom-left corner (u=0, v=1) as the paper center (apex) makes
 *           radial wedges upright and natural on a screen!
 *           Wait: if apex is at bottom-left (0, 1):
 *           - Ray 1 (theta = 0): bottom edge going right (u from 0 to 1, v = 1)
 *           - Ray 2 (theta = sectorAngle): going up-right at angle sectorAngle above horizontal!
 *           Let's check sector angles:
 *           - fold6: 60 deg wedge -> fits cleanly in [0,1]x[0,1] with radius R = 0.92!
 *           - fold8: 45 deg wedge -> fits cleanly in [0,1]x[0,1] with radius R = 0.95!
 *           - fold12: 30 deg wedge -> fits cleanly in [0,1]x[0,1] with radius R = 0.95!
 */

export const FOLD_PRESETS = {
  fold2: {
    id: 'fold2',
    name: '2 折對稱',
    shortName: '2 折',
    sectors: 2,
    type: 'rect',
    description: '左右對折一次（如蝴蝶、愛心、雙喜基本對稱）',
    guideHint: '將摺痕（中心線）對齊左側虛線，開口朝右',
    defaultQuad: [
      { x: 0.28, y: 0.12 }, // top-left (fold top)
      { x: 0.72, y: 0.12 }, // top-right (open top)
      { x: 0.72, y: 0.88 }, // bottom-right (open bottom)
      { x: 0.28, y: 0.88 }, // bottom-left (fold bottom)
    ],
  },
  fold4: {
    id: 'fold4',
    name: '4 折十字',
    shortName: '4 折',
    sectors: 4,
    type: 'quad',
    description: '上下左右十字對折兩次（四方對稱花紋）',
    guideHint: '中心角對準左上角交點，左邊與上邊為摺痕，右邊與下邊為開口',
    defaultQuad: [
      { x: 0.20, y: 0.16 }, // top-left (center apex)
      { x: 0.80, y: 0.16 }, // top-right (fold)
      { x: 0.80, y: 0.84 }, // bottom-right (open corner)
      { x: 0.20, y: 0.84 }, // bottom-left (fold)
    ],
  },
  fold6: {
    id: 'fold6',
    name: '6 折團花',
    shortName: '6 折',
    sectors: 6,
    type: 'wedge',
    sectorAngle: Math.PI / 3, // 60 deg
    description: '六瓣放射對稱團花（每折 60° 扇形）',
    guideHint: '摺紙尖端（紙心）對準左下角圓點，兩側斜邊為摺痕，外弧為開口',
    defaultQuad: [
      { x: 0.18, y: 0.14 },
      { x: 0.84, y: 0.14 },
      { x: 0.84, y: 0.86 },
      { x: 0.18, y: 0.86 },
    ],
  },
  fold8: {
    id: 'fold8',
    name: '8 折團花',
    shortName: '8 折',
    sectors: 8,
    type: 'wedge',
    sectorAngle: Math.PI / 4, // 45 deg
    description: '經典八瓣雪花／團花（每折 45° 等腰直角扇形）',
    guideHint: '摺紙尖端（紙心）對準左下角圓點，兩側邊為摺痕，外弧為開口',
    defaultQuad: [
      { x: 0.18, y: 0.14 },
      { x: 0.84, y: 0.14 },
      { x: 0.84, y: 0.86 },
      { x: 0.18, y: 0.86 },
    ],
  },
  fold12: {
    id: 'fold12',
    name: '12 折團花',
    shortName: '12 折',
    sectors: 12,
    type: 'wedge',
    sectorAngle: Math.PI / 6, // 30 deg
    description: '精細十二瓣放射團花（每折 30° 細扇形）',
    guideHint: '摺紙尖端（紙心）對準左下角圓點，兩側邊為摺痕，外弧為開口',
    defaultQuad: [
      { x: 0.18, y: 0.14 },
      { x: 0.84, y: 0.14 },
      { x: 0.84, y: 0.86 },
      { x: 0.18, y: 0.86 },
    ],
  },
};

export const WEDGE_ORIGIN = { u: 0.06, v: 0.94 };
export const WEDGE_RADIUS = 0.86;

/**
 * Checks whether normalized coordinate (u, v) in [0, 1]^2 lies inside the
 * folded paper's fundamental domain.
 */
export function isInsideDomain(foldId, u, v, pad = 0) {
  const preset = FOLD_PRESETS[foldId];
  if (!preset) return false;

  if (preset.type === 'rect' || preset.type === 'quad') {
    return u >= -pad && u <= 1 + pad && v >= -pad && v <= 1 + pad;
  }

  // Radial wedge with apex at WEDGE_ORIGIN (u0, v0),
  // angle 0 along +u (right), angle sectorAngle going up (-v).
  const dx = u - WEDGE_ORIGIN.u;
  const dy = WEDGE_ORIGIN.v - v; // positive upward
  const r = Math.hypot(dx, dy);
  if (r > WEDGE_RADIUS + pad) return false;
  if (r < 1e-4) return true;

  const angle = Math.atan2(dy, dx);
  // Allow tiny angular tolerance on boundaries
  const angTol = pad > 0 ? Math.min(0.03, pad / Math.max(r, 0.1)) : 0.004;
  return angle >= -angTol && angle <= preset.sectorAngle + angTol;
}

/**
 * Checks whether normalized (u, v) is near a folded edge (spine) rather than
 * an open cuttable outer edge. Used to anchor kept paper regions automatically.
 */
export function isNearFoldSpine(foldId, u, v, threshold = 0.035) {
  const preset = FOLD_PRESETS[foldId];
  if (!preset) return false;

  if (preset.type === 'rect') {
    // Left edge is the single fold spine
    return u >= 0 && u <= threshold && v >= 0 && v <= 1;
  }

  if (preset.type === 'quad') {
    // Left edge (u=0) and top edge (v=0) are fold spines
    const nearLeft = u >= 0 && u <= threshold && v >= 0 && v <= 1;
    const nearTop = v >= 0 && v <= threshold && u >= 0 && u <= 1;
    return nearLeft || nearTop;
  }

  // Radial wedge: both radial rays (angle=0 and angle=sectorAngle) and apex are fold spines
  const dx = u - WEDGE_ORIGIN.u;
  const dy = WEDGE_ORIGIN.v - v;
  const r = Math.hypot(dx, dy);
  if (r > WEDGE_RADIUS) return false;
  if (r <= threshold * 1.4) return true;

  const angle = Math.atan2(dy, dx);
  if (angle < -0.02 || angle > preset.sectorAngle + 0.02) return false;

  // Distance to ray 0 (dy) and ray sectorAngle
  const distRay0 = Math.abs(dy);
  const sinA = Math.sin(preset.sectorAngle);
  const cosA = Math.cos(preset.sectorAngle);
  const distRay1 = Math.abs(-dx * sinA + dy * cosA);
  return distRay0 <= threshold || distRay1 <= threshold;
}

/**
 * Checks whether normalized (u, v) is near an open outer edge (cuttable edge).
 */
export function isNearOpenEdge(foldId, u, v, threshold = 0.035) {
  const preset = FOLD_PRESETS[foldId];
  if (!preset) return false;

  if (preset.type === 'rect') {
    return (
      u >= 1 - threshold ||
      v <= threshold ||
      v >= 1 - threshold
    );
  }

  if (preset.type === 'quad') {
    return u >= 1 - threshold || v >= 1 - threshold;
  }

  // Radial wedge: outer arc r near WEDGE_RADIUS
  const dx = u - WEDGE_ORIGIN.u;
  const dy = WEDGE_ORIGIN.v - v;
  const r = Math.hypot(dx, dy);
  return r >= WEDGE_RADIUS - threshold && r <= WEDGE_RADIUS + 0.01;
}

/**
 * Maps an unfolded output coordinate (nx, ny) in [-1, 1] x [-1, 1]
 * back to normalized fundamental-domain coordinate (u, v) in [0, 1]^2.
 * Returns null if (nx, ny) lies outside the unfolded paper sheet.
 */
export function mapUnfoldedToDomain(foldId, nx, ny) {
  const preset = FOLD_PRESETS[foldId];
  if (!preset) return null;

  if (preset.type === 'rect') {
    // Unfolded sheet covers [-1, 1] x [-1, 1]. Fold axis is nx = 0.
    // Right half (nx >= 0) maps directly to u = nx, v = (ny + 1) / 2.
    // Left half (nx < 0) mirrors across nx = 0.
    if (Math.abs(nx) > 1 || Math.abs(ny) > 1) return null;
    return {
      u: Math.abs(nx),
      v: (ny + 1) * 0.5,
    };
  }

  if (preset.type === 'quad') {
    // Unfolded sheet covers [-1, 1] x [-1, 1]. Fold axes are nx = 0 and ny = 0.
    // Bottom-right quadrant (nx >= 0, ny >= 0) maps directly to u = nx, v = ny.
    if (Math.abs(nx) > 1 || Math.abs(ny) > 1) return null;
    return {
      u: Math.abs(nx),
      v: Math.abs(ny),
    };
  }

  // Radial wedge (circular/tuanhua paper of radius 1)
  const r = Math.hypot(nx, ny);
  if (r > 1) return null;

  const sectorAngle = preset.sectorAngle;
  // Angle in [0, 2*PI)
  let angle = Math.atan2(-ny, nx);
  if (angle < 0) angle += Math.PI * 2;

  const sectorIdx = Math.floor(angle / sectorAngle);
  let localAngle = angle - sectorIdx * sectorAngle;
  if (sectorIdx % 2 === 1) {
    localAngle = sectorAngle - localAngle;
  }

  const rDomain = r * WEDGE_RADIUS;
  return {
    u: WEDGE_ORIGIN.u + rDomain * Math.cos(localAngle),
    v: WEDGE_ORIGIN.v - rDomain * Math.sin(localAngle),
  };
}

/**
 * Returns SVG/Canvas guide paths (fold lines, open edges, apex) in normalized [0, 1]^2
 * for drawing overlays on camera, perspective crop, or virtual canvas.
 */
export function getDomainGuideGeometry(foldId) {
  const preset = FOLD_PRESETS[foldId];
  if (!preset) return null;

  if (preset.type === 'rect') {
    return {
      polygon: [
        { u: 0, v: 0 },
        { u: 1, v: 0 },
        { u: 1, v: 1 },
        { u: 0, v: 1 },
      ],
      foldLines: [
        { x1: 0, y1: 0, x2: 0, y2: 1 },
      ],
      openSegments: [
        { x1: 0, y1: 0, x2: 1, y2: 0 },
        { x1: 1, y1: 0, x2: 1, y2: 1 },
        { x1: 1, y1: 1, x2: 0, y2: 1 },
      ],
      apex: null,
    };
  }

  if (preset.type === 'quad') {
    return {
      polygon: [
        { u: 0, v: 0 },
        { u: 1, v: 0 },
        { u: 1, v: 1 },
        { u: 0, v: 1 },
      ],
      foldLines: [
        { x1: 0, y1: 0, x2: 0, y2: 1 },
        { x1: 0, y1: 0, x2: 1, y2: 0 },
      ],
      openSegments: [
        { x1: 1, y1: 0, x2: 1, y2: 1 },
        { x1: 0, y1: 1, x2: 1, y2: 1 },
      ],
      apex: { u: 0, v: 0 },
    };
  }

  const p0 = { u: WEDGE_ORIGIN.u, v: WEDGE_ORIGIN.v };
  const p1 = { u: WEDGE_ORIGIN.u + WEDGE_RADIUS, v: WEDGE_ORIGIN.v };
  const p2 = {
    u: WEDGE_ORIGIN.u + WEDGE_RADIUS * Math.cos(preset.sectorAngle),
    v: WEDGE_ORIGIN.v - WEDGE_RADIUS * Math.sin(preset.sectorAngle),
  };

  return {
    apex: p0,
    radius: WEDGE_RADIUS,
    sectorAngle: preset.sectorAngle,
    foldLines: [
      { x1: p0.u, y1: p0.v, x2: p1.u, y2: p1.v },
      { x1: p0.u, y1: p0.v, x2: p2.u, y2: p2.v },
    ],
    arcEnd1: p1,
    arcEnd2: p2,
  };
}
