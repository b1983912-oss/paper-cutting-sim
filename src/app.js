import { FOLD_PRESETS, isInsideDomain, getDomainGuideGeometry } from './core/folds.js';
import {
  createCleanDomainMask,
  createEmptyDomainMask,
  unfoldAndDetectFractures,
  unfoldWarpedPhotoRgba,
} from './core/unfold.js';
import { computeBrushRadius, stampBrushDab, paintBrushStrokeSegment } from './core/brush.js';
import { warpPerspectiveRgba, inferCutMaskFromWarpedImage } from './core/vision.js';
import {
  PAPER_THEMES,
  drawDomainGuides,
  renderDomainCanvas,
  renderUnfoldedCanvas,
  renderDirectDomainCanvas,
  renderDirectUnfoldedCanvas,
} from './core/render.js';
import { buildUnfoldedSvg, buildComparisonCanvas, buildDirectComparisonCanvas } from './core/export.js';

const DOMAIN_SIZE = 220;
const UNFOLD_SIZE = 340;
const DIRECT_DOMAIN_SIZE = 340;
const DIRECT_UNFOLD_SIZE = 520;

const state = {
  inputMode: 'photo', // 'photo' | 'draw'
  foldId: 'fold8',
  themeKey: 'red',
  showFoldAxes: true,

  // Photo pipeline state
  stream: null,
  sourceCanvas: null, // offscreen canvas holding captured/uploaded image
  quadNorm: structuredClone(FOLD_PRESETS.fold8.defaultQuad),
  draggingHandle: -1,
  photoSubView: 'quad', // 'quad' | 'mask'
  brightness: 0,
  contrast: 1.25,
  sensitivity: 18,
  inferMode: 'smart',
  resolvedInferMode: 'smart',
  enhancedRgba: null,
  directWarpedRgba: null,
  latestDirectResult: null,
  photoBaseDomainMask: createCleanDomainMask('fold8', DOMAIN_SIZE),
  photoManualOverride: new Int8Array(DOMAIN_SIZE * DOMAIN_SIZE).fill(-1),
  photoUndoStack: [],
  photoBrushTool: 'restore', // 'cut' | 'restore'
  photoBrushSize: 14,
  isPhotoPainting: false,
  lastPhotoPaintPt: null,
  photoDomainMask: createCleanDomainMask('fold8', DOMAIN_SIZE),

  // Draw pipeline state
  drawStartMode: 'blank', // 'blank' | 'full'
  drawTool: 'restore', // 'cut' | 'restore' | 'poly'
  drawBrushShape: 'round', // 'round' | 'calligraphy'
  brushSize: 16,
  isDrawing: false,
  lastDrawPt: null,
  lastDrawTime: 0,
  strokeRadius: 7,
  lastBrushDir: null,
  lastStrokeSpeed: 0,
  polyPoints: [],
  drawDomainMask: createEmptyDomainMask(DOMAIN_SIZE),
  drawUndoStack: [],

  // Latest analysis
  latestAnalysis: null,
  rafPending: false,
};

const el = {
  btnModePhoto: document.getElementById('btnModePhoto'),
  btnModeDraw: document.getElementById('btnModeDraw'),
  foldSelector: document.getElementById('foldSelector'),
  foldDesc: document.getElementById('foldDesc'),
  inputStepTitle: document.getElementById('inputStepTitle'),

  photoSection: document.getElementById('photoSection'),
  drawSection: document.getElementById('drawSection'),
  httpsWarning: document.getElementById('httpsWarning'),

  cameraStage: document.getElementById('cameraStage'),
  cameraVideo: document.getElementById('cameraVideo'),
  cameraGuideCanvas: document.getElementById('cameraGuideCanvas'),
  cameraPlaceholder: document.getElementById('cameraPlaceholder'),
  cameraGuideText: document.getElementById('cameraGuideText'),
  cameraLiveControls: document.getElementById('cameraLiveControls'),
  btnStartCamera: document.getElementById('btnStartCamera'),
  btnCapture: document.getElementById('btnCapture'),
  btnStopCamera: document.getElementById('btnStopCamera'),
  fileInput: document.getElementById('fileInput'),
  fileInputLive: document.getElementById('fileInputLive'),

  adjustStage: document.getElementById('adjustStage'),
  btnViewQuad: document.getElementById('btnViewQuad'),
  btnViewMask: document.getElementById('btnViewMask'),
  quadWrap: document.getElementById('quadWrap'),
  maskSection: document.getElementById('maskSection'),
  photoTouchupBar: document.getElementById('photoTouchupBar'),
  photoTouchupSliders: document.getElementById('photoTouchupSliders'),
  maskWrap: document.getElementById('maskWrap'),
  quadCanvas: document.getElementById('quadCanvas'),
  photoMaskCanvas: document.getElementById('photoMaskCanvas'),
  btnPhotoCutBrush: document.getElementById('btnPhotoCutBrush'),
  btnPhotoRestoreBrush: document.getElementById('btnPhotoRestoreBrush'),
  btnPhotoUndo: document.getElementById('btnPhotoUndo'),
  btnPhotoResetEdits: document.getElementById('btnPhotoResetEdits'),
  sliderPhotoBrushSize: document.getElementById('sliderPhotoBrushSize'),
  valPhotoBrushSize: document.getElementById('valPhotoBrushSize'),
  btnRotatePhoto: document.getElementById('btnRotatePhoto'),
  btnResetQuad: document.getElementById('btnResetQuad'),
  btnRetake: document.getElementById('btnRetake'),

  sliderBrightness: document.getElementById('sliderBrightness'),
  valBrightness: document.getElementById('valBrightness'),
  sliderContrast: document.getElementById('sliderContrast'),
  valContrast: document.getElementById('valContrast'),
  sliderSensitivity: document.getElementById('sliderSensitivity'),
  valSensitivity: document.getElementById('valSensitivity'),
  inferDetectedHint: document.getElementById('inferDetectedHint'),
  btnFlipKeepCut: document.getElementById('btnFlipKeepCut'),

  btnStartBlank: document.getElementById('btnStartBlank'),
  btnStartFull: document.getElementById('btnStartFull'),
  btnShapeRound: document.getElementById('btnShapeRound'),
  btnShapeCalligraphy: document.getElementById('btnShapeCalligraphy'),
  toolCutBrush: document.getElementById('toolCutBrush'),
  toolPolyCut: document.getElementById('toolPolyCut'),
  toolRestoreBrush: document.getElementById('toolRestoreBrush'),
  btnUndoDraw: document.getElementById('btnUndoDraw'),
  btnResetDraw: document.getElementById('btnResetDraw'),
  polyHint: document.getElementById('polyHint'),
  btnFinishPoly: document.getElementById('btnFinishPoly'),
  btnCancelPoly: document.getElementById('btnCancelPoly'),
  drawCanvas: document.getElementById('drawCanvas'),
  sliderBrushSize: document.getElementById('sliderBrushSize'),
  valBrushSize: document.getElementById('valBrushSize'),
  btnSampleIntact: document.getElementById('btnSampleIntact'),
  btnSampleBroken: document.getElementById('btnSampleBroken'),

  chkShowAxes: document.getElementById('chkShowAxes'),
  statusBanner: document.getElementById('statusBanner'),
  statusTitle: document.getElementById('statusTitle'),
  statusDetail: document.getElementById('statusDetail'),
  unfoldedCanvas: document.getElementById('unfoldedCanvas'),

  btnExportPng: document.getElementById('btnExportPng'),
  btnExportCompare: document.getElementById('btnExportCompare'),
  btnExportSvg: document.getElementById('btnExportSvg'),
};

function init() {
  registerServiceWorker();
  checkHttpsWarning();
  renderFoldPills();
  bindEvents();
  drawCameraGuide();
  updatePreview();
}

function updateInferStatusHint() {
  if (!el.inferDetectedHint) return;
  const labels = {
    direct: '原圖直接對稱展開（免判讀，保留所有精細筆觸）',
    'hatch-keep': '草圖負片（塗黑／斜線＝保留，留白剪除）',
    'hatch-cut': '正片模式（塗黑／斜線＝剪除，留白保留）',
    auto: '純線稿（封閉線與邊角自動剪除）',
  };
  const label = labels[state.resolvedInferMode] || '自動判讀中';
  el.inferDetectedHint.textContent =
    state.inferMode === 'smart'
      ? `🤖 智慧判斷目前採：${label}`
      : `📌 目前模式：${label}`;
}

function registerServiceWorker() {
  const isSecureContext =
    location.protocol === 'https:' ||
    location.hostname === 'localhost' ||
    location.hostname === '127.0.0.1';
  if ('serviceWorker' in navigator && isSecureContext) {
    navigator.serviceWorker.register('./sw.js').catch(() => {});
  }
}

function checkHttpsWarning() {
  const isSecure =
    location.protocol === 'https:' ||
    location.hostname === 'localhost' ||
    location.hostname === '127.0.0.1';
  if (!isSecure) {
    el.httpsWarning.classList.remove('hidden');
  }
}

function renderFoldPills() {
  el.foldSelector.innerHTML = '';
  for (const preset of Object.values(FOLD_PRESETS)) {
    const btn = document.createElement('button');
    btn.className = `fold-pill${preset.id === state.foldId ? ' active' : ''}`;
    btn.textContent = preset.name;
    btn.dataset.foldId = preset.id;
    btn.addEventListener('click', () => selectFold(preset.id));
    el.foldSelector.appendChild(btn);
  }
  const activePreset = FOLD_PRESETS[state.foldId];
  el.foldDesc.textContent = activePreset.description;
  el.cameraGuideText.textContent = activePreset.guideHint;
}

function selectFold(foldId) {
  if (state.foldId === foldId) return;
  state.foldId = foldId;
  state.quadNorm = structuredClone(FOLD_PRESETS[foldId].defaultQuad);
  state.polyPoints = [];
  state.drawUndoStack = [];
  state.drawDomainMask =
    state.drawStartMode === 'blank'
      ? createEmptyDomainMask(DOMAIN_SIZE)
      : createCleanDomainMask(foldId, DOMAIN_SIZE);
  state.photoBaseDomainMask = createCleanDomainMask(foldId, DOMAIN_SIZE);
  state.photoDomainMask = createCleanDomainMask(foldId, DOMAIN_SIZE);
  resetPhotoManualOverrides();

  renderFoldPills();
  drawCameraGuide();

  if (state.inputMode === 'photo' && state.sourceCanvas) {
    runPhotoInference();
  } else {
    renderDrawView();
    updatePreview();
  }
}

function switchInputMode(mode) {
  state.inputMode = mode;
  el.btnModePhoto.classList.toggle('active', mode === 'photo');
  el.btnModePhoto.setAttribute('aria-selected', String(mode === 'photo'));
  el.btnModeDraw.classList.toggle('active', mode === 'draw');
  el.btnModeDraw.setAttribute('aria-selected', String(mode === 'draw'));

  el.photoSection.classList.toggle('hidden', mode !== 'photo');
  el.drawSection.classList.toggle('hidden', mode !== 'draw');

  el.inputStepTitle.textContent =
    mode === 'photo' ? '拍照對準框線並調整' : '在摺紙面上模擬剪除或塗畫';

  if (mode === 'draw') {
    renderDrawView();
  } else {
    drawCameraGuide();
  }
  updatePreview();
}

function getActiveDomainMask() {
  return state.inputMode === 'photo' ? state.photoDomainMask : state.drawDomainMask;
}

function getActiveEnhancedRgba() {
  return state.inputMode === 'photo' && state.sourceCanvas ? state.enhancedRgba : null;
}

/* ==================== Camera & Photo Handling ==================== */

async function startCamera() {
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
    alert('此瀏覽器不支援即時相機串流，請改用「從相機／相簿選圖」按鈕拍照或選圖。');
    return;
  }

  try {
    const stream = await navigator.mediaDevices.getUserMedia({
      video: {
        facingMode: { ideal: 'environment' },
        width: { ideal: 1280 },
        height: { ideal: 1280 },
      },
      audio: false,
    });
    state.stream = stream;
    el.cameraVideo.srcObject = stream;
    await el.cameraVideo.play();
    el.cameraPlaceholder.classList.add('hidden');
    el.cameraLiveControls.classList.remove('hidden');
    drawCameraGuide();
  } catch (err) {
    alert(`無法開啟即時相機（${err.message || '權限未開放'}）。請點選「從相機／相簿選圖」上傳照片。`);
  }
}

function stopCamera() {
  if (state.stream) {
    state.stream.getTracks().forEach((t) => t.stop());
    state.stream = null;
  }
  el.cameraVideo.srcObject = null;
  el.cameraPlaceholder.classList.remove('hidden');
  el.cameraLiveControls.classList.add('hidden');
}

function drawCameraGuide() {
  const c = el.cameraGuideCanvas;
  const size = 600;
  if (c.width !== size || c.height !== size) {
    c.width = size;
    c.height = size;
  }
  const ctx = c.getContext('2d');
  ctx.clearRect(0, 0, size, size);

  const quad = FOLD_PRESETS[state.foldId].defaultQuad;
  const minX = quad[0].x * size;
  const minY = quad[0].y * size;
  const w = (quad[1].x - quad[0].x) * size;
  const h = (quad[2].y - quad[0].y) * size;

  ctx.fillStyle = 'rgba(15, 23, 42, 0.28)';
  ctx.fillRect(0, 0, size, size);
  ctx.clearRect(minX, minY, w, h);

  ctx.save();
  ctx.translate(minX, minY);
  drawDomainGuides(ctx, state.foldId, w, h);
  ctx.restore();
}

function captureFromVideo() {
  const v = el.cameraVideo;
  if (!v.videoWidth || !v.videoHeight) return;

  const dim = Math.min(v.videoWidth, v.videoHeight);
  const sx = (v.videoWidth - dim) / 2;
  const sy = (v.videoHeight - dim) / 2;

  const target = Math.min(900, dim);
  const off = document.createElement('canvas');
  off.width = target;
  off.height = target;
  off.getContext('2d').drawImage(v, sx, sy, dim, dim, 0, 0, target, target);

  stopCamera();
  setCapturedPhoto(off, true);
}

function handleFileSelected(file) {
  if (!file) return;
  const url = URL.createObjectURL(file);
  const img = new Image();
  img.onload = () => {
    URL.revokeObjectURL(url);
    const maxDim = 900;
    const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
    const w = Math.max(120, Math.round(img.width * scale));
    const h = Math.max(120, Math.round(img.height * scale));
    const off = document.createElement('canvas');
    off.width = w;
    off.height = h;
    off.getContext('2d').drawImage(img, 0, 0, w, h);
    stopCamera();
    setCapturedPhoto(off, false);
  };
  img.src = url;
}

function setCapturedPhoto(canvas, alignedToGuide) {
  state.sourceCanvas = canvas;
  state.quadNorm = alignedToGuide
    ? structuredClone(FOLD_PRESETS[state.foldId].defaultQuad)
    : [
        { x: 0.14, y: 0.14 },
        { x: 0.86, y: 0.14 },
        { x: 0.86, y: 0.86 },
        { x: 0.14, y: 0.86 },
      ];

  el.cameraStage.classList.add('hidden');
  el.adjustStage.classList.remove('hidden');
  resetPhotoManualOverrides();
  setPhotoSubView('quad');
  renderQuadEditor();
  runPhotoInference();
}

function rotatePhoto90() {
  if (!state.sourceCanvas) return;
  const src = state.sourceCanvas;
  const rot = document.createElement('canvas');
  rot.width = src.height;
  rot.height = src.width;
  const ctx = rot.getContext('2d');
  ctx.translate(rot.width / 2, rot.height / 2);
  ctx.rotate(Math.PI / 2);
  ctx.drawImage(src, -src.width / 2, -src.height / 2);
  state.sourceCanvas = rot;
  resetPhotoManualOverrides();
  renderQuadEditor();
  runPhotoInference();
}

function setPhotoSubView(view) {
  state.photoSubView = view;
  el.btnViewQuad.classList.toggle('active', view === 'quad');
  el.btnViewMask.classList.toggle('active', view === 'mask');
  el.quadWrap.classList.toggle('hidden', view !== 'quad');
  el.maskSection?.classList.toggle('hidden', view !== 'mask');
}

function getLetterboxTransform(canvasW, canvasH, imgW, imgH) {
  const scale = Math.min(canvasW / imgW, canvasH / imgH);
  const drawW = imgW * scale;
  const drawH = imgH * scale;
  const ox = (canvasW - drawW) / 2;
  const oy = (canvasH - drawH) / 2;
  return { ox, oy, drawW, drawH };
}

function renderQuadEditor() {
  if (!state.sourceCanvas) return;
  const c = el.quadCanvas;
  const size = 540;
  if (c.width !== size || c.height !== size) {
    c.width = size;
    c.height = size;
  }
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#1f2937';
  ctx.fillRect(0, 0, size, size);

  const src = state.sourceCanvas;
  const box = getLetterboxTransform(size, size, src.width, src.height);
  ctx.drawImage(src, box.ox, box.oy, box.drawW, box.drawH);

  const pts = state.quadNorm.map((p) => ({
    x: box.ox + p.x * box.drawW,
    y: box.oy + p.y * box.drawH,
  }));

  ctx.strokeStyle = '#3b82f6';
  ctx.lineWidth = 3;
  ctx.beginPath();
  pts.forEach((p, i) => (i === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
  ctx.closePath();
  ctx.stroke();

  const proj = (u, v) => {
    const topX = pts[0].x * (1 - u) + pts[1].x * u;
    const topY = pts[0].y * (1 - u) + pts[1].y * u;
    const botX = pts[3].x * (1 - u) + pts[2].x * u;
    const botY = pts[3].y * (1 - u) + pts[2].y * u;
    return {
      x: topX * (1 - v) + botX * v,
      y: topY * (1 - v) + botY * v,
    };
  };

  const geo = getDomainGuideGeometry(state.foldId);
  if (geo) {
    ctx.save();
    ctx.strokeStyle = 'rgba(236, 72, 153, 0.9)';
    ctx.lineWidth = 2.5;
    ctx.setLineDash([7, 5]);
    for (const line of geo.foldLines) {
      const a = proj(line.x1, line.y1);
      const b = proj(line.x2, line.y2);
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      ctx.stroke();
    }
    if (geo.apex) {
      const ap = proj(geo.apex.u, geo.apex.v);
      ctx.setLineDash([]);
      ctx.fillStyle = '#e11d48';
      ctx.beginPath();
      ctx.arc(ap.x, ap.y, 7, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  pts.forEach((p, idx) => {
    ctx.fillStyle = state.draggingHandle === idx ? '#ef4444' : '#ffffff';
    ctx.strokeStyle = '#1d4ed8';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(p.x, p.y, 16, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#1e3a8a';
    ctx.font = 'bold 11px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(String(idx + 1), p.x, p.y);
  });
}

function schedulePhotoInference() {
  if (state.rafPending) return;
  state.rafPending = true;
  requestAnimationFrame(() => {
    state.rafPending = false;
    runPhotoInference();
  });
}

function runPhotoInference() {
  if (!state.sourceCanvas) return;
  const src = state.sourceCanvas;
  const srcCtx = src.getContext('2d', { willReadFrequently: true });
  const srcRgba = srcCtx.getImageData(0, 0, src.width, src.height).data;

  const isDirect = state.inferMode === 'direct';
  el.photoTouchupBar?.classList.toggle('hidden', isDirect);
  el.photoTouchupSliders?.classList.toggle('hidden', isDirect);

  if (isDirect) {
    state.directWarpedRgba = warpPerspectiveRgba(
      srcRgba,
      src.width,
      src.height,
      state.quadNorm,
      DIRECT_DOMAIN_SIZE
    );
    state.resolvedInferMode = 'direct';
    updateInferStatusHint();
    renderPhotoMaskView();
    updatePreview();
    return;
  }

  const warped = warpPerspectiveRgba(srcRgba, src.width, src.height, state.quadNorm, DOMAIN_SIZE);
  const { domainMask, enhancedRgba, resolvedMode } = inferCutMaskFromWarpedImage(warped, DOMAIN_SIZE, state.foldId, {
    brightness: state.brightness,
    contrast: state.contrast,
    sensitivity: state.sensitivity,
    inferMode: state.inferMode,
  });

  state.enhancedRgba = enhancedRgba;
  state.photoBaseDomainMask = domainMask;
  state.resolvedInferMode = resolvedMode || state.inferMode;
  updateInferStatusHint();
  applyPhotoManualOverrides();
  renderPhotoMaskView();
  updatePreview();
}

function resetPhotoManualOverrides() {
  state.photoManualOverride.fill(-1);
  state.photoUndoStack = [];
}

function pushPhotoUndo() {
  state.photoUndoStack.push(new Int8Array(state.photoManualOverride));
  if (state.photoUndoStack.length > 25) {
    state.photoUndoStack.shift();
  }
}

function undoPhotoEdit() {
  if (state.photoUndoStack.length === 0) return;
  state.photoManualOverride = state.photoUndoStack.pop();
  applyPhotoManualOverrides();
  renderPhotoMaskView();
  updatePreview();
}

function applyPhotoManualOverrides() {
  const merged = new Uint8Array(state.photoBaseDomainMask);
  const ov = state.photoManualOverride;
  const denom = DOMAIN_SIZE - 1;
  for (let y = 0; y < DOMAIN_SIZE; y++) {
    for (let x = 0; x < DOMAIN_SIZE; x++) {
      const idx = y * DOMAIN_SIZE + x;
      if (ov[idx] !== -1 && isInsideDomain(state.foldId, x / denom, y / denom)) {
        merged[idx] = ov[idx];
      }
    }
  }
  state.photoDomainMask = merged;
}

function renderPhotoMaskView() {
  el.photoMaskCanvas.width = 480;
  el.photoMaskCanvas.height = 480;
  if (state.inferMode === 'direct' && state.directWarpedRgba) {
    renderDirectDomainCanvas(el.photoMaskCanvas, state.foldId, state.directWarpedRgba, DIRECT_DOMAIN_SIZE, {
      brightness: state.brightness,
      contrast: state.contrast,
      showGuides: true,
    });
    return;
  }
  renderDomainCanvas(el.photoMaskCanvas, state.foldId, state.photoDomainMask, DOMAIN_SIZE, {
    enhancedRgba: state.enhancedRgba,
    showGuides: true,
    paperColor: PAPER_THEMES[state.themeKey].fill,
  });
}

/* ==================== Virtual Draw Mode ==================== */

function pushDrawUndo() {
  state.drawUndoStack.push(new Uint8Array(state.drawDomainMask));
  if (state.drawUndoStack.length > 25) {
    state.drawUndoStack.shift();
  }
}

function undoDraw() {
  if (state.drawUndoStack.length === 0) return;
  state.drawDomainMask = state.drawUndoStack.pop();
  renderDrawView();
  updatePreview();
}

function getBaseBrushRadiusPx(brushSizePx) {
  return Math.max(1.8, (brushSizePx / 480) * DOMAIN_SIZE);
}

function paintMaskBrushAt(mask, u, v, brushSizePx, value, shape = 'round') {
  stampBrushDab(mask, state.foldId, DOMAIN_SIZE, u, v, getBaseBrushRadiusPx(brushSizePx), value, shape);
}

function paintMaskSegment(mask, p0, p1, brushSizePx, value, shape = 'round') {
  const r = getBaseBrushRadiusPx(brushSizePx);
  paintBrushStrokeSegment(mask, state.foldId, DOMAIN_SIZE, p0, p1, r, r, value, shape);
}

function applyPolygonCut(points) {
  if (points.length < 3) return;
  pushDrawUndo();
  const denom = DOMAIN_SIZE - 1;
  const poly = points.map((p) => ({ x: p.u * denom, y: p.v * denom }));

  for (let y = 0; y < DOMAIN_SIZE; y++) {
    for (let x = 0; x < DOMAIN_SIZE; x++) {
      if (!isInsideDomain(state.foldId, x / denom, y / denom)) continue;
      if (pointInPolygon(x, y, poly)) {
        state.drawDomainMask[y * DOMAIN_SIZE + x] = 0;
      }
    }
  }
  state.polyPoints = [];
  renderDrawView();
  updatePreview();
}

function pointInPolygon(x, y, poly) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const xi = poly[i].x;
    const yi = poly[i].y;
    const xj = poly[j].x;
    const yj = poly[j].y;
    const intersect = yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi + 1e-9) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

function renderDrawView() {
  const c = el.drawCanvas;
  renderDomainCanvas(c, state.foldId, state.drawDomainMask, DOMAIN_SIZE, {
    enhancedRgba: null,
    showGuides: true,
    paperColor: PAPER_THEMES[state.themeKey].fill,
  });

  if (state.polyPoints.length > 0) {
    const ctx = c.getContext('2d');
    ctx.save();
    ctx.strokeStyle = '#dc2626';
    ctx.fillStyle = 'rgba(239, 68, 68, 0.25)';
    ctx.lineWidth = 2.5;
    ctx.setLineDash([5, 4]);
    ctx.beginPath();
    state.polyPoints.forEach((p, idx) => {
      const px = p.u * c.width;
      const py = p.v * c.height;
      if (idx === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    });
    if (state.polyPoints.length >= 3) ctx.closePath();
    ctx.fill();
    ctx.stroke();

    ctx.setLineDash([]);
    state.polyPoints.forEach((p) => {
      ctx.fillStyle = '#dc2626';
      ctx.beginPath();
      ctx.arc(p.u * c.width, p.v * c.height, 6, 0, Math.PI * 2);
      ctx.fill();
    });
    ctx.restore();
  }
}

function loadSampleSketch(kind, update = true) {
  const mask = createCleanDomainMask(state.foldId, DOMAIN_SIZE);
  const denom = DOMAIN_SIZE - 1;
  const preset = FOLD_PRESETS[state.foldId];

  if (preset.type === 'wedge') {
    const ox = 0.06;
    const oy = 0.94;
    const maxR = 0.86;
    const aMid = preset.sectorAngle * 0.5;

    for (let y = 0; y < DOMAIN_SIZE; y++) {
      const v = y / denom;
      for (let x = 0; x < DOMAIN_SIZE; x++) {
        const u = x / denom;
        if (!mask[y * DOMAIN_SIZE + x]) continue;
        const dx = u - ox;
        const dy = oy - v;
        const r = Math.hypot(dx, dy);
        const a = Math.atan2(dy, dx);

        if (kind === 'intact') {
          if (r < 0.14) mask[y * DOMAIN_SIZE + x] = 0;
          if (r > maxR - 0.14 && Math.abs(a - aMid) < preset.sectorAngle * 0.25) {
            mask[y * DOMAIN_SIZE + x] = 0;
          }
          const hx = ox + 0.45 * Math.cos(aMid);
          const hy = oy - 0.45 * Math.sin(aMid);
          if (Math.hypot(u - hx, v - hy) < 0.065) {
            mask[y * DOMAIN_SIZE + x] = 0;
          }
        } else {
          if (r >= 0.36 && r <= 0.48) {
            mask[y * DOMAIN_SIZE + x] = 0;
          }
        }
      }
    }
  } else {
    for (let y = 0; y < DOMAIN_SIZE; y++) {
      const v = y / denom;
      for (let x = 0; x < DOMAIN_SIZE; x++) {
        const u = x / denom;
        if (!mask[y * DOMAIN_SIZE + x]) continue;

        if (kind === 'intact') {
          if (Math.abs(u - 0.52) + Math.abs(v - 0.5) < 0.14) {
            mask[y * DOMAIN_SIZE + x] = 0;
          }
          if (u > 0.78 && v > 0.78) {
            mask[y * DOMAIN_SIZE + x] = 0;
          }
        } else {
          if (u >= 0.42 && u <= 0.54) {
            mask[y * DOMAIN_SIZE + x] = 0;
          }
        }
      }
    }
  }

  state.drawDomainMask = mask;
  if (update) {
    renderDrawView();
    updatePreview();
  }
}

/* ==================== Unfolding & Preview ==================== */

function isDirectPhotoMode() {
  return state.inputMode === 'photo' && state.inferMode === 'direct' && Boolean(state.directWarpedRgba);
}

function updatePreview() {
  if (isDirectPhotoMode()) {
    const directResult = unfoldWarpedPhotoRgba(
      state.foldId,
      state.directWarpedRgba,
      DIRECT_DOMAIN_SIZE,
      DIRECT_UNFOLD_SIZE,
      {
        brightness: state.brightness,
        contrast: state.contrast,
      }
    );
    state.latestDirectResult = directResult;
    renderDirectUnfoldedCanvas(el.unfoldedCanvas, directResult, {
      showFoldAxes: state.showFoldAxes,
    });
    el.statusBanner.className = 'status-banner status-direct';
    el.statusTitle.textContent = '🖼️ 原圖對稱展開預覽（免判讀模式）';
    el.statusDetail.textContent =
      '直接將對齊後的草圖原圖依摺法拼合展開，保留精細筆觸；可搭配「亮度／對比」微調線條清晰度。';
    return;
  }

  const domainMask = getActiveDomainMask();
  const analysis = unfoldAndDetectFractures(state.foldId, domainMask, DOMAIN_SIZE, UNFOLD_SIZE);
  state.latestAnalysis = analysis;

  renderUnfoldedCanvas(el.unfoldedCanvas, analysis, {
    themeKey: state.themeKey,
    showFoldAxes: state.showFoldAxes,
    highlightDetached: true,
  });

  if (analysis.status === 'empty') {
    if (state.inputMode === 'draw' && state.drawStartMode === 'blank') {
      el.statusBanner.className = 'status-banner status-intact';
      el.statusTitle.textContent = '🖌️ 空白畫布已就緒';
      el.statusDetail.textContent = '請使用「🩹 修補紙張」在左側紙面畫出造型（可切換「🖌️ 毛筆線條」呈現粗細變化）。';
    } else {
      el.statusBanner.className = 'status-banner status-fractured';
      el.statusTitle.textContent = '⚠️ 紙張幾乎被全部剪光';
      el.statusDetail.textContent = '沒有保留下來的紙片，請降低靈敏度或調整剪除區域。';
    }
  } else if (analysis.isIntact) {
    el.statusBanner.className = 'status-banner status-intact';
    el.statusTitle.textContent = '✅ 結構完整（共 1 塊，可安心動刀）';
    el.statusDetail.textContent = `保留紙面比例約 ${Math.round(analysis.keptRatio * 100)}%，展開後為完整相連的單一作品。`;
  } else {
    el.statusBanner.className = 'status-banner status-fractured';
    el.statusTitle.textContent = `⚠️ 注意：割完會斷裂成 ${analysis.pieceCount} 塊（有 ${analysis.detachedPieces.length} 塊會掉落分離）`;
    el.statusDetail.textContent = '橘色區塊為會散落的斷塊，通常是把摺痕邊界完全剪斷或切出孤立島，建議先留出相連橋樑。';
  }
}

/* ==================== Exports ==================== */

function triggerDownload(blobOrUrl, filename) {
  const a = document.createElement('a');
  a.href = blobOrUrl;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
}

function exportUnfoldedPng() {
  if (isDirectPhotoMode() && state.latestDirectResult) {
    const out = document.createElement('canvas');
    out.width = 1024;
    out.height = 1024;
    renderDirectUnfoldedCanvas(out, state.latestDirectResult, {
      showFoldAxes: state.showFoldAxes,
    });
    out.toBlob((blob) => {
      if (!blob) return;
      const url = URL.createObjectURL(blob);
      triggerDownload(url, `剪紙原圖展開預覽-${state.foldId}.png`);
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    }, 'image/png');
    return;
  }
  if (!state.latestAnalysis) return;
  const out = document.createElement('canvas');
  out.width = 1024;
  out.height = 1024;
  renderUnfoldedCanvas(out, state.latestAnalysis, {
    themeKey: state.themeKey,
    showFoldAxes: state.showFoldAxes,
    highlightDetached: true,
  });
  out.toBlob((blob) => {
    if (!blob) return;
    const url = URL.createObjectURL(blob);
    triggerDownload(url, `剪紙展開預覽-${state.foldId}.png`);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }, 'image/png');
}

function exportComparisonPng() {
  if (isDirectPhotoMode() && state.latestDirectResult) {
    const card = buildDirectComparisonCanvas(
      state.foldId,
      state.directWarpedRgba,
      DIRECT_DOMAIN_SIZE,
      state.latestDirectResult,
      {
        brightness: state.brightness,
        contrast: state.contrast,
        showFoldAxes: state.showFoldAxes,
      }
    );
    card.toBlob((blob) => {
      if (!blob) return;
      const url = URL.createObjectURL(blob);
      triggerDownload(url, `剪紙原圖展開對照-${state.foldId}.png`);
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    }, 'image/png');
    return;
  }
  if (!state.latestAnalysis) return;
  const card = buildComparisonCanvas(
    state.foldId,
    getActiveDomainMask(),
    DOMAIN_SIZE,
    state.latestAnalysis,
    {
      enhancedRgba: getActiveEnhancedRgba(),
      themeKey: state.themeKey,
      showFoldAxes: state.showFoldAxes,
    }
  );
  card.toBlob((blob) => {
    if (!blob) return;
    const url = URL.createObjectURL(blob);
    triggerDownload(url, `剪紙可行性對照-${state.foldId}.png`);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }, 'image/png');
}

function exportVectorSvg() {
  if (isDirectPhotoMode()) {
    alert('「原圖直接展開（免判讀）」未執行剪除輪廓辨識，無法匯出向量切割線；請改用「展開圖 PNG」／「對照 PNG」，或切回智慧／負片判讀模式後再匯出 SVG。');
    return;
  }
  if (!state.latestAnalysis) return;
  const svgStr = buildUnfoldedSvg(state.latestAnalysis, {
    themeKey: state.themeKey,
    showFoldAxes: state.showFoldAxes,
  });
  const blob = new Blob([svgStr], { type: 'image/svg+xml;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  triggerDownload(url, `剪紙展開向量-${state.foldId}.svg`);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/* ==================== Event Binding ==================== */

function canvasEventToNorm(canvas, clientX, clientY) {
  const rect = canvas.getBoundingClientRect();
  return {
    u: Math.min(1, Math.max(0, (clientX - rect.left) / rect.width)),
    v: Math.min(1, Math.max(0, (clientY - rect.top) / rect.height)),
  };
}

function bindEvents() {
  el.btnModePhoto.addEventListener('click', () => switchInputMode('photo'));
  el.btnModeDraw.addEventListener('click', () => switchInputMode('draw'));

  el.btnStartCamera.addEventListener('click', startCamera);
  el.btnCapture.addEventListener('click', captureFromVideo);
  el.btnStopCamera.addEventListener('click', stopCamera);
  el.fileInput.addEventListener('change', (e) => {
    handleFileSelected(e.target.files?.[0]);
    e.target.value = '';
  });
  el.fileInputLive.addEventListener('change', (e) => {
    handleFileSelected(e.target.files?.[0]);
    e.target.value = '';
  });

  el.btnViewQuad.addEventListener('click', () => setPhotoSubView('quad'));
  el.btnViewMask.addEventListener('click', () => setPhotoSubView('mask'));
  el.btnRotatePhoto.addEventListener('click', rotatePhoto90);
  el.btnResetQuad.addEventListener('click', () => {
    state.quadNorm = structuredClone(FOLD_PRESETS[state.foldId].defaultQuad);
    resetPhotoManualOverrides();
    renderQuadEditor();
    runPhotoInference();
  });
  el.btnRetake.addEventListener('click', () => {
    state.sourceCanvas = null;
    resetPhotoManualOverrides();
    el.adjustStage.classList.add('hidden');
    el.cameraStage.classList.remove('hidden');
    drawCameraGuide();
  });

  const setPhotoBrushTool = (tool) => {
    state.photoBrushTool = tool;
    el.btnPhotoCutBrush?.classList.toggle('active', tool === 'cut');
    el.btnPhotoRestoreBrush?.classList.toggle('active', tool === 'restore');
  };
  el.btnPhotoCutBrush?.addEventListener('click', () => setPhotoBrushTool('cut'));
  el.btnPhotoRestoreBrush?.addEventListener('click', () => setPhotoBrushTool('restore'));
  el.btnPhotoUndo?.addEventListener('click', undoPhotoEdit);
  el.btnPhotoResetEdits?.addEventListener('click', () => {
    resetPhotoManualOverrides();
    applyPhotoManualOverrides();
    renderPhotoMaskView();
    updatePreview();
  });
  el.sliderPhotoBrushSize?.addEventListener('input', (e) => {
    state.photoBrushSize = Number(e.target.value);
    if (el.valPhotoBrushSize) el.valPhotoBrushSize.textContent = String(state.photoBrushSize);
  });

  const pCanvas = el.photoMaskCanvas;
  pCanvas.addEventListener('pointerdown', (e) => {
    if (!state.sourceCanvas || state.inferMode === 'direct') return;
    const pt = canvasEventToNorm(pCanvas, e.clientX, e.clientY);
    pushPhotoUndo();
    state.isPhotoPainting = true;
    state.lastPhotoPaintPt = pt;
    pCanvas.setPointerCapture(e.pointerId);
    const val = state.photoBrushTool === 'cut' ? 0 : 1;
    paintMaskBrushAt(state.photoManualOverride, pt.u, pt.v, state.photoBrushSize, val);
    applyPhotoManualOverrides();
    renderPhotoMaskView();
    updatePreview();
  });
  pCanvas.addEventListener('pointermove', (e) => {
    if (!state.isPhotoPainting || !state.sourceCanvas) return;
    const pt = canvasEventToNorm(pCanvas, e.clientX, e.clientY);
    const val = state.photoBrushTool === 'cut' ? 0 : 1;
    paintMaskSegment(state.photoManualOverride, state.lastPhotoPaintPt, pt, state.photoBrushSize, val);
    state.lastPhotoPaintPt = pt;
    applyPhotoManualOverrides();
    renderPhotoMaskView();
    updatePreview();
  });
  const endPhotoPaint = () => {
    state.isPhotoPainting = false;
    state.lastPhotoPaintPt = null;
  };
  pCanvas.addEventListener('pointerup', endPhotoPaint);
  pCanvas.addEventListener('pointercancel', endPhotoPaint);

  const qCanvas = el.quadCanvas;
  qCanvas.addEventListener('pointerdown', (e) => {
    if (!state.sourceCanvas) return;
    const rect = qCanvas.getBoundingClientRect();
    const cx = ((e.clientX - rect.left) / rect.width) * qCanvas.width;
    const cy = ((e.clientY - rect.top) / rect.height) * qCanvas.height;

    const src = state.sourceCanvas;
    const box = getLetterboxTransform(qCanvas.width, qCanvas.height, src.width, src.height);

    let bestIdx = -1;
    let bestDist = 36;
    state.quadNorm.forEach((p, idx) => {
      const hx = box.ox + p.x * box.drawW;
      const hy = box.oy + p.y * box.drawH;
      const d = Math.hypot(cx - hx, cy - hy);
      if (d < bestDist) {
        bestDist = d;
        bestIdx = idx;
      }
    });

    if (bestIdx !== -1) {
      state.draggingHandle = bestIdx;
      qCanvas.setPointerCapture(e.pointerId);
      renderQuadEditor();
    }
  });

  qCanvas.addEventListener('pointermove', (e) => {
    if (state.draggingHandle === -1 || !state.sourceCanvas) return;
    const rect = qCanvas.getBoundingClientRect();
    const cx = ((e.clientX - rect.left) / rect.width) * qCanvas.width;
    const cy = ((e.clientY - rect.top) / rect.height) * qCanvas.height;
    const src = state.sourceCanvas;
    const box = getLetterboxTransform(qCanvas.width, qCanvas.height, src.width, src.height);

    const nx = Math.min(1, Math.max(0, (cx - box.ox) / box.drawW));
    const ny = Math.min(1, Math.max(0, (cy - box.oy) / box.drawH));
    state.quadNorm[state.draggingHandle] = { x: nx, y: ny };
    renderQuadEditor();
    schedulePhotoInference();
  });

  const endQuadDrag = () => {
    if (state.draggingHandle !== -1) {
      state.draggingHandle = -1;
      renderQuadEditor();
      runPhotoInference();
    }
  };
  qCanvas.addEventListener('pointerup', endQuadDrag);
  qCanvas.addEventListener('pointercancel', endQuadDrag);

  el.sliderBrightness.addEventListener('input', (e) => {
    state.brightness = Number(e.target.value);
    el.valBrightness.textContent = String(state.brightness);
    schedulePhotoInference();
  });
  el.sliderContrast.addEventListener('input', (e) => {
    state.contrast = Number(e.target.value) / 100;
    el.valContrast.textContent = state.contrast.toFixed(1);
    schedulePhotoInference();
  });
  el.sliderSensitivity.addEventListener('input', (e) => {
    state.sensitivity = Number(e.target.value);
    el.valSensitivity.textContent = String(state.sensitivity);
    schedulePhotoInference();
  });
  document.querySelectorAll('input[name="inferMode"]').forEach((radio) => {
    radio.addEventListener('change', (e) => {
      state.inferMode = e.target.value;
      runPhotoInference();
    });
  });

  el.btnFlipKeepCut?.addEventListener('click', () => {
    const cur = state.inferMode === 'smart' ? state.resolvedInferMode : state.inferMode;
    const next = cur === 'hatch-keep' ? 'hatch-cut' : 'hatch-keep';
    state.inferMode = next;
    const radio = document.querySelector(`input[name="inferMode"][value="${next}"]`);
    if (radio) radio.checked = true;
    runPhotoInference();
  });

  const setDrawTool = (tool) => {
    state.drawTool = tool;
    state.polyPoints = [];
    el.toolCutBrush.classList.toggle('active', tool === 'cut');
    el.toolPolyCut.classList.toggle('active', tool === 'poly');
    el.toolRestoreBrush.classList.toggle('active', tool === 'restore');
    el.polyHint.classList.toggle('hidden', tool !== 'poly');
    renderDrawView();
  };

  const setDrawStartMode = (mode) => {
    pushDrawUndo();
    state.drawStartMode = mode;
    state.polyPoints = [];
    el.btnStartBlank?.classList.toggle('active', mode === 'blank');
    el.btnStartFull?.classList.toggle('active', mode === 'full');
    state.drawDomainMask =
      mode === 'blank'
        ? createEmptyDomainMask(DOMAIN_SIZE)
        : createCleanDomainMask(state.foldId, DOMAIN_SIZE);
    setDrawTool(mode === 'blank' ? 'restore' : 'cut');
    updatePreview();
  };

  const setBrushShape = (shape) => {
    state.drawBrushShape = shape;
    el.btnShapeRound?.classList.toggle('active', shape === 'round');
    el.btnShapeCalligraphy?.classList.toggle('active', shape === 'calligraphy');
  };

  el.btnStartBlank?.addEventListener('click', () => setDrawStartMode('blank'));
  el.btnStartFull?.addEventListener('click', () => setDrawStartMode('full'));
  el.btnShapeRound?.addEventListener('click', () => setBrushShape('round'));
  el.btnShapeCalligraphy?.addEventListener('click', () => setBrushShape('calligraphy'));

  el.toolCutBrush.addEventListener('click', () => setDrawTool('cut'));
  el.toolPolyCut.addEventListener('click', () => setDrawTool('poly'));
  el.toolRestoreBrush.addEventListener('click', () => setDrawTool('restore'));
  el.btnUndoDraw.addEventListener('click', undoDraw);
  el.btnResetDraw.addEventListener('click', () => {
    pushDrawUndo();
    state.polyPoints = [];
    state.drawDomainMask =
      state.drawStartMode === 'blank'
        ? createEmptyDomainMask(DOMAIN_SIZE)
        : createCleanDomainMask(state.foldId, DOMAIN_SIZE);
    renderDrawView();
    updatePreview();
  });

  el.btnFinishPoly.addEventListener('click', () => applyPolygonCut(state.polyPoints));
  el.btnCancelPoly.addEventListener('click', () => {
    state.polyPoints = [];
    renderDrawView();
  });

  const dCanvas = el.drawCanvas;
  dCanvas.addEventListener('pointerdown', (e) => {
    const pt = canvasEventToNorm(dCanvas, e.clientX, e.clientY);
    if (state.drawTool === 'poly') {
      state.polyPoints.push(pt);
      renderDrawView();
      return;
    }

    pushDrawUndo();
    state.isDrawing = true;
    state.lastDrawPt = pt;
    state.lastDrawTime = performance.now();
    state.lastBrushDir = null;
    state.lastStrokeSpeed = 0;
    dCanvas.setPointerCapture(e.pointerId);

    const val = state.drawTool === 'cut' ? 0 : 1;
    const baseRad = getBaseBrushRadiusPx(state.brushSize);
    const startRad =
      state.drawBrushShape === 'calligraphy'
        ? computeBrushRadius(baseRad * 0.9, {
            shape: 'calligraphy',
            speedNorm: 0.25,
            pressure: e.pressure,
            pointerType: e.pointerType,
          })
        : baseRad;
    state.strokeRadius = startRad;

    stampBrushDab(
      state.drawDomainMask,
      state.foldId,
      DOMAIN_SIZE,
      pt.u,
      pt.v,
      startRad,
      val,
      state.drawBrushShape
    );
    renderDrawView();
    updatePreview();
  });

  dCanvas.addEventListener('pointermove', (e) => {
    if (!state.isDrawing || state.drawTool === 'poly') return;
    const pt = canvasEventToNorm(dCanvas, e.clientX, e.clientY);
    const now = performance.now();
    const dtSec = Math.max(0.006, (now - state.lastDrawTime) / 1000);
    const dist = Math.hypot(pt.u - state.lastDrawPt.u, pt.v - state.lastDrawPt.v);
    const speedNorm = dist / dtSec;

    if (dist > 0.002) {
      state.lastBrushDir = { dx: (pt.u - state.lastDrawPt.u) / dist, dy: (pt.v - state.lastDrawPt.v) / dist };
    }
    state.lastStrokeSpeed = speedNorm;

    const val = state.drawTool === 'cut' ? 0 : 1;
    const baseRad = getBaseBrushRadiusPx(state.brushSize);
    const targetRad = computeBrushRadius(baseRad, {
      shape: state.drawBrushShape,
      speedNorm,
      pressure: e.pressure,
      pointerType: e.pointerType,
    });
    const nextRad =
      state.drawBrushShape === 'calligraphy'
        ? state.strokeRadius * 0.62 + targetRad * 0.38
        : baseRad;

    paintBrushStrokeSegment(
      state.drawDomainMask,
      state.foldId,
      DOMAIN_SIZE,
      state.lastDrawPt,
      pt,
      state.strokeRadius,
      nextRad,
      val,
      state.drawBrushShape
    );

    state.strokeRadius = nextRad;
    state.lastDrawPt = pt;
    state.lastDrawTime = now;
    renderDrawView();
    updatePreview();
  });

  const endDraw = () => {
    if (
      state.isDrawing &&
      state.drawBrushShape === 'calligraphy' &&
      state.lastDrawPt &&
      state.lastBrushDir &&
      state.lastStrokeSpeed > 0.35
    ) {
      const val = state.drawTool === 'cut' ? 0 : 1;
      const tailLen = Math.min(0.028, 0.012 + state.lastStrokeSpeed * 0.01);
      const tailPt = {
        u: Math.min(1, Math.max(0, state.lastDrawPt.u + state.lastBrushDir.dx * tailLen)),
        v: Math.min(1, Math.max(0, state.lastDrawPt.v + state.lastBrushDir.dy * tailLen)),
      };
      const tipRad = Math.max(1.2, state.strokeRadius * 0.28);
      paintBrushStrokeSegment(
        state.drawDomainMask,
        state.foldId,
        DOMAIN_SIZE,
        state.lastDrawPt,
        tailPt,
        state.strokeRadius * 0.72,
        tipRad,
        val,
        'calligraphy'
      );
      renderDrawView();
      updatePreview();
    }
    state.isDrawing = false;
    state.lastDrawPt = null;
    state.lastBrushDir = null;
  };
  dCanvas.addEventListener('pointerup', endDraw);
  dCanvas.addEventListener('pointercancel', endDraw);
  dCanvas.addEventListener('dblclick', () => {
    if (state.drawTool === 'poly' && state.polyPoints.length >= 3) {
      applyPolygonCut(state.polyPoints);
    }
  });

  el.sliderBrushSize.addEventListener('input', (e) => {
    state.brushSize = Number(e.target.value);
    el.valBrushSize.textContent = String(state.brushSize);
  });

  el.btnSampleIntact.addEventListener('click', () => {
    pushDrawUndo();
    loadSampleSketch('intact', true);
  });
  el.btnSampleBroken.addEventListener('click', () => {
    pushDrawUndo();
    loadSampleSketch('broken', true);
  });

  el.chkShowAxes.addEventListener('change', (e) => {
    state.showFoldAxes = e.target.checked;
    updatePreview();
  });

  document.querySelectorAll('.swatch').forEach((btn) => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.swatch').forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
      state.themeKey = btn.dataset.theme;
      if (state.inputMode === 'draw') renderDrawView();
      else if (state.sourceCanvas) renderPhotoMaskView();
      updatePreview();
    });
  });

  el.btnExportPng.addEventListener('click', exportUnfoldedPng);
  el.btnExportCompare.addEventListener('click', exportComparisonPng);
  el.btnExportSvg.addEventListener('click', exportVectorSvg);
}

init();
