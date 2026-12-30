import { FOLD_PRESETS, mapUnfoldedToDomain, isInsideDomain } from './folds.js';

/**
 * Unfolds a fundamental-domain boolean paper mask (`true` = paper kept, `false` = cut)
 * into a full symmetric grid and analyzes connected components for structural fracture.
 *
 * @param {string} foldId
 * @param {Uint8Array} domainMask - length domainSize * domainSize (1 = kept, 0 = cut)
 * @param {number} domainSize
 * @param {number} outSize - unfolded square grid dimension (even number recommended)
 */
export function unfoldAndDetectFractures(foldId, domainMask, domainSize, outSize = 360) {
  const preset = FOLD_PRESETS[foldId];
  if (!preset) {
    throw new Error(`Unknown fold preset: ${foldId}`);
  }

  const totalOut = outSize * outSize;
  const unfoldedMask = new Uint8Array(totalOut); // 1 = kept paper, 0 = empty/cut
  const sheetMask = new Uint8Array(totalOut);    // 1 = inside paper sheet bounds

  const invHalf = 2 / (outSize - 1);
  let keptPixels = 0;
  let sheetPixels = 0;

  for (let y = 0; y < outSize; y++) {
    const ny = y * invHalf - 1;
    const rowOffset = y * outSize;
    for (let x = 0; x < outSize; x++) {
      const nx = x * invHalf - 1;
      const mapped = mapUnfoldedToDomain(foldId, nx, ny);
      if (!mapped) continue;

      sheetMask[rowOffset + x] = 1;
      sheetPixels++;

      const du = Math.min(domainSize - 1, Math.max(0, Math.round(mapped.u * (domainSize - 1))));
      const dv = Math.min(domainSize - 1, Math.max(0, Math.round(mapped.v * (domainSize - 1))));
      if (domainMask[dv * domainSize + du] === 1) {
        unfoldedMask[rowOffset + x] = 1;
        keptPixels++;
      }
    }
  }

  // 4-connectivity connected-components labeling (BFS with preallocated Int32Array queue)
  // Using 4-connectivity ensures diagonal single-pixel touches are treated as disconnected,
  // matching physical paper cutting where corners meeting at a point fall apart.
  const labels = new Int32Array(totalOut);
  const queue = new Int32Array(totalOut);
  const pieces = [];
  let currentLabel = 0;

  for (let idx = 0; idx < totalOut; idx++) {
    if (unfoldedMask[idx] !== 1 || labels[idx] !== 0) continue;

    currentLabel++;
    let head = 0;
    let tail = 0;
    queue[tail++] = idx;
    labels[idx] = currentLabel;

    let area = 0;
    let sumX = 0;
    let sumY = 0;
    let minX = outSize;
    let minY = outSize;
    let maxX = 0;
    let maxY = 0;

    while (head < tail) {
      const cur = queue[head++];
      const cx = cur % outSize;
      const cy = (cur - cx) / outSize;

      area++;
      sumX += cx;
      sumY += cy;
      if (cx < minX) minX = cx;
      if (cx > maxX) maxX = cx;
      if (cy < minY) minY = cy;
      if (cy > maxY) maxY = cy;

      // Up
      if (cy > 0) {
        const n = cur - outSize;
        if (unfoldedMask[n] === 1 && labels[n] === 0) {
          labels[n] = currentLabel;
          queue[tail++] = n;
        }
      }
      // Down
      if (cy + 1 < outSize) {
        const n = cur + outSize;
        if (unfoldedMask[n] === 1 && labels[n] === 0) {
          labels[n] = currentLabel;
          queue[tail++] = n;
        }
      }
      // Left
      if (cx > 0) {
        const n = cur - 1;
        if (unfoldedMask[n] === 1 && labels[n] === 0) {
          labels[n] = currentLabel;
          queue[tail++] = n;
        }
      }
      // Right
      if (cx + 1 < outSize) {
        const n = cur + 1;
        if (unfoldedMask[n] === 1 && labels[n] === 0) {
          labels[n] = currentLabel;
          queue[tail++] = n;
        }
      }
    }

    // Filter out 1-2px aliasing dust caused by discrete grid mapping on symmetry borders
    pieces.push({
      id: currentLabel,
      area,
      centroid: { x: sumX / area, y: sumY / area },
      bbox: { minX, minY, maxX, maxY },
    });
  }

  // Ignore tiny <= 4 pixel discretization artifacts when assessing real structural fracture,
  // unless all pieces are tiny.
  const significantPieces = pieces.filter((p) => p.area > 6);
  const effectivePieces = significantPieces.length > 0 ? significantPieces : pieces;
  effectivePieces.sort((a, b) => b.area - a.area);

  const mainPieceId = effectivePieces.length > 0 ? effectivePieces[0].id : 0;
  const detachedPieces = effectivePieces.slice(1);
  const detachedIdSet = new Set(detachedPieces.map((p) => p.id));

  let status = 'intact';
  if (effectivePieces.length === 0) {
    status = 'empty';
  } else if (effectivePieces.length > 1) {
    status = 'fractured';
  }

  return {
    outSize,
    foldId,
    status,
    isIntact: status === 'intact',
    pieceCount: effectivePieces.length,
    mainPieceId,
    pieces: effectivePieces,
    detachedPieces,
    detachedIdSet,
    labels,
    unfoldedMask,
    sheetMask,
    keptRatio: sheetPixels > 0 ? keptPixels / sheetPixels : 0,
  };
}

/**
 * Generates an initial full-paper domain mask (all 1s inside the fundamental fold domain, 0 outside).
 */
export function createCleanDomainMask(foldId, domainSize = 240) {
  const mask = new Uint8Array(domainSize * domainSize);
  const denom = domainSize - 1;
  for (let y = 0; y < domainSize; y++) {
    const v = y / denom;
    for (let x = 0; x < domainSize; x++) {
      const u = x / denom;
      if (isInsideDomain(foldId, u, v)) {
        mask[y * domainSize + x] = 1;
      }
    }
  }
  return mask;
}

/**
 * Generates a blank (empty) domain mask (all 0s) for drawing shapes from scratch via restore brush.
 */
export function createEmptyDomainMask(domainSize = 240) {
  return new Uint8Array(domainSize * domainSize);
}

/**
 * Unfolds a warped RGBA photo directly across all symmetry axes using bilinear
 * sampling, preserving fine pencil lines and intricate textures without binary
 * cut-region thresholding.
 *
 * @param {string} foldId
 * @param {Uint8ClampedArray} warpedRgba - length domainSize * domainSize * 4
 * @param {number} domainSize
 * @param {number} outSize
 * @param {object} options
 * @returns {{ outSize: number, foldId: string, rgba: Uint8ClampedArray }}
 */
export function unfoldWarpedPhotoRgba(foldId, warpedRgba, domainSize, outSize = 520, options = {}) {
  const preset = FOLD_PRESETS[foldId];
  if (!preset) {
    throw new Error(`Unknown fold preset: ${foldId}`);
  }

  const {
    brightness = 0,
    contrast = 1.15,
    bgRgb = [245, 240, 232],
  } = options;

  const rgba = new Uint8ClampedArray(outSize * outSize * 4);
  const invHalf = 2 / (outSize - 1);
  const domMax = domainSize - 1;
  const clamp255 = (v) => (v < 0 ? 0 : v > 255 ? 255 : v);

  for (let y = 0; y < outSize; y++) {
    const ny = y * invHalf - 1;
    const rowOff = y * outSize;
    for (let x = 0; x < outSize; x++) {
      const nx = x * invHalf - 1;
      const p4 = (rowOff + x) * 4;
      const mapped = mapUnfoldedToDomain(foldId, nx, ny);
      if (!mapped) {
        rgba[p4] = bgRgb[0];
        rgba[p4 + 1] = bgRgb[1];
        rgba[p4 + 2] = bgRgb[2];
        rgba[p4 + 3] = 255;
        continue;
      }

      const sx = Math.min(domMax - 0.0001, Math.max(0, mapped.u * domMax));
      const sy = Math.min(domMax - 0.0001, Math.max(0, mapped.v * domMax));
      const x0 = Math.floor(sx);
      const y0 = Math.floor(sy);
      const fx = sx - x0;
      const fy = sy - y0;
      const w00 = (1 - fx) * (1 - fy);
      const w10 = fx * (1 - fy);
      const w01 = (1 - fx) * fy;
      const w11 = fx * fy;

      const i00 = (y0 * domainSize + x0) * 4;
      const i10 = i00 + 4;
      const i01 = i00 + domainSize * 4;
      const i11 = i01 + 4;

      const r = warpedRgba[i00] * w00 + warpedRgba[i10] * w10 + warpedRgba[i01] * w01 + warpedRgba[i11] * w11;
      const g = warpedRgba[i00 + 1] * w00 + warpedRgba[i10 + 1] * w10 + warpedRgba[i01 + 1] * w01 + warpedRgba[i11 + 1] * w11;
      const b = warpedRgba[i00 + 2] * w00 + warpedRgba[i10 + 2] * w10 + warpedRgba[i01 + 2] * w01 + warpedRgba[i11 + 2] * w11;

      rgba[p4] = clamp255((r + brightness - 128) * contrast + 128);
      rgba[p4 + 1] = clamp255((g + brightness - 128) * contrast + 128);
      rgba[p4 + 2] = clamp255((b + brightness - 128) * contrast + 128);
      rgba[p4 + 3] = 255;
    }
  }

  return { outSize, foldId, rgba };
}
