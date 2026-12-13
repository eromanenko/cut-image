// ============================================================
// Edge Enhance Modal Controller
// Interactive card preview with card switching, zoom/pan,
// Original/Result toggle, live boundary overlay, Eyedropper,
// and debounced Web Worker Content-Aware Fill.
// ============================================================

import { dom } from './dom.js';
import { state } from './state.js';
import { updateButtonStates } from './ui.js';
import { getRectCardCorners } from './rect-mode.js';
import { createWarper } from './warp.js';
import { prepareCardExport } from './export-utils.js';
import { prepareExportSource } from './lighting.js';
import { showToast } from '../dialogs.js';
import {
    DEFAULT_EDGE_ENHANCE,
    isEdgeEnhanceActive,
    applyEdgeEnhance,
    applySolidEdgeEnhanceToImageData,
    sampleAccentColor,
    drawEdgeEnhanceBoundary,
    rgbToHex,
} from './edge-enhance.js';

let isInitialized = false;
let isOpen = false;
let isRectMode = false;
let modalCards = []; // [{ idx, rawPts }]
let currentCardIdx = 0;

let preparedSource = null;
let warper = null;
let origCanvas = null;
let resultCanvas = null;
let resultStale = true;
let sampledAccentHex = '#000000';

let draft = { ...DEFAULT_EDGE_ENHANCE };
let viewMode = 'result'; // 'original' | 'result'
let zoomMode = 'fit';    // 'fit' | 'custom'
let scale = 1;
let panX = 0;
let panY = 0;

let renderToken = 0;
let debounceTimer = null;
let boundaryFlashTimer = null;
let showBoundaryOverride = false;
let isComputingCaf = false;

let resizeObserver = null;

// Drag / Eyedropper pointer state
let isPointerDown = false;
let dragMoved = false;
let dragStartX = 0;
let dragStartY = 0;
let dragStartPanX = 0;
let dragStartPanY = 0;

function isModalOpen() {
    return isOpen && dom.edgeEnhanceModal && !dom.edgeEnhanceModal.classList.contains('is-hidden');
}

function disposeWarper() {
    if (warper) {
        warper.dispose();
        warper = null;
    }
    preparedSource = null;
    origCanvas = null;
    resultCanvas = null;
}

function setLoading(loading) {
    isComputingCaf = loading;
    if (dom.eeLoading) {
        dom.eeLoading.classList.toggle('is-hidden', !loading);
    }
}

function updateZoomButtons() {
    if (dom.eeZoomFit) dom.eeZoomFit.classList.toggle('active', zoomMode === 'fit');
    if (dom.eeZoom100) dom.eeZoom100.classList.toggle('active', zoomMode === 'custom' && Math.abs(scale - 1) < 0.01);
    if (dom.eeZoom200) dom.eeZoom200.classList.toggle('active', zoomMode === 'custom' && Math.abs(scale - 2) < 0.01);
    if (dom.eeZoomLabel) dom.eeZoomLabel.textContent = `${Math.round(scale * 100)}%`;
}

function fitZoom() {
    if (!origCanvas || !dom.eeViewport) return;
    const vw = dom.eeViewport.clientWidth || 640;
    const vh = dom.eeViewport.clientHeight || 420;
    const pad = 20;
    const availW = Math.max(40, vw - pad * 2);
    const availH = Math.max(40, vh - pad * 2);
    scale = Math.max(0.05, Math.min(availW / origCanvas.width, availH / origCanvas.height, 4));
    panX = (vw - origCanvas.width * scale) / 2;
    panY = (vh - origCanvas.height * scale) / 2;
    zoomMode = 'fit';
    updateZoomButtons();
}

function setFixedZoom(newScale, anchorX = null, anchorY = null) {
    if (!origCanvas || !dom.eeViewport) return;
    const vw = dom.eeViewport.clientWidth || 640;
    const vh = dom.eeViewport.clientHeight || 420;
    const cx = anchorX !== null ? anchorX : vw / 2;
    const cy = anchorY !== null ? anchorY : vh / 2;

    const imgX = (cx - panX) / scale;
    const imgY = (cy - panY) / scale;
    scale = Math.max(0.1, Math.min(8, newScale));
    panX = cx - imgX * scale;
    panY = cy - imgY * scale;
    zoomMode = 'custom';
    updateZoomButtons();
    renderViewport();
}

function syncControls() {
    if (dom.eeFillEdges) dom.eeFillEdges.checked = !!draft.fillEdges;
    if (dom.eeEdgePx) {
        dom.eeEdgePx.value = String(draft.edgePx);
        dom.eeEdgePx.disabled = !draft.fillEdges;
    }
    if (dom.eeFillCorners) dom.eeFillCorners.checked = !!draft.fillCorners;
    if (dom.eeCornerPx) {
        dom.eeCornerPx.value = String(draft.cornerPx);
        dom.eeCornerPx.disabled = !draft.fillCorners;
    }
    if (dom.eeFillMode) dom.eeFillMode.value = draft.fillMode;

    if (dom.eeViewOriginal) dom.eeViewOriginal.classList.toggle('active', viewMode === 'original');
    if (dom.eeViewResult) dom.eeViewResult.classList.toggle('active', viewMode === 'result');

    const isEyedropper = draft.fillMode === 'eyedropper';
    if (dom.eeViewport) dom.eeViewport.classList.toggle('is-eyedropper', isEyedropper);
    if (dom.eeEyedropperHint) dom.eeEyedropperHint.classList.toggle('is-hidden', !isEyedropper);

    if (dom.eeColorSwatch) {
        if (draft.fillMode === 'content-aware') {
            dom.eeColorSwatch.classList.add('is-hidden');
        } else {
            dom.eeColorSwatch.classList.remove('is-hidden');
            let hex = '#000000';
            if (draft.fillMode === 'white') hex = '#ffffff';
            else if (draft.fillMode === 'accent') hex = sampledAccentHex;
            else if (draft.fillMode === 'eyedropper') hex = draft.eyedropperColor || sampledAccentHex;
            dom.eeColorSwatch.style.backgroundColor = hex;
            dom.eeColorSwatch.title = `Active fill color: ${hex.toUpperCase()}`;
        }
    }

    if (dom.eeCardCounter) {
        dom.eeCardCounter.textContent = `Card ${currentCardIdx + 1} / ${modalCards.length}`;
    }
    const multi = modalCards.length > 1;
    if (dom.eePrevCardBtn) dom.eePrevCardBtn.disabled = !multi;
    if (dom.eeNextCardBtn) dom.eeNextCardBtn.disabled = !multi;

    updateZoomButtons();
}

function renderViewport() {
    if (!isModalOpen() || !dom.eeCanvas || !dom.eeViewport || !origCanvas) return;

    const vw = dom.eeViewport.clientWidth;
    const vh = dom.eeViewport.clientHeight;
    if (vw <= 0 || vh <= 0) return;

    const dpr = window.devicePixelRatio || 1;
    const bw = Math.round(vw * dpr);
    const bh = Math.round(vh * dpr);
    if (dom.eeCanvas.width !== bw || dom.eeCanvas.height !== bh) {
        dom.eeCanvas.width = bw;
        dom.eeCanvas.height = bh;
    }

    const ctx = dom.eeCanvas.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, vw, vh);

    const activeCanvas = (viewMode === 'result' && resultCanvas) ? resultCanvas : origCanvas;
    ctx.imageSmoothingEnabled = scale < 1.5;
    ctx.drawImage(
        activeCanvas,
        panX,
        panY,
        origCanvas.width * scale,
        origCanvas.height * scale
    );

    const showBoundary = isEdgeEnhanceActive(draft) && (
        viewMode === 'original' || showBoundaryOverride || isComputingCaf
    );
    if (showBoundary) {
        ctx.save();
        ctx.translate(panX, panY);
        ctx.scale(scale, scale);
        drawEdgeEnhanceBoundary(ctx, origCanvas.width, origCanvas.height, draft, scale);
        ctx.restore();
    }
}

function flashBoundaryOverlay() {
    clearTimeout(boundaryFlashTimer);
    showBoundaryOverride = true;
    boundaryFlashTimer = setTimeout(() => {
        showBoundaryOverride = false;
        renderViewport();
    }, 850);
}

function cloneCanvas(src) {
    const c = document.createElement('canvas');
    c.width = src.width;
    c.height = src.height;
    c.getContext('2d', { willReadFrequently: true }).drawImage(src, 0, 0);
    return c;
}

function refreshAccentSample() {
    if (!origCanvas) return;
    const ctx = origCanvas.getContext('2d', { willReadFrequently: true });
    const imgData = ctx.getImageData(0, 0, origCanvas.width, origCanvas.height);
    sampledAccentHex = sampleAccentColor(imgData, draft).hex;
}

function schedulePreviewUpdate(immediate = false) {
    if (!isModalOpen() || !origCanvas) return;

    clearTimeout(debounceTimer);
    const token = ++renderToken;

    if (!isEdgeEnhanceActive(draft)) {
        resultCanvas = origCanvas;
        resultStale = false;
        setLoading(false);
        syncControls();
        renderViewport();
        return;
    }

    if (draft.fillMode !== 'content-aware') {
        const copy = cloneCanvas(origCanvas);
        const ctx = copy.getContext('2d', { willReadFrequently: true });
        const imgData = ctx.getImageData(0, 0, copy.width, copy.height);
        const res = applySolidEdgeEnhanceToImageData(imgData, draft);
        ctx.putImageData(imgData, 0, 0);
        if (draft.fillMode === 'accent' && res.colorHex) {
            sampledAccentHex = res.colorHex;
        }
        resultCanvas = copy;
        resultStale = false;
        setLoading(false);
        syncControls();
        renderViewport();
        return;
    }

    // Content-aware fill mode
    if (viewMode === 'original') {
        resultStale = true;
        setLoading(false);
        renderViewport();
        return;
    }

    setLoading(true);
    renderViewport();

    const runCaf = async () => {
        try {
            const copy = cloneCanvas(origCanvas);
            await applyEdgeEnhance(copy, draft);
            if (token !== renderToken || !isModalOpen()) return;
            resultCanvas = copy;
            resultStale = false;
            setLoading(false);
            renderViewport();
        } catch (err) {
            if (token !== renderToken || !isModalOpen()) return;
            console.error('Edge Enhance preview error:', err);
            setLoading(false);
            showToast('Content-aware preview failed.');
            renderViewport();
        }
    };

    if (immediate) {
        runCaf();
    } else {
        debounceTimer = setTimeout(runCaf, 350);
    }
}

function loadCurrentCard(resetZoom = true) {
    if (!warper || !modalCards[currentCardIdx]) return;
    const item = modalCards[currentCardIdx];
    const { pts, outW, outH } = prepareCardExport(item.rawPts, {
        isRect: isRectMode,
        rectWidth: state.rectWidth,
        rectHeight: state.rectHeight,
        orientation: dom.exportOrientationSelect ? dom.exportOrientationSelect.value : 'auto',
    });

    origCanvas = warper.warp(pts, outW, outH);
    if (preparedSource && preparedSource.applyPostCard) {
        preparedSource.applyPostCard(origCanvas);
    }

    resultCanvas = null;
    resultStale = true;
    refreshAccentSample();
    if (resetZoom) fitZoom();
    syncControls();
    schedulePreviewUpdate(true);
}

function stepCard(delta) {
    if (modalCards.length <= 1) return;
    currentCardIdx = (currentCardIdx + delta + modalCards.length) % modalCards.length;
    loadCurrentCard(false);
}

function closeModal(applyChanges) {
    if (!isOpen) return;
    clearTimeout(debounceTimer);
    clearTimeout(boundaryFlashTimer);
    renderToken++;
    showBoundaryOverride = false;
    setLoading(false);

    if (applyChanges) {
        state.edgeEnhance = {
            fillEdges: !!draft.fillEdges,
            edgePx: Math.max(0, Math.round(Number(draft.edgePx) || 0)),
            fillCorners: !!draft.fillCorners,
            cornerPx: Math.max(0, Math.round(Number(draft.cornerPx) || 0)),
            fillMode: draft.fillMode || 'content-aware',
            eyedropperColor: draft.eyedropperColor || null,
        };
    }

    isOpen = false;
    if (dom.edgeEnhanceModal) dom.edgeEnhanceModal.classList.add('is-hidden');
    disposeWarper();
    updateButtonStates();
    if (dom.canvas) dom.canvas.focus({ preventScroll: true });
}

function readNumInput(input, fallback, min, max) {
    const val = parseInt(input.value, 10);
    if (!Number.isFinite(val)) return fallback;
    return Math.max(min, Math.min(max, val));
}

export function initEdgeEnhanceModal() {
    if (isInitialized || !dom.edgeEnhanceModal) return;
    isInitialized = true;

    dom.eePrevCardBtn?.addEventListener('click', () => stepCard(-1));
    dom.eeNextCardBtn?.addEventListener('click', () => stepCard(1));
    dom.eeCancelX?.addEventListener('click', () => closeModal(false));
    dom.eeCancelBtn?.addEventListener('click', () => closeModal(false));
    dom.eeApplyBtn?.addEventListener('click', () => closeModal(true));

    dom.eeResetBtn?.addEventListener('click', () => {
        draft = { ...DEFAULT_EDGE_ENHANCE };
        syncControls();
        schedulePreviewUpdate(true);
    });

    dom.eeFillEdges?.addEventListener('change', () => {
        draft.fillEdges = dom.eeFillEdges.checked;
        if (draft.fillEdges && (!draft.edgePx || draft.edgePx <= 0)) {
            draft.edgePx = DEFAULT_EDGE_ENHANCE.edgePx;
        }
        refreshAccentSample();
        flashBoundaryOverlay();
        syncControls();
        if (draft.fillEdges && dom.eeEdgePx) {
            dom.eeEdgePx.focus();
            dom.eeEdgePx.select();
        }
        schedulePreviewUpdate(false);
    });

    dom.eeEdgePx?.addEventListener('input', () => {
        draft.edgePx = readNumInput(dom.eeEdgePx, 0, 0, 100);
        refreshAccentSample();
        flashBoundaryOverlay();
        schedulePreviewUpdate(false);
    });

    dom.eeFillCorners?.addEventListener('change', () => {
        draft.fillCorners = dom.eeFillCorners.checked;
        if (draft.fillCorners && (!draft.cornerPx || draft.cornerPx <= 0)) {
            draft.cornerPx = DEFAULT_EDGE_ENHANCE.cornerPx;
        }
        refreshAccentSample();
        flashBoundaryOverlay();
        syncControls();
        if (draft.fillCorners && dom.eeCornerPx) {
            dom.eeCornerPx.focus();
            dom.eeCornerPx.select();
        }
        schedulePreviewUpdate(false);
    });

    dom.eeCornerPx?.addEventListener('input', () => {
        draft.cornerPx = readNumInput(dom.eeCornerPx, 0, 0, 300);
        refreshAccentSample();
        flashBoundaryOverlay();
        schedulePreviewUpdate(false);
    });

    dom.eeFillMode?.addEventListener('change', () => {
        draft.fillMode = dom.eeFillMode.value;
        if (draft.fillMode === 'eyedropper' && !draft.eyedropperColor) {
            draft.eyedropperColor = sampledAccentHex;
        }
        syncControls();
        schedulePreviewUpdate(true);
    });

    dom.eeViewOriginal?.addEventListener('click', () => {
        if (viewMode === 'original') return;
        viewMode = 'original';
        syncControls();
        renderViewport();
    });

    dom.eeViewResult?.addEventListener('click', () => {
        if (viewMode === 'result') return;
        viewMode = 'result';
        syncControls();
        if (resultStale) {
            schedulePreviewUpdate(true);
        } else {
            renderViewport();
        }
    });

    dom.eeZoomFit?.addEventListener('click', () => {
        fitZoom();
        renderViewport();
    });
    dom.eeZoom100?.addEventListener('click', () => setFixedZoom(1));
    dom.eeZoom200?.addEventListener('click', () => setFixedZoom(2));

    if (dom.eeViewport) {
        dom.eeViewport.addEventListener('wheel', (e) => {
            if (!isModalOpen() || !origCanvas) return;
            e.preventDefault();
            const rect = dom.eeViewport.getBoundingClientRect();
            const mx = e.clientX - rect.left;
            const my = e.clientY - rect.top;
            const factor = e.deltaY < 0 ? 1.15 : 1 / 1.15;
            setFixedZoom(scale * factor, mx, my);
        }, { passive: false });

        dom.eeViewport.addEventListener('pointerdown', (e) => {
            if (!isModalOpen() || e.button !== 0 || !origCanvas) return;
            isPointerDown = true;
            dragMoved = false;
            dragStartX = e.clientX;
            dragStartY = e.clientY;
            dragStartPanX = panX;
            dragStartPanY = panY;
            dom.eeViewport.setPointerCapture(e.pointerId);
        });

        dom.eeViewport.addEventListener('pointermove', (e) => {
            if (!isPointerDown || !isModalOpen()) return;
            const dx = e.clientX - dragStartX;
            const dy = e.clientY - dragStartY;
            if (!dragMoved && Math.hypot(dx, dy) >= 5) {
                dragMoved = true;
                dom.eeViewport.classList.add('is-dragging');
            }
            if (dragMoved) {
                panX = dragStartPanX + dx;
                panY = dragStartPanY + dy;
                renderViewport();
            }
        });

        const endPointer = (e) => {
            if (!isPointerDown) return;
            isPointerDown = false;
            dom.eeViewport.classList.remove('is-dragging');
            if (!dragMoved && draft.fillMode === 'eyedropper' && origCanvas) {
                const rect = dom.eeViewport.getBoundingClientRect();
                const ix = Math.floor((e.clientX - rect.left - panX) / scale);
                const iy = Math.floor((e.clientY - rect.top - panY) / scale);
                if (ix >= 0 && ix < origCanvas.width && iy >= 0 && iy < origCanvas.height) {
                    const p = origCanvas.getContext('2d', { willReadFrequently: true })
                        .getImageData(ix, iy, 1, 1).data;
                    draft.eyedropperColor = rgbToHex(p[0], p[1], p[2]);
                    if (viewMode === 'original') {
                        viewMode = 'result';
                    }
                    syncControls();
                    schedulePreviewUpdate(true);
                }
            }
        };

        dom.eeViewport.addEventListener('pointerup', endPointer);
        dom.eeViewport.addEventListener('pointercancel', endPointer);

        if (typeof ResizeObserver !== 'undefined') {
            resizeObserver = new ResizeObserver(() => {
                if (!isModalOpen() || !origCanvas) return;
                if (zoomMode === 'fit') fitZoom();
                renderViewport();
            });
            resizeObserver.observe(dom.eeViewport);
        }
    }

    window.addEventListener('keydown', (e) => {
        if (!isModalOpen()) return;
        if (e.key === 'Escape') {
            e.preventDefault();
            e.stopImmediatePropagation();
            closeModal(false);
            return;
        }
        const tag = document.activeElement?.tagName;
        if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA') return;
        if (e.key === 'ArrowLeft') {
            e.preventDefault();
            e.stopImmediatePropagation();
            stepCard(-1);
        } else if (e.key === 'ArrowRight') {
            e.preventDefault();
            e.stopImmediatePropagation();
            stepCard(1);
        }
    });
}

export function openEdgeEnhanceModal() {
    if (!state.isImageLoaded || !dom.edgeEnhanceModal) return;

    isRectMode = state.editMode === 'rect';
    modalCards = [];
    currentCardIdx = 0;

    if (isRectMode) {
        if (state.rectWidth <= 0 || state.rectHeight <= 0) return;
        modalCards = state.rectCards.map((c, idx) => ({
            idx,
            rawPts: getRectCardCorners(c),
        }));
        currentCardIdx = modalCards.findIndex(c => c.idx === state.selectedRectCardIndex);
    } else {
        const selCard = state.selectedPoint
            ? state.detectedCards.find(c => c.includes(state.selectedPoint))
            : null;
        if (!selCard || selCard.length !== 4) return;
        modalCards = state.detectedCards
            .map((c, idx) => ({ idx, rawPts: c }))
            .filter(c => c.rawPts && c.rawPts.length === 4);
        currentCardIdx = modalCards.findIndex(c => c.rawPts === selCard);
    }

    if (modalCards.length === 0 || currentCardIdx < 0) return;

    initEdgeEnhanceModal();

    const normalizeLighting = !!(dom.normalizeLightingCheckbox && dom.normalizeLightingCheckbox.checked);
    const autoWhiteBalance = !!(dom.autoWhiteBalanceCheckbox && dom.autoWhiteBalanceCheckbox.checked);
    const allPolys = isRectMode
        ? state.rectCards.map(c => getRectCardCorners(c))
        : state.detectedCards;

    disposeWarper();
    preparedSource = prepareExportSource(dom.sourceCanvas, allPolys, {
        normalizeLighting,
        autoWhiteBalance,
        onWarn: (msg) => showToast(msg),
    });
    warper = createWarper(preparedSource.canvas);

    draft = { ...DEFAULT_EDGE_ENHANCE, ...state.edgeEnhance };
    viewMode = 'result';
    zoomMode = 'fit';
    isOpen = true;
    dom.edgeEnhanceModal.classList.remove('is-hidden');
    if (!dom.edgeEnhanceModal.hasAttribute('tabindex')) {
        dom.edgeEnhanceModal.setAttribute('tabindex', '-1');
    }
    dom.edgeEnhanceModal.focus({ preventScroll: true });

    // Load after flex layout settles so viewport dimensions are accurate
    requestAnimationFrame(() => {
        if (!isModalOpen()) return;
        loadCurrentCard(true);
    });
}
