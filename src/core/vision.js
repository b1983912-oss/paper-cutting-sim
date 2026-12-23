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
      const cx = Math.min(srcW - 1.0001, Math.max(0, sx));
      const cy = Math.min(srcH - 1.0001, Math.max(0, sy));

      const x0 = Math.floor(cx);
      const y0 = Math.floor(cy);
      const fx = cx - x0;
      const fy = cy - y0;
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
 * 3x3 morphological dilation followed by erosion (closing) on binary mask within validMask.
 */
function closeBinaryMask(mask, validMask, size, radius = 1) {
  const dilated = new Uint8Array(size * size);
  for (let y = 0; y < size; y++) {
    const yStart = Math.max(0, y - radius);
    const yEnd = Math.min(size - 1, y + radius);
    for (let x = 0; x < size; x++) {
      const idx = y * size + x;
      if (!validMask[idx]) continue;
      if (mask[idx]) {
        dilated[idx] = 1;
        continue;
      }
      let hit = 0;
      const xStart = Math.max(0, x - radius);
      const xEnd = Math.min(size - 1, x + radius);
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
    const yStart = Math.max(0, y - radius);
    const yEnd = Math.min(size - 1, y + radius);
    for (let x = 0; x < size; x++) {
      const idx = y * size + x;
      if (!validMask[idx] || !dilated[idx]) continue;
      let allSet = 1;
      const xStart = Math.max(0, x - radius);
      const xEnd = Math.min(size - 1, x + radius);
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
 * Estimates smooth local paper background luminance using a 12x12 overlapping grid
 * of 85th-percentile intensities so uneven lighting / hand shadows and dense hatching
 * do not distort pencil stroke extraction.
 */
function estimatePaperBackground(rawLum, validMask, size) {
  const gridN = 12;
  const cellW = size / gridN;
  const halfWin = Math.max(12, Math.round(size * 0.09));
  const grid = new Float32Array(gridN * gridN);

  const allVals = [];
  for (let i = 0; i < size * size; i++) {
    if (validMask[i]) allVals.push(rawLum[i]);
  }
  allVals.sort((a, b) => a - b);
  const globalPaperRef = allVals.length ? allVals[Math.floor(allVals.length * 0.80)] : 210;

  for (let gy = 0; gy < gridN; gy++) {
    const cy = Math.round((gy + 0.5) * cellW);
    const y0 = Math.max(0, cy - halfWin);
    const y1 = Math.min(size - 1, cy + halfWin);
    for (let gx = 0; gx < gridN; gx++) {
      const cx = Math.round((gx + 0.5) * cellW);
      const x0 = Math.max(0, cx - halfWin);
      const x1 = Math.min(size - 1, cx + halfWin);

      const vals = [];
      for (let y = y0; y <= y1; y += 2) {
        const row = y * size;
        for (let x = x0; x <= x1; x += 2) {
          const idx = row + x;
          if (validMask[idx]) vals.push(rawLum[idx]);
        }
      }
      if (vals.length === 0) {
        grid[gy * gridN + gx] = globalPaperRef;
      } else {
        vals.sort((a, b) => a - b);
        const p75 = vals[Math.min(vals.length - 1, Math.floor(vals.length * 0.78))];
        grid[gy * gridN + gx] = Math.max(p75, globalPaperRef * 0.72);
      }
    }
  }

  const bgLum = new Float32Array(size * size);
  for (let y = 0; y < size; y++) {
    const fy = (y + 0.5) / cellW - 0.5;
    const gy0 = Math.max(0, Math.min(gridN - 1, Math.floor(fy)));
    const gy1 = Math.max(0, Math.min(gridN - 1, gy0 + 1));
    const ty = Math.max(0, Math.min(1, fy - gy0));
    for (let x = 0; x < size; x++) {
      const fx = (x + 0.5) / cellW - 0.5;
      const gx0 = Math.max(0, Math.min(gridN - 1, Math.floor(fx)));
      const gx1 = Math.max(0, Math.min(gridN - 1, gx0 + 1));
      const tx = Math.max(0, Math.min(1, fx - gx0));

      const v00 = grid[gy0 * gridN + gx0];
      const v10 = grid[gy0 * gridN + gx1];
      const v01 = grid[gy1 * gridN + gx0];
      const v11 = grid[gy1 * gridN + gx1];
      const v0 = v00 * (1 - tx) + v10 * tx;
      const v1 = v01 * (1 - tx) + v11 * tx;
      bgLum[y * size + x] = v0 * (1 - ty) + v1 * ty;
    }
  }
  return { bgLum, globalPaperRef };
}

/**
 * Removes tiny 8-connected noise components up to `maxArea` pixels.
 */
function removeTinyComponents(mask, size, maxArea) {
  const total = size * size;
  const visited = new Uint8Array(total);
  const queue = new Int32Array(total);
  const out = new Uint8Array(mask);

  for (let i = 0; i < total; i++) {
    if (!out[i] || visited[i]) continue;
    let head = 0;
    let tail = 0;
    queue[tail++] = i;
    visited[i] = 1;

    while (head < tail) {
      const cur = queue[head++];
      const cx = cur % size;
      const cy = (cur - cx) / size;
      for (let dy = -1; dy <= 1; dy++) {
        const ny = cy + dy;
        if (ny < 0 || ny >= size) continue;
        for (let dx = -1; dx <= 1; dx++) {
          if (dx === 0 && dy === 0) continue;
          const nx = cx + dx;
          if (nx < 0 || nx >= size) continue;
          const n = ny * size + nx;
          if (out[n] && !visited[n]) {
            visited[n] = 1;
            queue[tail++] = n;
          }
        }
      }
    }

    if (tail <= maxArea) {
      for (let k = 0; k < tail; k++) out[queue[k]] = 0;
    }
  }
  return out;
}

/**
 * Multi-directional ray-bracketing pass: fills white gaps trapped inside hatching/scribble
 * strokes while avoiding 1D empty channels between adjacent separate shapes.
 */
function runBracketPass(srcMask, validMask, foldId, size, maxDist, maxSpan) {
  const out = new Uint8Array(srcMask);
  const denom = Math.max(1, size - 1);
  const dirs = [
    [1, 0, -1, 0, maxDist],
    [0, 1, 0, -1, maxDist],
    [1, 1, -1, -1, Math.round(maxDist * 0.72)],
    [1, -1, -1, 1, Math.round(maxDist * 0.72)],
  ];

  for (let y = 0; y < size; y++) {
    const v = y / denom;
    for (let x = 0; x < size; x++) {
      const idx = y * size + x;
      if (!validMask[idx] || srcMask[idx]) continue;

      const axisBracketed = [false, false, false, false];
      let bracketedCount = 0;
      let spineAssistHoriz = false;
      let spineAssistVert = false;

      for (let a = 0; a < 4; a++) {
        const [dx1, dy1, dx2, dy2, steps] = dirs[a];
        let d1 = -1;
        let hitSpine1 = false;
        for (let s = 1; s <= steps; s++) {
          const nx = x + dx1 * s;
          const ny = y + dy1 * s;
          if (nx < 0 || nx >= size || ny < 0 || ny >= size || !validMask[ny * size + nx]) {
            if (isNearFoldSpine(foldId, x / denom, v, 0.06)) hitSpine1 = true;
            break;
          }
          if (srcMask[ny * size + nx]) {
            d1 = s;
            break;
          }
        }

        let d2 = -1;
        let hitSpine2 = false;
        for (let s = 1; s <= steps; s++) {
          const nx = x + dx2 * s;
          const ny = y + dy2 * s;
          if (nx < 0 || nx >= size || ny < 0 || ny >= size || !validMask[ny * size + nx]) {
            if (isNearFoldSpine(foldId, x / denom, v, 0.06)) hitSpine2 = true;
            break;
          }
          if (srcMask[ny * size + nx]) {
            d2 = s;
            break;
          }
        }

        if (d1 !== -1 && d2 !== -1 && d1 + d2 <= maxSpan) {
          axisBracketed[a] = true;
          bracketedCount++;
        } else if ((d1 !== -1 && hitSpine2) || (d2 !== -1 && hitSpine1)) {
          if (a === 0) spineAssistHoriz = true;
          if (a === 1) spineAssistVert = true;
        }
      }

      const horizOk = axisBracketed[0] || spineAssistHoriz;
      const vertOk = axisBracketed[1] || spineAssistVert;
      if ((horizOk && vertOk && bracketedCount >= 2) || bracketedCount === 4) {
        out[idx] = 1;
      }
    }
  }
  return out;
}

/**
 * Absorbs small enclosed white pockets left between hatch strokes (where a thin
 * 2-4px internal hatch line separates adjacent pockets or hatch-consolidated walls
 * surround most of the pocket), while preserving genuine unhatched cutout holes
 * surrounded by thick hatched/drawn walls (like letter counters or enclosed bays).
 */
function fillHatchResidualPockets(filledMask, strokeMask, validMask, size) {
  const total = size * size;
  const out = new Uint8Array(filledMask);
  const labels = new Int32Array(total);
  const queue = new Int32Array(total);
  const comps = [];
  let compId = 0;

  for (let i = 0; i < total; i++) {
    if (!validMask[i] || out[i] || labels[i] !== 0) continue;
    compId++;
    let head = 0;
    let tail = 0;
    queue[tail++] = i;
    labels[i] = compId;
    let touchesBorder = false;
    const pixels = [];
    const boundaryEdges = [];

    while (head < tail) {
      const cur = queue[head++];
      pixels.push(cur);
      const cx = cur % size;
      const cy = (cur - cx) / size;

      const nbrs = [
        cy > 0 ? cur - size : -1,
        cy + 1 < size ? cur + size : -1,
        cx > 0 ? cur - 1 : -1,
        cx + 1 < size ? cur + 1 : -1,
      ];
      for (const n of nbrs) {
        if (n === -1 || !validMask[n]) {
          touchesBorder = true;
          continue;
        }
        if (out[n]) {
          boundaryEdges.push([cx, cy, n % size, (n - (n % size)) / size, n]);
        } else if (labels[n] === 0) {
          labels[n] = compId;
          queue[tail++] = n;
        }
      }
    }

    comps.push({ id: compId, area: tail, touchesBorder, pixels, boundaryEdges });
  }

  const bgIds = new Set(
    comps.filter((c) => c.touchesBorder && c.area > total * 0.015).map((c) => c.id)
  );
  const maxPocketArea = Math.round(total * 0.008); // ~387px at 220x220

  for (const c of comps) {
    if (c.touchesBorder || bgIds.has(c.id) || c.area > maxPocketArea) continue;
    const bLen = Math.max(1, c.boundaryEdges.length);
    let thinNonBgHits = 0;
    let hatchWallHits = 0;

    for (const [bx, by, wx, wy, wallIdx] of c.boundaryEdges) {
      const dx = wx - bx;
      const dy = wy - by;
      if (!strokeMask[wallIdx]) hatchWallHits++;

      for (let step = 2; step <= 5; step++) {
        const nx = bx + dx * step;
        const ny = by + dy * step;
        if (nx < 0 || nx >= size || ny < 0 || ny >= size) break;
        const nIdx = ny * size + nx;
        if (!validMask[nIdx]) break;
        const nl = labels[nIdx];
        if (nl !== 0 && nl !== c.id) {
          if (!bgIds.has(nl)) thinNonBgHits++;
          break;
        }
      }
    }

    const thinNonBgRatio = thinNonBgHits / bLen;
    const hatchWallRatio = hatchWallHits / bLen;
    if (c.area <= 18 || thinNonBgRatio >= 0.12 || hatchWallRatio >= 0.45) {
      for (const px of c.pixels) out[px] = 1;
    }
  }

  return out;
}

/**
 * Consolidates loose diagonal hatching / zigzag shading into coherent solid regions
 * while preserving enclosed unhatched interior cutouts and narrow gaps between shapes.
 */
function consolidateHatchedRegions(strokeMask, validMask, foldId, size) {
  const maxDist1 = Math.max(8, Math.round(size * 0.06));
  const maxSpan1 = Math.max(12, Math.round(size * 0.082));
  const pass1 = runBracketPass(strokeMask, validMask, foldId, size, maxDist1, maxSpan1);

  const maxDist2 = Math.max(6, Math.round(size * 0.045));
  const maxSpan2 = Math.max(10, Math.round(size * 0.064));
  const pass2 = closeBinaryMask(
    runBracketPass(pass1, validMask, foldId, size, maxDist2, maxSpan2),
    validMask,
    size,
    1
  );

  return fillHatchResidualPockets(pass2, strokeMask, validMask, size);
}

/**
 * Counts pixels whose (2*radius+1)x(2*radius+1) neighborhood lies entirely within `mask`
 * (ignoring pixels outside `validMask` on the border). Distinguishes genuine 2D filled/hatched
 * regions from thin 1-4px pencil outlines.
 */
function countThickInteriorPixels(mask, validMask, size, radius = 2) {
  let count = 0;
  for (let y = radius; y < size - radius; y++) {
    for (let x = radius; x < size - radius; x++) {
      const idx = y * size + x;
      if (!validMask[idx] || !mask[idx]) continue;
      let allSet = true;
      for (let dy = -radius; dy <= radius && allSet; dy++) {
        const row = (y + dy) * size;
        for (let dx = -radius; dx <= radius; dx++) {
          const n = row + x + dx;
          if (validMask[n] && !mask[n]) {
            allSet = false;
            break;
          }
        }
      }
      if (allSet) count++;
    }
  }
  return count;
}

/**
 * Pure-frontend sketch segmentation & intelligent cut-region inference.
 *
 * Estimates uneven local paper lighting, extracts pencil strokes & shading, consolidates
 * loose diagonal hatching/scribbling into solid shapes, and infers kept vs cut-out regions:
 * - 'smart': Automatically chooses between 'auto' (pure outline cutouts),
 *   'hatch-keep' (loose hatching/shading marks kept paper), and 'hatch-cut'
 *   (loose hatching/shading marks cutouts).
 * - 'hatch-keep': Hatched/shaded/drawn regions = KEEP paper; blank regions = CUT.
 * - 'hatch-cut' (or legacy 'shaded'): Hatched/shaded regions = CUT; blank regions = KEEP.
 * - 'auto': Keeps the main unshaded spine-anchored paper body; cuts out pencil
 *   strokes, enclosed interior loops, and outer-edge cut notches.
 *
 * @param {Uint8ClampedArray} rgba - warped canonical image (size x size x 4)
 * @param {number} size
 * @param {string} foldId
 * @param {object} options
 * @returns {{ domainMask: Uint8Array, strokeMask: Uint8Array, enhancedRgba: Uint8ClampedArray, resolvedMode: string, hatchGrowth: number }}
 */
export function inferCutMaskFromWarpedImage(rgba, size, foldId, options = {}) {
  const {
    brightness = 0,       // [-60, 60]
    contrast = 1.25,      // [0.6, 2.4]
    sensitivity = 18,     // stroke sensitivity [4, 32] (higher = detects fainter strokes)
    inferMode = 'smart',  // 'smart' | 'hatch-keep' | 'hatch-cut' | 'auto' | 'shaded'
  } = options;

  const total = size * size;
  const rawLum = new Float32Array(total);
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
      rawLum[idx] = 0.299 * rgba[p4] + 0.587 * rgba[p4 + 1] + 0.114 * rgba[p4 + 2];
    }
  }

  const { bgLum, globalPaperRef } = estimatePaperBackground(rawLum, validMask, size);
  const rawStroke = new Uint8Array(total);
  const threshold = Math.max(5, 34 - sensitivity);
  const contrastGain = contrast / 1.25;

  for (let i = 0; i < total; i++) {
    const p4 = i * 4;
    const normLum = Math.min(255, Math.max(0, 245 - (bgLum[i] - rawLum[i]) * contrastGain + brightness));
    enhancedRgba[p4] = normLum;
    enhancedRgba[p4 + 1] = normLum;
    enhancedRgba[p4 + 2] = normLum;
    enhancedRgba[p4 + 3] = validMask[i] ? 255 : 40;

    if (!validMask[i]) continue;
    const diff = (bgLum[i] - rawLum[i]) * contrastGain - brightness * 0.45;
    if (diff > Math.max(threshold, bgLum[i] * 0.048) || rawLum[i] < globalPaperRef * 0.42) {
      rawStroke[i] = 1;
    }
  }

  const cleanStroke = removeTinyComponents(rawStroke, size, 3);
  const strokeMask = closeBinaryMask(cleanStroke, validMask, size, 1);

  let validArea = 0;
  let strokeArea = 0;
  for (let i = 0; i < total; i++) {
    if (validMask[i]) {
      validArea++;
      if (strokeMask[i]) strokeArea++;
    }
  }

  const normalizedMode = inferMode === 'shaded' ? 'hatch-cut' : inferMode;
  let consolidated = null;
  let hatchGrowth = 0;
  let resolvedMode = normalizedMode;

  if (normalizedMode !== 'auto') {
    consolidated = consolidateHatchedRegions(strokeMask, validMask, foldId, size);
    let consArea = 0;
    let spineValid = 0;
    let spineMarked = 0;

    for (let y = 0; y < size; y++) {
      const v = y / denom;
      for (let x = 0; x < size; x++) {
        const idx = y * size + x;
        if (!validMask[idx]) continue;
        if (consolidated[idx]) consArea++;
        if (isNearFoldSpine(foldId, x / denom, v, 0.04)) {
          spineValid++;
          if (consolidated[idx]) spineMarked++;
        }
      }
    }

    hatchGrowth = validArea > 0 ? (consArea - strokeArea) / validArea : 0;

    if (normalizedMode === 'smart') {
      const thickMass = countThickInteriorPixels(consolidated, validMask, size, Math.max(2, Math.round(size * 0.014)));
      const thickMassRatio = validArea > 0 ? thickMass / validArea : 0;
      const markedSpineRatio = spineValid > 0 ? spineMarked / spineValid : 0;

      if (hatchGrowth < 0.035 && thickMassRatio < 0.035) {
        resolvedMode = 'auto';
      } else if (markedSpineRatio >= 0.40 || consArea >= validArea * 0.35) {
        resolvedMode = 'hatch-keep';
      } else {
        resolvedMode = 'hatch-cut';
      }
    }
  }

  const domainMask = new Uint8Array(total);
  const minKeepSpeck = Math.max(12, Math.round(total * 0.0005));

  if (resolvedMode === 'hatch-keep') {
    const cleaned = removeTinyComponents(consolidated, size, minKeepSpeck);
    for (let i = 0; i < total; i++) {
      if (validMask[i] && cleaned[i]) {
        domainMask[i] = 1;
      }
    }
    return { domainMask, strokeMask, enhancedRgba, resolvedMode, hatchGrowth };
  }

  if (resolvedMode === 'hatch-cut') {
    const cleanedCut = removeTinyComponents(consolidated, size, minKeepSpeck);
    for (let i = 0; i < total; i++) {
      if (validMask[i] && !cleanedCut[i]) {
        domainMask[i] = 1;
      }
    }
    return { domainMask, strokeMask, enhancedRgba, resolvedMode, hatchGrowth };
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
    return { domainMask, strokeMask, enhancedRgba, resolvedMode, hatchGrowth };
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
    // keep it as a potential fractured piece so fracture detection alerts the student.
    if (c.spineTouches > 0 && c.area >= mainBody.area * 0.22) {
      keptIds.add(c.id);
    }
  }

  for (let i = 0; i < total; i++) {
    if (validMask[i] && !strokeMask[i] && keptIds.has(brightLabels[i])) {
      domainMask[i] = 1;
    }
  }

  return { domainMask, strokeMask, enhancedRgba, resolvedMode, hatchGrowth };
}
