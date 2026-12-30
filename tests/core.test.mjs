import test from 'node:test';
import assert from 'node:assert/strict';

import { FOLD_PRESETS, isInsideDomain, mapUnfoldedToDomain } from '../src/core/folds.js';
import {
  createCleanDomainMask,
  createEmptyDomainMask,
  unfoldAndDetectFractures,
  unfoldWarpedPhotoRgba,
} from '../src/core/unfold.js';
import { computeBrushRadius, stampBrushDab, paintBrushStrokeSegment } from '../src/core/brush.js';
import { warpPerspectiveRgba, inferCutMaskFromWarpedImage } from '../src/core/vision.js';
import { traceBinaryContours, buildUnfoldedSvg } from '../src/core/export.js';

const DOMAIN_SIZE = 120;
const UNFOLD_SIZE = 180;

test('All 5 fold presets unfold clean paper into 1 intact piece', () => {
  for (const foldId of Object.keys(FOLD_PRESETS)) {
    const mask = createCleanDomainMask(foldId, DOMAIN_SIZE);
    const res = unfoldAndDetectFractures(foldId, mask, DOMAIN_SIZE, UNFOLD_SIZE);
    assert.equal(res.status, 'intact', `${foldId} clean paper should be intact`);
    assert.equal(res.pieceCount, 1, `${foldId} should have exactly 1 piece`);
    assert.equal(res.detachedPieces.length, 0);
  }
});

test('Radial symmetry maps opposite and reflected sectors consistently', () => {
  const p0 = mapUnfoldedToDomain('fold8', 0.5, 0);
  const p1 = mapUnfoldedToDomain('fold8', 0, -0.5);
  assert.ok(p0 && p1);
  // 90 deg is 2 sectors of 45 deg, so even sector maps to exact same domain coords
  assert.ok(Math.abs(p0.u - p1.u) < 1e-6);
  assert.ok(Math.abs(p0.v - p1.v) < 1e-6);
});

test('Interior hole stays intact, while slicing across radial ring triggers fracture detection', () => {
  const foldId = 'fold8';
  const denom = DOMAIN_SIZE - 1;

  // 1. Safe interior hole
  const intactMask = createCleanDomainMask(foldId, DOMAIN_SIZE);
  const aMid = FOLD_PRESETS[foldId].sectorAngle * 0.5;
  const hx = 0.06 + 0.48 * Math.cos(aMid);
  const hy = 0.94 - 0.48 * Math.sin(aMid);
  for (let y = 0; y < DOMAIN_SIZE; y++) {
    for (let x = 0; x < DOMAIN_SIZE; x++) {
      if (Math.hypot(x / denom - hx, y / denom - hy) < 0.06) {
        intactMask[y * DOMAIN_SIZE + x] = 0;
      }
    }
  }
  const intactRes = unfoldAndDetectFractures(foldId, intactMask, DOMAIN_SIZE, UNFOLD_SIZE);
  assert.equal(intactRes.status, 'intact');
  assert.equal(intactRes.pieceCount, 1);

  // 2. Full radial ring cut -> center star + detached outer ring (2 pieces)
  const brokenMask = createCleanDomainMask(foldId, DOMAIN_SIZE);
  for (let y = 0; y < DOMAIN_SIZE; y++) {
    for (let x = 0; x < DOMAIN_SIZE; x++) {
      const dx = x / denom - 0.06;
      const dy = 0.94 - y / denom;
      const r = Math.hypot(dx, dy);
      if (r >= 0.36 && r <= 0.46) {
        brokenMask[y * DOMAIN_SIZE + x] = 0;
      }
    }
  }
  const brokenRes = unfoldAndDetectFractures(foldId, brokenMask, DOMAIN_SIZE, UNFOLD_SIZE);
  assert.equal(brokenRes.status, 'fractured');
  assert.ok(brokenRes.pieceCount >= 2, `Expected >= 2 pieces, got ${brokenRes.pieceCount}`);
  assert.ok(brokenRes.detachedPieces.length >= 1);
});

test('Perspective warp + auto pencil-loop inference detects enclosed cutout automatically', () => {
  const srcW = 200;
  const srcH = 200;
  const srcRgba = new Uint8ClampedArray(srcW * srcH * 4);
  // Fill bright paper background (242, 240, 235)
  for (let i = 0; i < srcW * srcH; i++) {
    srcRgba[i * 4] = 242;
    srcRgba[i * 4 + 1] = 240;
    srcRgba[i * 4 + 2] = 235;
    srcRgba[i * 4 + 3] = 255;
  }

  // Draw a dark pencil outline ring at center of fold4 quadrant (u=0.55, v=0.55)
  // Using identity quad [0,0]->[1,1]
  for (let y = 0; y < srcH; y++) {
    for (let x = 0; x < srcW; x++) {
      const u = x / (srcW - 1);
      const v = y / (srcH - 1);
      const d = Math.hypot(u - 0.55, v - 0.55);
      if (d >= 0.12 && d <= 0.15) {
        const p4 = (y * srcW + x) * 4;
        srcRgba[p4] = 35;
        srcRgba[p4 + 1] = 35;
        srcRgba[p4 + 2] = 35;
      }
    }
  }

  const quad = [
    { x: 0, y: 0 },
    { x: 1, y: 0 },
    { x: 1, y: 1 },
    { x: 0, y: 1 },
  ];
  const warped = warpPerspectiveRgba(srcRgba, srcW, srcH, quad, DOMAIN_SIZE);
  const { domainMask } = inferCutMaskFromWarpedImage(warped, DOMAIN_SIZE, 'fold4', {
    inferMode: 'auto',
    sensitivity: 12,
  });

  // Inside the enclosed pencil loop (0.55, 0.55) should automatically be inferred as cut (0)!
  const cx = Math.round(0.55 * (DOMAIN_SIZE - 1));
  const cy = Math.round(0.55 * (DOMAIN_SIZE - 1));
  assert.equal(domainMask[cy * DOMAIN_SIZE + cx], 0, 'Interior of closed pencil loop must be inferred as cut');

  // Spine corner (0.05, 0.05) should be kept (1)!
  const sx = Math.round(0.05 * (DOMAIN_SIZE - 1));
  const sy = Math.round(0.05 * (DOMAIN_SIZE - 1));
  assert.equal(domainMask[sy * DOMAIN_SIZE + sx], 1, 'Main paper spine should remain kept');

  const unfolded = unfoldAndDetectFractures('fold4', domainMask, DOMAIN_SIZE, UNFOLD_SIZE);
  assert.equal(unfolded.status, 'intact');
});

test('SVG exporter traces valid closed contours and fold axes', () => {
  const mask = createCleanDomainMask('fold4', 80);
  const analysis = unfoldAndDetectFractures('fold4', mask, 80, 100);
  const contours = traceBinaryContours(analysis.unfoldedMask, 100);
  assert.ok(contours.length >= 1, 'Should trace outer sheet contour');

  const svg = buildUnfoldedSvg(analysis, { showFoldAxes: true });
  assert.ok(svg.includes('<svg'));
  assert.ok(svg.includes('fill-rule="evenodd"'));
  assert.ok(svg.includes('<line'));
});

function createShadedPaperBuffer(width, height, drawFn) {
  const rgba = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const u = x / (width - 1);
      const v = y / (height - 1);
      // Realistic uneven paper lighting (brighter top-left, slightly shadowed bottom-right)
      const paperBase = Math.round(240 - 38 * u - 20 * v);
      const strokeDark = drawFn(u, v, x, y);
      const lum = Math.max(20, paperBase - strokeDark);
      const p4 = (y * width + x) * 4;
      rgba[p4] = lum;
      rgba[p4 + 1] = lum;
      rgba[p4 + 2] = lum;
      rgba[p4 + 3] = 255;
    }
  }
  return rgba;
}

test('Smart & hatch-keep modes consolidate loose diagonal hatching as kept paper despite uneven lighting', () => {
  const W = 200;
  const H = 200;
  // Draw an E-like motif along left spine (fold2) with outlines and loose diagonal hatching (8px spacing)
  const srcRgba = createShadedPaperBuffer(W, H, (u, v, x, y) => {
    const inSpineBar = u >= 0 && u <= 0.16 && v >= 0.15 && v <= 0.85;
    const inTopArm = u >= 0 && u <= 0.50 && v >= 0.15 && v <= 0.30;
    const inMidArm = u >= 0 && u <= 0.45 && v >= 0.43 && v <= 0.57;
    const inBotArm = u >= 0 && u <= 0.50 && v >= 0.70 && v <= 0.85;
    const inShape = inSpineBar || inTopArm || inMidArm || inBotArm;
    if (!inShape) return 0;

    // Outline border (~2px)
    const onBorder =
      (inTopArm && (v <= 0.165 || v >= 0.285 || u >= 0.485)) ||
      (inMidArm && (v <= 0.445 || v >= 0.555 || u >= 0.435)) ||
      (inBotArm && (v <= 0.715 || v >= 0.835 || u >= 0.485)) ||
      (inSpineBar && u <= 0.025);
    if (onBorder) return 110;

    // Loose diagonal hatching every 8px inside the E shape
    if ((x + y) % 8 <= 1) return 85;
    return 0;
  });

  const quad = [
    { x: 0, y: 0 },
    { x: 1, y: 0 },
    { x: 1, y: 1 },
    { x: 0, y: 1 },
  ];
  const warped = warpPerspectiveRgba(srcRgba, W, H, quad, DOMAIN_SIZE);
  const res = inferCutMaskFromWarpedImage(warped, DOMAIN_SIZE, 'fold2', {
    inferMode: 'smart',
    sensitivity: 18,
  });

  assert.equal(res.resolvedMode, 'hatch-keep', 'Should auto-detect loose spine-anchored hatching as hatch-keep');

  // Inside top arm between hatch strokes (u=0.30, v=0.22) must be consolidated as KEPT (1)
  const tx = Math.round(0.30 * (DOMAIN_SIZE - 1));
  const ty = Math.round(0.22 * (DOMAIN_SIZE - 1));
  assert.equal(res.domainMask[ty * DOMAIN_SIZE + tx], 1, 'Hatched arm interior should be kept');

  // Unhatched bay between top and mid arm (u=0.32, v=0.36) must be CUT (0)
  const bx = Math.round(0.32 * (DOMAIN_SIZE - 1));
  const by = Math.round(0.36 * (DOMAIN_SIZE - 1));
  assert.equal(res.domainMask[by * DOMAIN_SIZE + bx], 0, 'Unhatched bay should be cut away');

  // Unhatched outer background (u=0.80, v=0.50) must be CUT (0)
  const ox = Math.round(0.80 * (DOMAIN_SIZE - 1));
  const oy = Math.round(0.50 * (DOMAIN_SIZE - 1));
  assert.equal(res.domainMask[oy * DOMAIN_SIZE + ox], 0, 'Blank outer area should be cut away');

  const unfolded = unfoldAndDetectFractures('fold2', res.domainMask, DOMAIN_SIZE, UNFOLD_SIZE);
  assert.equal(unfolded.status, 'intact', 'Mirrored E motif across fold2 should remain 1 intact piece');
});

test('Smart & hatch-cut modes consolidate loose hatching used as cutout marks on open edge', () => {
  const W = 200;
  const H = 200;
  // Leave spine & main body clean, hatch a notch on the right open edge (u in [0.65, 0.96], v in [0.30, 0.70])
  const srcRgba = createShadedPaperBuffer(W, H, (u, v, x, y) => {
    const inNotch = u >= 0.65 && u <= 0.96 && v >= 0.30 && v <= 0.70;
    if (!inNotch) return 0;
    const onBorder = u <= 0.665 || v <= 0.315 || v >= 0.685;
    if (onBorder) return 110;
    if ((x + y) % 8 <= 1) return 85;
    return 0;
  });

  const quad = [
    { x: 0, y: 0 },
    { x: 1, y: 0 },
    { x: 1, y: 1 },
    { x: 0, y: 1 },
  ];
  const warped = warpPerspectiveRgba(srcRgba, W, H, quad, DOMAIN_SIZE);
  const res = inferCutMaskFromWarpedImage(warped, DOMAIN_SIZE, 'fold2', {
    inferMode: 'smart',
    sensitivity: 18,
  });

  assert.equal(res.resolvedMode, 'hatch-cut', 'Unhatched spine + hatched open-edge notch should resolve to hatch-cut');

  // Inside hatched notch (u=0.80, v=0.50) must be CUT (0), not zebra stripes
  const nx = Math.round(0.80 * (DOMAIN_SIZE - 1));
  const ny = Math.round(0.50 * (DOMAIN_SIZE - 1));
  assert.equal(res.domainMask[ny * DOMAIN_SIZE + nx], 0, 'Hatched cutout region should be cleanly removed');

  // Main unhatched spine body (u=0.20, v=0.50) must be KEPT (1)
  const kx = Math.round(0.20 * (DOMAIN_SIZE - 1));
  const ky = Math.round(0.50 * (DOMAIN_SIZE - 1));
  assert.equal(res.domainMask[ky * DOMAIN_SIZE + kx], 1, 'Main unhatched spine paper should be kept');
});

test('Empty domain mask starts blank and calligraphy brush varies thickness by speed/pressure', () => {
  const empty = createEmptyDomainMask(DOMAIN_SIZE);
  const emptyUnfold = unfoldAndDetectFractures('fold4', empty, DOMAIN_SIZE, UNFOLD_SIZE);
  assert.equal(emptyUnfold.status, 'empty');
  assert.equal(emptyUnfold.pieceCount, 0);

  const slowRad = computeBrushRadius(8, { shape: 'calligraphy', speedNorm: 0.1 });
  const fastRad = computeBrushRadius(8, { shape: 'calligraphy', speedNorm: 1.5 });
  assert.ok(slowRad > fastRad * 2, `Slow brush (${slowRad}) should be substantially thicker than fast brush (${fastRad})`);

  const highPress = computeBrushRadius(8, { shape: 'calligraphy', speedNorm: 0.5, pressure: 0.95, pointerType: 'pen' });
  const lowPress = computeBrushRadius(8, { shape: 'calligraphy', speedNorm: 0.5, pressure: 0.1, pointerType: 'pen' });
  assert.ok(highPress > lowPress * 1.6, 'Higher stylus pressure should produce thicker stroke');

  // Painting a connected stroke onto empty mask along fold4 spine yields 1 intact piece
  paintBrushStrokeSegment(
    empty,
    'fold4',
    DOMAIN_SIZE,
    { u: 0.02, v: 0.05 },
    { u: 0.35, v: 0.45 },
    slowRad,
    fastRad,
    1,
    'calligraphy'
  );
  const drawn = unfoldAndDetectFractures('fold4', empty, DOMAIN_SIZE, UNFOLD_SIZE);
  assert.equal(drawn.status, 'intact');
  assert.equal(drawn.pieceCount, 1);
});

test('Hatch-keep preserves enclosed unhatched interior cutouts (square window & narrow wedge)', () => {
  const W = 220;
  const H = 220;
  // Build a hatched sheet on fold2 containing:
  // 1) An enclosed square cutout window: u in [0.18, 0.36], v in [0.25, 0.43]
  // 2) A narrow tall enclosed cutout wedge: u in [0.60, 0.67], v in [0.48, 0.80]
  const srcRgba = createShadedPaperBuffer(W, H, (u, v, x, y) => {
    const inPaperFrame = u >= 0 && u <= 0.85 && v >= 0.10 && v <= 0.90;
    const inSquareHole = u >= 0.18 && u <= 0.36 && v >= 0.25 && v <= 0.43;
    const inNarrowHole = u >= 0.60 && u <= 0.67 && v >= 0.48 && v <= 0.80;
    if (!inPaperFrame || inSquareHole || inNarrowHole) return 0;

    // Outlines around paper frame & both interior holes
    const onHoleEdge =
      (u >= 0.165 && u <= 0.375 && v >= 0.235 && v <= 0.445 && (u <= 0.18 || u >= 0.36 || v <= 0.25 || v >= 0.43)) ||
      (u >= 0.585 && u <= 0.685 && v >= 0.465 && v <= 0.815 && (u <= 0.60 || u >= 0.67 || v <= 0.48 || v >= 0.80));
    if (onHoleEdge) return 110;

    // Loose diagonal hatching everywhere inside kept frame
    if ((x + y) % 9 <= 1) return 85;
    return 0;
  });

  const quad = [
    { x: 0, y: 0 },
    { x: 1, y: 0 },
    { x: 1, y: 1 },
    { x: 0, y: 1 },
  ];
  const warped = warpPerspectiveRgba(srcRgba, W, H, quad, DOMAIN_SIZE);
  const res = inferCutMaskFromWarpedImage(warped, DOMAIN_SIZE, 'fold2', {
    inferMode: 'hatch-keep',
    sensitivity: 18,
  });

  // Hatched area (u=0.48, v=0.35) must be KEPT (1)
  const hx = Math.round(0.48 * (DOMAIN_SIZE - 1));
  const hy = Math.round(0.35 * (DOMAIN_SIZE - 1));
  assert.equal(res.domainMask[hy * DOMAIN_SIZE + hx], 1, 'Hatched area around cutouts should stay kept');

  // Square hole center (u=0.27, v=0.34) must be CUT (0)
  const sx = Math.round(0.27 * (DOMAIN_SIZE - 1));
  const sy = Math.round(0.34 * (DOMAIN_SIZE - 1));
  assert.equal(res.domainMask[sy * DOMAIN_SIZE + sx], 0, 'Enclosed square cutout should remain cut');

  // Narrow tall wedge center (u=0.635, v=0.64) must be CUT (0)
  const wx = Math.round(0.635 * (DOMAIN_SIZE - 1));
  const wy = Math.round(0.64 * (DOMAIN_SIZE - 1));
  assert.equal(res.domainMask[wy * DOMAIN_SIZE + wx], 0, 'Enclosed narrow wedge cutout should remain cut');
});

test('Direct photo unfolding preserves fine line pixels symmetrically across fold8 sectors', () => {
  const D = 100;
  const OUT = 120;
  const warped = new Uint8ClampedArray(D * D * 4);
  for (let i = 0; i < D * D; i++) {
    warped[i * 4] = 245;
    warped[i * 4 + 1] = 242;
    warped[i * 4 + 2] = 236;
    warped[i * 4 + 3] = 255;
  }
  // Draw a fine dark 1-2px dot/stroke inside fold8 domain at r=0.5, mid-angle (22.5 deg)
  const aMid = FOLD_PRESETS.fold8.sectorAngle * 0.5;
  const uDot = 0.06 + 0.5 * 0.86 * Math.cos(aMid);
  const vDot = 0.94 - 0.5 * 0.86 * Math.sin(aMid);
  const gx = Math.round(uDot * (D - 1));
  const gy = Math.round(vDot * (D - 1));
  for (let dy = -1; dy <= 1; dy++) {
    for (let dx = -1; dx <= 1; dx++) {
      const idx = ((gy + dy) * D + (gx + dx)) * 4;
      warped[idx] = 30;
      warped[idx + 1] = 30;
      warped[idx + 2] = 30;
    }
  }

  const res = unfoldWarpedPhotoRgba('fold8', warped, D, OUT, { brightness: 0, contrast: 1.0 });
  assert.equal(res.outSize, OUT);
  // Check two mirrored/rotated symmetric positions in the unfolded canvas (22.5 deg and 112.5 deg)
  const checkAtAngle = (deg) => {
    const rad = (deg * Math.PI) / 180;
    const nx = 0.5 * Math.cos(rad);
    const ny = -0.5 * Math.sin(rad);
    const px = Math.round(((nx + 1) / 2) * (OUT - 1));
    const py = Math.round(((ny + 1) / 2) * (OUT - 1));
    return res.rgba[(py * OUT + px) * 4];
  };
  assert.ok(checkAtAngle(22.5) < 90, 'Fine stroke should appear dark in sector 0');
  assert.ok(checkAtAngle(112.5) < 90, 'Fine stroke should mirror cleanly into symmetric sector 2');
  assert.ok(checkAtAngle(0) > 200, 'Paper background between strokes should stay bright');
});
