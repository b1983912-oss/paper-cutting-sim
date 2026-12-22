import test from 'node:test';
import assert from 'node:assert/strict';

import { FOLD_PRESETS, isInsideDomain, mapUnfoldedToDomain } from '../src/core/folds.js';
import { createCleanDomainMask, unfoldAndDetectFractures } from '../src/core/unfold.js';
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
