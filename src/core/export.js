import { FOLD_PRESETS } from './folds.js';
import {
  PAPER_THEMES,
  renderDomainCanvas,
  renderUnfoldedCanvas,
  renderDirectDomainCanvas,
  renderDirectUnfoldedCanvas,
} from './render.js';

/**
 * Extracts closed boundary polygons from a binary mask using exact pixel-grid edge tracing
 * (zero-error directed edge chaining) + collinear/Douglas-Peucker simplification.
 *
 * @param {Uint8Array} binaryMask - 1 = inside, 0 = outside
 * @param {number} size
 * @returns {Array<Array<{x: number, y: number}>>}
 */
export function traceBinaryContours(binaryMask, size) {
  // Collect directed unit edges around pixel (x, y) where pixel == 1.
  // Edges keep the filled region on their RIGHT side (clockwise outer, counter-clockwise holes).
  const adj = new Map();
  const addEdge = (x1, y1, x2, y2) => {
    const key = `${x1},${y1}`;
    let list = adj.get(key);
    if (!list) {
      list = [];
      adj.set(key, list);
    }
    list.push({ x: x2, y: y2 });
  };

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      if (binaryMask[y * size + x] !== 1) continue;
      // Top edge
      if (y === 0 || binaryMask[(y - 1) * size + x] === 0) addEdge(x, y, x + 1, y);
      // Right edge
      if (x === size - 1 || binaryMask[y * size + (x + 1)] === 0) addEdge(x + 1, y, x + 1, y + 1);
      // Bottom edge
      if (y === size - 1 || binaryMask[(y + 1) * size + x] === 0) addEdge(x + 1, y + 1, x, y + 1);
      // Left edge
      if (x === 0 || binaryMask[y * size + (x - 1)] === 0) addEdge(x, y + 1, x, y);
    }
  }

  const loops = [];
  for (const [startKey, list] of adj.entries()) {
    while (list.length > 0) {
      const [sx, sy] = startKey.split(',').map(Number);
      const next = list.pop();
      const loop = [{ x: sx, y: sy }, next];

      let cx = next.x;
      let cy = next.y;
      let prevDx = next.x - sx;
      let prevDy = next.y - sy;

      while (cx !== sx || cy !== sy) {
        const curList = adj.get(`${cx},${cy}`);
        if (!curList || curList.length === 0) break;

        // Prefer turning right / going straight to resolve figure-8 corners cleanly
        let chosenIdx = curList.length - 1;
        if (curList.length > 1) {
          let bestScore = -999;
          for (let i = 0; i < curList.length; i++) {
            const cand = curList[i];
            const dx = cand.x - cx;
            const dy = cand.y - cy;
            const cross = prevDx * dy - prevDy * dx; // +1 right turn in screen coords
            const dot = prevDx * dx + prevDy * dy;
            const score = cross * 2 + dot;
            if (score > bestScore) {
              bestScore = score;
              chosenIdx = i;
            }
          }
        }

        const chosen = curList.splice(chosenIdx, 1)[0];
        prevDx = chosen.x - cx;
        prevDy = chosen.y - cy;
        cx = chosen.x;
        cy = chosen.y;
        loop.push({ x: cx, y: cy });
      }

      if (loop.length >= 4) {
        loops.push(simplifyClosedLoop(loop.slice(0, -1), 0.75));
      }
    }
  }

  return loops;
}

function simplifyClosedLoop(pts, epsilon) {
  // First remove strictly collinear grid points
  const n = pts.length;
  const nonCollinear = [];
  for (let i = 0; i < n; i++) {
    const prev = pts[(i - 1 + n) % n];
    const curr = pts[i];
    const next = pts[(i + 1) % n];
    const cross = (curr.x - prev.x) * (next.y - curr.y) - (curr.y - prev.y) * (next.x - curr.x);
    if (cross !== 0) {
      nonCollinear.push(curr);
    }
  }
  if (nonCollinear.length <= 4) return nonCollinear;
  return rdp(nonCollinear, epsilon);
}

function rdp(pts, epsilon) {
  if (pts.length < 3) return pts;
  let dmax = 0;
  let idx = 0;
  const end = pts.length - 1;
  const p1 = pts[0];
  const p2 = pts[end];
  const len = Math.hypot(p2.x - p1.x, p2.y - p1.y);

  for (let i = 1; i < end; i++) {
    const p = pts[i];
    const d =
      len === 0
        ? Math.hypot(p.x - p1.x, p.y - p1.y)
        : Math.abs((p2.y - p1.y) * p.x - (p2.x - p1.x) * p.y + p2.x * p1.y - p2.y * p1.x) / len;
    if (d > dmax) {
      dmax = d;
      idx = i;
    }
  }

  if (dmax > epsilon) {
    const left = rdp(pts.slice(0, idx + 1), epsilon);
    const right = rdp(pts.slice(idx), epsilon);
    return left.slice(0, -1).concat(right);
  }
  return [p1, p2];
}

/**
 * Generates an SVG string for the unfolded paper-cut design.
 */
export function buildUnfoldedSvg(analysis, options = {}) {
  const { themeKey = 'red', showFoldAxes = true } = options;
  const theme = PAPER_THEMES[themeKey] || PAPER_THEMES.red;
  const { outSize, foldId, unfoldedMask } = analysis;
  const preset = FOLD_PRESETS[foldId];
  const loops = traceBinaryContours(unfoldedMask, outSize);

  const pathData = loops
    .filter((l) => l.length >= 3)
    .map((l) => {
      const cmds = l.map((pt, i) => `${i === 0 ? 'M' : 'L'}${pt.x.toFixed(1)},${pt.y.toFixed(1)}`);
      return `${cmds.join(' ')} Z`;
    })
    .join(' ');

  let axesSvg = '';
  if (showFoldAxes && preset) {
    const c = outSize / 2;
    const lines = [];
    if (preset.type === 'rect') {
      lines.push(`<line x1="${c}" y1="0" x2="${c}" y2="${outSize}" />`);
    } else if (preset.type === 'quad') {
      lines.push(`<line x1="${c}" y1="0" x2="${c}" y2="${outSize}" />`);
      lines.push(`<line x1="0" y1="${c}" x2="${outSize}" y2="${c}" />`);
    } else {
      for (let k = 0; k < preset.sectors; k++) {
        const a = k * preset.sectorAngle;
        const x2 = (c + c * Math.cos(a)).toFixed(1);
        const y2 = (c - c * Math.sin(a)).toFixed(1);
        lines.push(`<line x1="${c}" y1="${c}" x2="${x2}" y2="${y2}" />`);
      }
    }
    axesSvg = `<g stroke="#1e40af" stroke-opacity="0.35" stroke-width="1.5" stroke-dasharray="6,5">\n    ${lines.join('\n    ')}\n  </g>`;
  }

  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${outSize} ${outSize}" width="800" height="800">
  <title>視覺藝術剪紙模擬 - ${preset?.name || foldId}</title>
  <rect width="${outSize}" height="${outSize}" fill="${theme.bg}" />
  <path d="${pathData}" fill="${theme.fill}" fill-rule="evenodd" />
  ${axesSvg}
</svg>`;
}

/**
 * Generates a high-resolution side-by-side comparison PNG Blob (Folded Sketch vs Unfolded Preview).
 */
export function buildComparisonCanvas(foldId, domainMask, domainSize, analysis, options = {}) {
  const {
    enhancedRgba = null,
    themeKey = 'red',
    showFoldAxes = true,
  } = options;

  const theme = PAPER_THEMES[themeKey] || PAPER_THEMES.red;
  const preset = FOLD_PRESETS[foldId];
  const card = document.createElement('canvas');
  card.width = 1280;
  card.height = 720;
  const ctx = card.getContext('2d');

  // Background
  ctx.fillStyle = '#faf7f2';
  ctx.fillRect(0, 0, card.width, card.height);

  // Header bar
  ctx.fillStyle = '#1f2937';
  ctx.font = 'bold 28px system-ui, "Noto Sans TC", sans-serif';
  ctx.fillText(`線上剪紙可行性檢測對照｜${preset?.name || foldId}`, 44, 56);

  // Status badge
  const isOk = analysis.isIntact;
  const badgeColor = isOk ? '#15803d' : '#dc2626';
  const badgeText =
    analysis.status === 'empty'
      ? '⚠️ 紙張已全剪光'
      : isOk
        ? '✅ 結構完整（共 1 塊，可安心動刀）'
        : `⚠️ 警告：將斷裂為 ${analysis.pieceCount} 塊（${analysis.detachedPieces.length} 處掉落）`;

  ctx.fillStyle = badgeColor;
  ctx.beginPath();
  ctx.roundRect(44, 74, 520, 38, 19);
  ctx.fill();
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 18px system-ui, "Noto Sans TC", sans-serif';
  ctx.fillText(badgeText, 64, 99);

  // Left panel: Folded Sketch
  const leftC = document.createElement('canvas');
  leftC.width = 520;
  leftC.height = 520;
  renderDomainCanvas(leftC, foldId, domainMask, domainSize, {
    enhancedRgba,
    showGuides: true,
    paperColor: theme.fill,
  });

  // Right panel: Unfolded Result
  const rightC = document.createElement('canvas');
  rightC.width = 520;
  rightC.height = 520;
  renderUnfoldedCanvas(rightC, analysis, {
    themeKey,
    showFoldAxes,
    highlightDetached: true,
  });

  // Frames
  ctx.fillStyle = '#ffffff';
  ctx.strokeStyle = '#e5e7eb';
  ctx.lineWidth = 2;
  ctx.fillRect(44, 134, 540, 550);
  ctx.strokeRect(44, 134, 540, 550);
  ctx.fillRect(696, 134, 540, 550);
  ctx.strokeRect(696, 134, 540, 550);

  ctx.drawImage(leftC, 54, 166);
  ctx.drawImage(rightC, 706, 166);

  ctx.fillStyle = '#374151';
  ctx.font = 'bold 18px system-ui, "Noto Sans TC", sans-serif';
  ctx.fillText('① 摺疊草圖（紅色＝系統判讀將剪除區）', 58, 158);
  ctx.fillText('② 展開預覽（橘色虛線框＝會斷裂掉落塊）', 710, 158);

  // Arrow between panels
  ctx.fillStyle = '#9ca3af';
  ctx.font = 'bold 42px system-ui, sans-serif';
  ctx.fillText('➔', 618, 430);

  return card;
}

/**
 * Generates a side-by-side comparison PNG for direct photo unfolding mode (no binary cut inference).
 */
export function buildDirectComparisonCanvas(foldId, warpedRgba, domainSize, directResult, options = {}) {
  const { brightness = 0, contrast = 1.15, showFoldAxes = true } = options;
  const preset = FOLD_PRESETS[foldId];
  const card = document.createElement('canvas');
  card.width = 1280;
  card.height = 720;
  const ctx = card.getContext('2d');

  ctx.fillStyle = '#faf7f2';
  ctx.fillRect(0, 0, card.width, card.height);

  ctx.fillStyle = '#1f2937';
  ctx.font = 'bold 28px system-ui, "Noto Sans TC", sans-serif';
  ctx.fillText(`線上剪紙原圖展開對照｜${preset?.name || foldId}`, 44, 56);

  ctx.fillStyle = '#1d4ed8';
  ctx.beginPath();
  ctx.roundRect(44, 74, 460, 38, 19);
  ctx.fill();
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 18px system-ui, "Noto Sans TC", sans-serif';
  ctx.fillText('🖼️ 原圖直接對稱展開（保留精細草圖筆觸）', 64, 99);

  const leftC = document.createElement('canvas');
  leftC.width = 520;
  leftC.height = 520;
  renderDirectDomainCanvas(leftC, foldId, warpedRgba, domainSize, {
    brightness,
    contrast,
    showGuides: true,
  });

  const rightC = document.createElement('canvas');
  rightC.width = 520;
  rightC.height = 520;
  renderDirectUnfoldedCanvas(rightC, directResult, { showFoldAxes });

  ctx.fillStyle = '#ffffff';
  ctx.strokeStyle = '#e5e7eb';
  ctx.lineWidth = 2;
  ctx.fillRect(44, 134, 540, 550);
  ctx.strokeRect(44, 134, 540, 550);
  ctx.fillRect(696, 134, 540, 550);
  ctx.strokeRect(696, 134, 540, 550);

  ctx.drawImage(leftC, 54, 166);
  ctx.drawImage(rightC, 706, 166);

  ctx.fillStyle = '#374151';
  ctx.font = 'bold 18px system-ui, "Noto Sans TC", sans-serif';
  ctx.fillText('① 透視對齊後單側草圖原圖', 58, 158);
  ctx.fillText('② 依摺法對稱展開拼合預覽', 710, 158);

  ctx.fillStyle = '#9ca3af';
  ctx.font = 'bold 42px system-ui, sans-serif';
  ctx.fillText('➔', 618, 430);

  return card;
}
