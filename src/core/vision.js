import { isInsideDomain, isNearFoldSpine, isNearOpenEdge } from './folds.js';

/**
 * Solves an 8x8 linear system A * x = b using Gaussian elimination with partial pivoting.
 */
function solveLinear8(A, b) {
  const n = 8;
  const M = A.map((row, i) => [...row, b[i]]);

  for (let col = 0; col < n; col++) {
    let pivotRow = col;
    let maxVal = Math.abs(M[col][col]);
    for (let r = col + 1; r < n; r++) {
      const val = Math.abs(M[r][col]);
      if (val > maxVal) {
        maxVal = val;
        pivotRow = r;
      }
    }
    if (maxVal < 1e-10) {
      return null;
    }
    if (pivotRow !== col) {
      const tmp = M[col];
      M[col] = M[pivotRow];
      M[pivotRow] = tmp;
    }

    const pivot = M[col][col];
    for (let j = col; j <= n; j++) {
      M[col][j] /= pivot;
    }

    for (let r = 0; r < n; r++) {
      if (r === col) continue;
      const factor = M[r][col];
      if (factor === 0) continue;
      for (let j = col; j <= n; j++) {
        M[r][j] -= factor * M[col][j];
      }
    }
  }

  return M.map((row) => row[n]);
}

/**
 * Computes a 3x3 projective homography matrix mapping normalized destination
 * coordinates (u, v) in [0, 1]^2 to source image pixel coordinates (sx, sy).
 *
 * @param {Array<{x: number, y: number}>} srcQuad - 4 corners [TL, TR, BR, BL] in source pixel space
 */
export function computeInverseHomography(srcQuad) {
  const dst = [
    { u: 0, v: 0 },
    { u: 1, v: 0 },
    { u: 1, v: 1 },
    { u: 0, v: 1 },
  ];

  const A = [];
  const b = [];

  for (let i = 0; i < 4; i++) {
    const { u, v } = dst[i];
    const { x, y } = srcQuad[i];
    A.push([u, v, 1, 0, 0, 0, -u * x, -v * x]);
    b.push(x);
    A.push([0, 0, 0, u, v, 1, -u * y, -v * y]);
    b.push(y);
  }

  const h = solveLinear8(A, b);
  if (!h) {
    return [1, 0, 0, 0, 1, 0, 0, 0, 1];
  }
  return [h[0], h[1], h[2], h[3], h[4], h[5], h[6], h[7], 1];
}

/**
 * Warps a source RGBA image buffer via 4-point perspective homography into a
 * square canonical buffer of size `dstSize x dstSize`.
 *
 * @param {Uint8ClampedArray} srcRgba
 * @param {number} srcW
 * @param {number} srcH
 * @param {Array<{x: number, y: number}>} srcQuadNorm - 4 corners in [0, 1] normalized src coords
 * @param {number} dstSize
 * @returns {Uint8ClampedArray}
 */
export function warpPerspectiveRgba(srcRgba, srcW, srcH, srcQuadNorm, dstSize = 240) {
  const srcQuadPx = srcQuadNorm.map((p) => ({
    x: p.x * (srcW - 1),
    y: p.y * (srcH - 1),
  }));
  const H = computeInverseHomography(srcQuadPx);
  const out = new Uint8ClampedArray(dstSize * dstSize * 4);
  const denom = Math.max(1, dstSize - 1);

  for (let dy = 0; dy < dstSize; dy++) {
    const v = dy / denom;
    for (let dx = 0; dx < dstSize; dx++) {
      const u = dx / denom;
      const w = H[6] * u + H[7] * v + H[8];
      const sx = (H[0] * u + H[1] * v + H[2]) / w;
      const sy = (H[3] * u + H[4] * v + H[5]) / w;

      const outIdx = (dy * dstSize + dx) * 4;
      if (sx < 0 || sx >= srcW - 1 || sy < 0 || sy >= srcH - 1) {
        out[outIdx] = 245;
        out[outIdx + 1] = 245;
        out[outIdx + 2] = 245;
        out[outIdx + 3] = 255;
        continue;
      }

      const x0 = Math.floor(sx);
      const y0 = Math.floor(sy);
      const fx = sx - x0;
      const fy = sy - y0;
      const w00 = (1 - fx) * (1 - fy);
      const w10 = fx * (1 - fy);
      const w01 = (1 - fx) * fy;
      const w11 = fx * fy;

      const i00 = (y0 * srcW + x0) * 4;
      const i10 = i00 + 4;
      const i01 = i00 + srcW * 4;
      const i11 = i01 + 4;

      out[outIdx] = srcRgba[i00] * w00 + srcRgba[i10] * w10 + srcRgba[i01] * w01 + srcRgba[i11] * w11;
      out[outIdx + 1] = srcRgba[i00 + 1] * w00 + srcRgba[i10 + 1] * w10 + srcRgba[i01 + 1] * w01 + srcRgba[i11 + 1] * w11;
      out[outIdx + 2] = srcRgba[i00 + 2] * w00 + srcRgba[i10 + 2] * w10 + srcRgba[i01 + 2] * w01 + srcRgba[i11 + 2] * w11;
      out[outIdx + 3] = 255;
    }
  }

  return out;
}

/**
 * 3x3 morphological dilation followed by erosion (closing) on binary mask within domainMask.
 */
function closeBinaryMask(mask, validMask, size) {
  const dilated = new Uint8Array(size * size);
  for (let y = 0; y < size; y++) {
    const yStart = Math.max(0, y - 1);
    const yEnd = Math.min(size - 1, y + 1);
    for (let x = 0; x < size; x++) {
      const idx = y * size + x;
      if (!validMask[idx]) continue;
      if (mask[idx]) {
        dilated[idx] = 1;
        continue;
      }
      let hit = 0;
      const xStart = Math.max(0, x - 1);
      const xEnd = Math.min(size - 1, x + 1);
      for (let ny = yStart; ny <= yEnd && !hit; ny++) {
        for (let nx = xStart; nx <= xEnd; nx++) {
          if (mask[ny * size + nx]) {
            hit = 1;
            break;
          }
        }
      }
      dilated[idx] = hit;
    }
  }

  const closed = new Uint8Array(size * size);
  for (let y = 0; y < size; y++) {
    const yStart = Math.max(0, y - 1);
    const yEnd = Math.min(size - 1, y + 1);
    for (let x = 0; x < size; x++) {
      const idx = y * size + x;
      if (!validMask[idx] || !dilated[idx]) continue;
      let allSet = 1;
      const xStart = Math.max(0, x - 1);
      const xEnd = Math.min(size - 1, x + 1);
      for (let ny = yStart; ny <= yEnd && allSet; ny++) {
        for (let nx = xStart; nx <= xEnd; nx++) {
          if (validMask[ny * size + nx] && !dilated[ny * size + nx]) {
            allSet = 0;
            break;
          }
        }
      }
      closed[idx] = allSet;
    }
  }
  return closed;
}

/**
 * Pure-frontend sketch segmentation & automatic cut-region inference.
 *
 * Detects pencil strokes and shaded areas using brightness/contrast adjustment plus
 * fast integral-image adaptive local thresholding, then infers cut-out regions:
 * - 'auto': Keeps the main unshaded spine-anchored paper body; cuts out pencil
 *   strokes/shaded areas, enclosed interior loops, outer-edge cut notches, and
 *   small fold-tip cutouts.
 * - 'shaded': Treats all detected dark/pencil pixels directly as cut-out areas.
 *
 * @param {Uint8ClampedArray} rgba - warped canonical image (size x size x 4)
 * @param {number} size
 * @param {string} foldId
 * @param {object} options
 * @returns {{ domainMask: Uint8Array, strokeMask: Uint8Array, enhancedRgba: Uint8ClampedArray }}
 */
export function inferCutMaskFromWarpedImage(rgba, size, foldId, options = {}) {
  const {
    brightness = 0,       // [-60, 60]
    contrast = 1.25,      // [0.6, 2.4]
    sensitivity = 14,     // adaptive local threshold offset [4, 35]
    inferMode = 'auto',   // 'auto' | 'shaded'
  } = options;

  const total = size * size;
  const lum = new Float32Array(total);
  const validMask = new Uint8Array(total);
  const enhancedRgba = new Uint8ClampedArray(total * 4);
  const denom = Math.max(1, size - 1);

  for (let y = 0; y < size; y++) {
    const v = y / denom;
    for (let x = 0; x < size; x++) {
      const u = x / denom;
      const idx = y * size + x;
      const p4 = idx * 4;

      if (isInsideDomain(foldId, u, v)) {
        validMask[idx] = 1;
      }

      const rawLum = 0.299 * rgba[p4] + 0.587 * rgba[p4 + 1] + 0.114 * rgba[p4 + 2];
      const adj = Math.min(255, Math.max(0, (rawLum + brightness - 128) * contrast + 128));
      lum[idx] = adj;

      enhancedRgba[p4] = adj;
      enhancedRgba[p4 + 1] = adj;
      enhancedRgba[p4 + 2] = adj;
      enhancedRgba[p4 + 3] = validMask[idx] ? 255 : 40;
    }
  }

  // Build summed-area table (integral image) for fast local mean
  const stride = size + 1;
  const integral = new Float64Array(stride * stride);
  for (let y = 0; y < size; y++) {
    let rowSum = 0;
    for (let x = 0; x < size; x++) {
      rowSum += lum[y * size + x];
      integral[(y + 1) * stride + (x + 1)] = integral[y * stride + (x + 1)] + rowSum;
    }
  }

  const radius = Math.max(8, Math.round(size * 0.08));
  const rawStroke = new Uint8Array(total);

  // Estimate global median/mean inside domain for global dark cutoff
  let sumDomain = 0;
  let countDomain = 0;
  for (let i = 0; i < total; i++) {
    if (validMask[i]) {
      sumDomain += lum[i];
      countDomain++;
    }
  }
  const domainMean = countDomain > 0 ? sumDomain / countDomain : 180;
  const globalDarkCutoff = Math.min(130, domainMean * 0.55);

  for (let y = 0; y < size; y++) {
    const y0 = Math.max(0, y - radius);
    const y1 = Math.min(size - 1, y + radius);
    for (let x = 0; x < size; x++) {
      const idx = y * size + x;
      if (!validMask[idx]) continue;

      const x0 = Math.max(0, x - radius);
      const x1 = Math.min(size - 1, x + radius);
      const area = (x1 - x0 + 1) * (y1 - y0 + 1);
      const localSum =
        integral[(y1 + 1) * stride + (x1 + 1)] -
        integral[y0 * stride + (x1 + 1)] -
        integral[(y1 + 1) * stride + x0] +
        integral[y0 * stride + x0];
      const localMean = localSum / area;

      if (lum[idx] < localMean - sensitivity || lum[idx] < globalDarkCutoff) {
        rawStroke[idx] = 1;
      }
    }
  }

  // Seal 1px pencil gaps
  const strokeMask = closeBinaryMask(rawStroke, validMask, size);
  const domainMask = new Uint8Array(total);

  if (inferMode === 'shaded') {
    for (let i = 0; i < total; i++) {
      if (validMask[i] && !strokeMask[i]) {
        domainMask[i] = 1;
      }
    }
    return { domainMask, strokeMask, enhancedRgba };
  }

  // 'auto' mode: label all bright (non-stroke) connected components inside validMask
  const brightLabels = new Int32Array(total);
  const queue = new Int32Array(total);
  const components = [];
  let compId = 0;

  for (let i = 0; i < total; i++) {
    if (!validMask[i] || strokeMask[i] || brightLabels[i] !== 0) continue;

    compId++;
    let head = 0;
    let tail = 0;
    queue[tail++] = i;
    brightLabels[i] = compId;

    let area = 0;
    let spineTouches = 0;
    let openEdgeTouches = 0;

    while (head < tail) {
      const cur = queue[head++];
      const cx = cur % size;
      const cy = (cur - cx) / size;
      const u = cx / denom;
      const v = cy / denom;

      area++;
      if (isNearFoldSpine(foldId, u, v, 0.04)) spineTouches++;
      if (isNearOpenEdge(foldId, u, v, 0.04)) openEdgeTouches++;

      if (cy > 0) {
        const n = cur - size;
        if (validMask[n] && !strokeMask[n] && brightLabels[n] === 0) {
          brightLabels[n] = compId;
          queue[tail++] = n;
        }
      }
      if (cy + 1 < size) {
        const n = cur + size;
        if (validMask[n] && !strokeMask[n] && brightLabels[n] === 0) {
          brightLabels[n] = compId;
          queue[tail++] = n;
        }
      }
      if (cx > 0) {
        const n = cur - 1;
        if (validMask[n] && !strokeMask[n] && brightLabels[n] === 0) {
          brightLabels[n] = compId;
          queue[tail++] = n;
        }
      }
      if (cx + 1 < size) {
        const n = cur + 1;
        if (validMask[n] && !strokeMask[n] && brightLabels[n] === 0) {
          brightLabels[n] = compId;
          queue[tail++] = n;
        }
      }
    }

    components.push({ id: compId, area, spineTouches, openEdgeTouches });
  }

  if (components.length === 0) {
    return { domainMask, strokeMask, enhancedRgba };
  }

  // Primary kept body: largest bright component touching the fold spine
  // (fallback: largest bright component overall)
  const spineComponents = components.filter((c) => c.spineTouches > 0);
  const candidates = spineComponents.length > 0 ? spineComponents : components;
  candidates.sort((a, b) => b.area - a.area);
  const mainBody = candidates[0];

  const keptIds = new Set([mainBody.id]);
  for (const c of components) {
    if (c.id === mainBody.id) continue;
    // If another spine-touching bright body is substantial (>= 22% of main body)
    // and NOT touching the open edge alone, keep it as a potential fractured ring/piece
    // so fracture detection can alert the student if a cut splits the design into two big halves!
    if (c.spineTouches > 0 && c.area >= mainBody.area * 0.22) {
      keptIds.add(c.id);
    }
  }

  for (let i = 0; i < total; i++) {
    if (validMask[i] && !strokeMask[i] && keptIds.has(brightLabels[i])) {
      domainMask[i] = 1;
    }
  }

  return { domainMask, strokeMask, enhancedRgba };
}
