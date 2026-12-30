import { FOLD_PRESETS, getDomainGuideGeometry, isInsideDomain } from './folds.js';

export const PAPER_THEMES = {
  red: { name: '傳統剪紙紅', fill: '#c8232c', detached: '#f59e0b', stroke: '#7f1d1d', bg: '#fffaf3' },
  indigo: { name: '藍染靛青', fill: '#1e3a5f', detached: '#ef4444', stroke: '#0f172a', bg: '#f8fafc' },
  gold: { name: '慶典金黃', fill: '#d97706', detached: '#dc2626', stroke: '#78350f', bg: '#fffdf5' },
  ink: { name: '水墨玄黑', fill: '#1f2937', detached: '#ef4444', stroke: '#030712', bg: '#f9fafb' },
};

/**
 * Draws fold axes and open outer edges onto any 2D canvas context representing
 * the fundamental domain [0, width] x [0, height].
 */
export function drawDomainGuides(ctx, foldId, width, height) {
  const geo = getDomainGuideGeometry(foldId);
  if (!geo) return;

  ctx.save();
  const lw = Math.max(2.5, width * 0.008);
  ctx.lineWidth = lw;
  const clampEdge = (val, max) => Math.min(max - lw, Math.max(lw, val));

  // Open outer edges (solid slate/blue)
  ctx.strokeStyle = 'rgba(37, 99, 235, 0.82)';
  ctx.setLineDash([]);
  if (geo.openSegments) {
    for (const seg of geo.openSegments) {
      ctx.beginPath();
      ctx.moveTo(clampEdge(seg.x1 * width, width), clampEdge(seg.y1 * height, height));
      ctx.lineTo(clampEdge(seg.x2 * width, width), clampEdge(seg.y2 * height, height));
      ctx.stroke();
    }
  } else if (geo.arcEnd1) {
    ctx.beginPath();
    ctx.arc(
      geo.apex.u * width,
      geo.apex.v * height,
      geo.radius * width,
      -geo.sectorAngle,
      0
    );
    ctx.stroke();
  }

  // Fold spine axes (dashed magenta)
  ctx.strokeStyle = 'rgba(217, 70, 239, 0.92)';
  ctx.setLineDash([8, 6]);
  for (const line of geo.foldLines) {
    ctx.beginPath();
    ctx.moveTo(clampEdge(line.x1 * width, width), clampEdge(line.y1 * height, height));
    ctx.lineTo(clampEdge(line.x2 * width, width), clampEdge(line.y2 * height, height));
    ctx.stroke();
  }

  // Center apex marker
  if (geo.apex) {
    const rDot = Math.max(6, width * 0.02);
    const ax = Math.min(width - rDot - 2, Math.max(rDot + 2, geo.apex.u * width));
    const ay = Math.min(height - rDot - 2, Math.max(rDot + 2, geo.apex.v * height));
    ctx.setLineDash([]);
    ctx.fillStyle = '#e11d48';
    ctx.beginPath();
    ctx.arc(ax, ay, rDot, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 2;
    ctx.stroke();
  }

  ctx.restore();
}

/**
 * Renders the fundamental-domain mask + optional background photo onto a canvas.
 */
export function renderDomainCanvas(canvas, foldId, domainMask, domainSize, options = {}) {
  const {
    enhancedRgba = null,
    showGuides = true,
    paperColor = '#c8232c',
  } = options;

  const ctx = canvas.getContext('2d');
  const w = canvas.width;
  const h = canvas.height;
  ctx.clearRect(0, 0, w, h);

  // Build offscreen ImageData at domainSize resolution for crisp fast scaling
  const imgData = new ImageData(domainSize, domainSize);
  const data = imgData.data;
  const denom = Math.max(1, domainSize - 1);

  // Parse paperColor hex
  const pr = parseInt(paperColor.slice(1, 3), 16) || 200;
  const pg = parseInt(paperColor.slice(3, 5), 16) || 35;
  const pb = parseInt(paperColor.slice(5, 7), 16) || 44;

  for (let y = 0; y < domainSize; y++) {
    const v = y / denom;
    for (let x = 0; x < domainSize; x++) {
      const u = x / denom;
      const idx = y * domainSize + x;
      const p4 = idx * 4;

      if (!isInsideDomain(foldId, u, v)) {
        data[p4] = 242;
        data[p4 + 1] = 238;
        data[p4 + 2] = 230;
        data[p4 + 3] = 255;
        continue;
      }

      const kept = domainMask[idx] === 1;
      if (enhancedRgba) {
        // Photo mode: blend kept paper cleanly, tint detected cut areas red while keeping pencil lines faintly visible
        const lum = enhancedRgba[p4];
        if (kept) {
          data[p4] = Math.round(lum * 0.40 + 255 * 0.60);
          data[p4 + 1] = Math.round(lum * 0.40 + 250 * 0.60);
          data[p4 + 2] = Math.round(lum * 0.40 + 242 * 0.60);
        } else {
          data[p4] = Math.round(lum * 0.28 + 239 * 0.72);
          data[p4 + 1] = Math.round(lum * 0.28 + 68 * 0.72);
          data[p4 + 2] = Math.round(lum * 0.28 + 68 * 0.72);
        }
        data[p4 + 3] = 255;
      } else {
        // Virtual draw mode: paper tint vs cut-out background
        if (kept) {
          data[p4] = pr;
          data[p4 + 1] = pg;
          data[p4 + 2] = pb;
          data[p4 + 3] = 235;
        } else {
          data[p4] = 250;
          data[p4 + 1] = 246;
          data[p4 + 2] = 240;
          data[p4 + 3] = 255;
        }
      }
    }
  }

  const off = document.createElement('canvas');
  off.width = domainSize;
  off.height = domainSize;
  off.getContext('2d').putImageData(imgData, 0, 0);

  ctx.imageSmoothingEnabled = true;
  ctx.drawImage(off, 0, 0, w, h);

  if (showGuides) {
    drawDomainGuides(ctx, foldId, w, h);
  }
}

/**
 * Renders a warped RGBA photo directly inside the fold domain (without binary cut overlay).
 */
export function renderDirectDomainCanvas(canvas, foldId, warpedRgba, domainSize, options = {}) {
  const { brightness = 0, contrast = 1.15, showGuides = true } = options;
  const ctx = canvas.getContext('2d');
  const w = canvas.width;
  const h = canvas.height;
  ctx.clearRect(0, 0, w, h);

  const imgData = new ImageData(domainSize, domainSize);
  const data = imgData.data;
  const denom = Math.max(1, domainSize - 1);
  const clamp255 = (v) => (v < 0 ? 0 : v > 255 ? 255 : v);

  for (let y = 0; y < domainSize; y++) {
    const v = y / denom;
    for (let x = 0; x < domainSize; x++) {
      const u = x / denom;
      const p4 = (y * domainSize + x) * 4;
      if (!isInsideDomain(foldId, u, v)) {
        data[p4] = 242;
        data[p4 + 1] = 238;
        data[p4 + 2] = 230;
        data[p4 + 3] = 255;
        continue;
      }
      data[p4] = clamp255((warpedRgba[p4] + brightness - 128) * contrast + 128);
      data[p4 + 1] = clamp255((warpedRgba[p4 + 1] + brightness - 128) * contrast + 128);
      data[p4 + 2] = clamp255((warpedRgba[p4 + 2] + brightness - 128) * contrast + 128);
      data[p4 + 3] = 255;
    }
  }

  const off = document.createElement('canvas');
  off.width = domainSize;
  off.height = domainSize;
  off.getContext('2d').putImageData(imgData, 0, 0);

  ctx.imageSmoothingEnabled = true;
  ctx.drawImage(off, 0, 0, w, h);

  if (showGuides) {
    drawDomainGuides(ctx, foldId, w, h);
  }
}

/**
 * Renders a directly unfolded photo buffer onto a canvas with optional fold axes.
 */
export function renderDirectUnfoldedCanvas(canvas, directResult, options = {}) {
  const { showFoldAxes = true } = options;
  const { outSize, foldId, rgba } = directResult;
  const ctx = canvas.getContext('2d');
  const w = canvas.width;
  const h = canvas.height;

  const off = document.createElement('canvas');
  off.width = outSize;
  off.height = outSize;
  off.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(rgba), outSize, outSize), 0, 0);

  ctx.save();
  ctx.clearRect(0, 0, w, h);
  ctx.imageSmoothingEnabled = true;
  ctx.drawImage(off, 0, 0, w, h);

  if (showFoldAxes) {
    drawUnfoldedAxes(ctx, foldId, w, h);
  }
  ctx.restore();
}

/**
 * Renders the unfolded paper-cut preview onto a canvas, highlighting detached
 * pieces and optionally drawing symmetry fold axes.
 */
export function renderUnfoldedCanvas(canvas, analysis, options = {}) {
  const {
    themeKey = 'red',
    showFoldAxes = true,
    highlightDetached = true,
  } = options;

  const theme = PAPER_THEMES[themeKey] || PAPER_THEMES.red;
  const { outSize, foldId, labels, mainPieceId, detachedIdSet, detachedPieces, sheetMask } = analysis;
  const ctx = canvas.getContext('2d');
  const w = canvas.width;
  const h = canvas.height;

  ctx.fillStyle = theme.bg;
  ctx.fillRect(0, 0, w, h);

  const imgData = new ImageData(outSize, outSize);
  const data = imgData.data;

  const mr = parseInt(theme.fill.slice(1, 3), 16);
  const mg = parseInt(theme.fill.slice(3, 5), 16);
  const mb = parseInt(theme.fill.slice(5, 7), 16);

  const dr = parseInt(theme.detached.slice(1, 3), 16);
  const dg = parseInt(theme.detached.slice(3, 5), 16);
  const db = parseInt(theme.detached.slice(5, 7), 16);

  const bgr = parseInt(theme.bg.slice(1, 3), 16);
  const bgg = parseInt(theme.bg.slice(3, 5), 16);
  const bgb = parseInt(theme.bg.slice(5, 7), 16);

  for (let i = 0; i < outSize * outSize; i++) {
    const p4 = i * 4;
    const lbl = labels[i];

    if (lbl === 0) {
      // Subtle paper sheet shadow where paper was cut away
      if (sheetMask[i]) {
        data[p4] = Math.max(0, bgr - 10);
        data[p4 + 1] = Math.max(0, bgg - 10);
        data[p4 + 2] = Math.max(0, bgb - 12);
      } else {
        data[p4] = bgr;
        data[p4 + 1] = bgg;
        data[p4 + 2] = bgb;
      }
      data[p4 + 3] = 255;
      continue;
    }

    if (lbl === mainPieceId || !highlightDetached) {
      data[p4] = mr;
      data[p4 + 1] = mg;
      data[p4 + 2] = mb;
      data[p4 + 3] = 255;
    } else if (detachedIdSet.has(lbl)) {
      data[p4] = dr;
      data[p4 + 1] = dg;
      data[p4 + 2] = db;
      data[p4 + 3] = 255;
    } else {
      data[p4] = mr;
      data[p4 + 1] = mg;
      data[p4 + 2] = mb;
      data[p4 + 3] = 255;
    }
  }

  const off = document.createElement('canvas');
  off.width = outSize;
  off.height = outSize;
  off.getContext('2d').putImageData(imgData, 0, 0);

  ctx.save();
  ctx.imageSmoothingEnabled = true;
  ctx.drawImage(off, 0, 0, w, h);

  // Highlight detached bounding regions + badges
  if (highlightDetached && detachedPieces.length > 0) {
    const scaleX = w / outSize;
    const scaleY = h / outSize;
    ctx.strokeStyle = '#dc2626';
    ctx.lineWidth = 2;
    ctx.setLineDash([6, 4]);

    detachedPieces.slice(0, 8).forEach((piece, idx) => {
      const bx = piece.bbox.minX * scaleX - 4;
      const by = piece.bbox.minY * scaleY - 4;
      const bw = (piece.bbox.maxX - piece.bbox.minX + 1) * scaleX + 8;
      const bh = (piece.bbox.maxY - piece.bbox.minY + 1) * scaleY + 8;
      ctx.strokeRect(bx, by, bw, bh);

      // Pill badge
      ctx.setLineDash([]);
      const cx = piece.centroid.x * scaleX;
      const cy = piece.centroid.y * scaleY;
      const tag = `#${idx + 1}`;
      ctx.fillStyle = '#dc2626';
      ctx.beginPath();
      ctx.arc(cx, cy, 11, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#ffffff';
      ctx.font = 'bold 11px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(tag, cx, cy);
      ctx.setLineDash([6, 4]);
    });
  }

  // Fold axes overlay
  if (showFoldAxes) {
    drawUnfoldedAxes(ctx, foldId, w, h);
  }

  ctx.restore();
}

export function drawUnfoldedAxes(ctx, foldId, w, h) {
  const preset = FOLD_PRESETS[foldId];
  if (!preset) return;

  ctx.save();
  ctx.strokeStyle = 'rgba(30, 64, 175, 0.38)';
  ctx.lineWidth = 1.5;
  ctx.setLineDash([6, 5]);

  const cx = w / 2;
  const cy = h / 2;

  if (preset.type === 'rect') {
    ctx.beginPath();
    ctx.moveTo(cx, 0);
    ctx.lineTo(cx, h);
    ctx.stroke();
  } else if (preset.type === 'quad') {
    ctx.beginPath();
    ctx.moveTo(cx, 0);
    ctx.lineTo(cx, h);
    ctx.moveTo(0, cy);
    ctx.lineTo(w, cy);
    ctx.stroke();
  } else {
    const r = Math.min(w, h) * 0.5;
    for (let k = 0; k < preset.sectors; k++) {
      const a = k * preset.sectorAngle;
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.lineTo(cx + r * Math.cos(a), cy - r * Math.sin(a));
      ctx.stroke();
    }
    // Highlight primary fundamental wedge sector (sector 0)
    ctx.strokeStyle = 'rgba(217, 70, 239, 0.65)';
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.lineTo(cx + r, cy);
    ctx.moveTo(cx, cy);
    ctx.lineTo(cx + r * Math.cos(preset.sectorAngle), cy - r * Math.sin(preset.sectorAngle));
    ctx.stroke();
  }

  ctx.restore();
}
