import { dom, getTargetSizes } from './dom.js';
import { state } from './state.js';
import { redraw } from './renderer.js';
import { showAlert, showConfirm } from '../dialogs.js';
import { isEdgeEnhanceActive, formatEdgeEnhanceSummary } from './edge-enhance.js';
import {
    syncLayoutPairs,
    autoPairLayouts,
    unpairLayouts,
    moveLayoutPairSlot,
    getRowCardRanges,
    getRecordCardCount,
} from './layout-pairing.js';

export function updateButtonStates() {
    const isRect = state.editMode === 'rect';

    dom.processButton.disabled = !state.isImageLoaded || (state.detectionEngine !== 'ai' && !state.isCvReady);

    if (dom.saveCoordsButton) {
        dom.saveCoordsButton.disabled = Object.keys(state.coordsDatabase || {}).length === 0 && !state.isImageLoaded;
    }

    if (dom.drawShapeBtn) {
        dom.drawShapeBtn.disabled = !state.isImageLoaded;
    }

    if (dom.rectMeasureWBtn) {
        dom.rectMeasureWBtn.disabled = !state.isImageLoaded;
        dom.rectMeasureWBtn.classList.toggle('active', state.rectMeasureAxis === 'w');
    }
    if (dom.rectMeasureHBtn) {
        dom.rectMeasureHBtn.disabled = !state.isImageLoaded;
        dom.rectMeasureHBtn.classList.toggle('active', state.rectMeasureAxis === 'h');
    }

    if (dom.undoBtn || dom.redoBtn) {
        const bucket = state.history && state.history[state.editMode];
        const undoStack = bucket ? bucket.undo : [];
        const redoStack = bucket ? bucket.redo : [];
        if (dom.undoBtn) {
            const canUndo = state.isImageLoaded && undoStack.length > 0;
            dom.undoBtn.disabled = !canUndo;
            const lastUndo = canUndo ? undoStack[undoStack.length - 1] : null;
            dom.undoBtn.title = lastUndo ? `Undo: ${lastUndo.label} (Ctrl+Z)` : 'Undo (Ctrl+Z)';
        }
        if (dom.redoBtn) {
            const canRedo = state.isImageLoaded && redoStack.length > 0;
            dom.redoBtn.disabled = !canRedo;
            const lastRedo = canRedo ? redoStack[redoStack.length - 1] : null;
            dom.redoBtn.title = lastRedo ? `Redo: ${lastRedo.label} (Ctrl+Y)` : 'Redo (Ctrl+Y)';
        }
    }

    if (dom.viewCoordsCount) {
        let fileCount = 0;
        if (state.coordsDatabase) {
            for (const [key, record] of Object.entries(state.coordsDatabase)) {
                let count = 0;
                if (record.editMode === 'freeform') {
                    count = record.cards ? record.cards.length : 0;
                } else {
                    count = record.rectCards ? record.rectCards.length : 0;
                }
                if (count > 0) fileCount++;
            }
        }
        dom.viewCoordsCount.textContent = fileCount.toString();
    }

    if (isRect) {
        dom.downloadButton.disabled = state.rectCards.length === 0;
        dom.downloadButton.textContent = state.rectCards.length > 0
            ? `Download ${state.rectCards.length} card${state.rectCards.length !== 1 ? 's' : ''}`
            : 'Download';
        const getSizeBtns = document.querySelectorAll('.ceGetSizeBtn');
        getSizeBtns.forEach(btn => btn.disabled = true);
    } else {
        dom.downloadButton.disabled = state.detectedCards.length === 0;
        dom.downloadButton.textContent = state.detectedCards.length > 0
            ? `Download ${state.detectedCards.length} card${state.detectedCards.length !== 1 ? 's' : ''}`
            : 'Download';
        const getSizeBtns = document.querySelectorAll('.ceGetSizeBtn');
        const disableGetSize = state.detectedCards.length === 0;
        getSizeBtns.forEach(btn => btn.disabled = disableGetSize);
    }

    if (dom.deleteSelectedBtn) {
        const hasSelected = state.freeformCards.some(c => c.selected);
        dom.deleteSelectedBtn.disabled = !hasSelected;
    }

    if (dom.edgeEnhanceBtn) {
        let hasSelectedCard = false;
        if (state.isImageLoaded) {
            if (isRect) {
                hasSelectedCard = state.selectedRectCardIndex >= 0
                    && state.selectedRectCardIndex < state.rectCards.length
                    && state.rectWidth > 0
                    && state.rectHeight > 0;
            } else {
                const selCard = state.selectedPoint
                    ? state.detectedCards.find(c => c.includes(state.selectedPoint))
                    : null;
                hasSelectedCard = !!(selCard && selCard.length === 4);
            }
        }
        const eeActive = isEdgeEnhanceActive(state.edgeEnhance);
        dom.edgeEnhanceBtn.disabled = !hasSelectedCard;
        dom.edgeEnhanceBtn.classList.toggle('is-active', eeActive);
        if (!hasSelectedCard) {
            dom.edgeEnhanceBtn.title = eeActive
                ? `Set edge enhance — active: ${formatEdgeEnhanceSummary(state.edgeEnhance)} (select a card to edit)`
                : 'Set edge enhance (select a card first)';
        } else {
            dom.edgeEnhanceBtn.title = eeActive
                ? `Set edge enhance — active: ${formatEdgeEnhanceSummary(state.edgeEnhance)}`
                : 'Set edge enhance';
        }
    }

    updateSettingsSummary();
}

const SETTINGS_KEY = 'ce_user_settings';
const DEFAULT_SETTINGS = {
    shareData: false,
    detectionEngine: 'ai',
    refineCorners: true,
    lineColor: '#007bff',
    lineOpacity: '0.50',
    exportFormat: 'png',
    exportQuality: '90',
    exportOrientation: 'auto',
    includeIni: false,
    showMinimap: true,
    showZoom: true,
    zoomAutoContrastLines: false,
    showDimensions: true,
    normalizeLighting: false,
    autoWhiteBalance: false
};

export function isIniEnabled() {
    return !!(dom.includeIniCheckbox && dom.includeIniCheckbox.checked);
}

export function loadSettingsFromStorage() {
    const saved = localStorage.getItem(SETTINGS_KEY);
    if (saved) {
        try {
            const data = JSON.parse(saved);
            if (dom.shareDataCheckbox) dom.shareDataCheckbox.checked = data.shareData !== false;
            if (data.detectionEngine && dom.detectionEngineSelect) {
                dom.detectionEngineSelect.value = data.detectionEngine;
                state.detectionEngine = data.detectionEngine;
            }
            if (dom.refineCornersCheckbox) {
                dom.refineCornersCheckbox.checked = data.refineCorners !== false;
            }
            if (dom.lineColor && data.lineColor) dom.lineColor.value = data.lineColor;
            if (dom.lineOpacity && data.lineOpacity) {
                dom.lineOpacity.value = data.lineOpacity;
                if (dom.lineOpacityVal) dom.lineOpacityVal.textContent = data.lineOpacity;
            }
            if (data.exportFormat) {
                if (data.exportFormat === 'jpg' && dom.exportFormatJpg) dom.exportFormatJpg.checked = true;
                else if (dom.exportFormatPng) dom.exportFormatPng.checked = true;
                if (dom.exportQualityRow) dom.exportQualityRow.classList.toggle('is-hidden', data.exportFormat !== 'jpg');
            }
            if (data.exportQuality && dom.exportQualitySlider) {
                dom.exportQualitySlider.value = data.exportQuality;
                if (dom.exportQualityVal) dom.exportQualityVal.textContent = data.exportQuality + '%';
            }
            if (dom.exportOrientationSelect && (data.exportOrientation === 'auto' || data.exportOrientation === 'portrait' || data.exportOrientation === 'landscape')) {
                dom.exportOrientationSelect.value = data.exportOrientation;
            }
            if (dom.includeIniCheckbox) {
                dom.includeIniCheckbox.checked = data.includeIni === true;
            }
            if (dom.normalizeLightingCheckbox) {
                dom.normalizeLightingCheckbox.checked = data.normalizeLighting === true;
            }
            if (dom.autoWhiteBalanceCheckbox) {
                dom.autoWhiteBalanceCheckbox.checked = data.autoWhiteBalance === true;
            }
            if (data.showMinimap !== undefined && dom.minimapCheckbox) {
                dom.minimapCheckbox.checked = data.showMinimap;
            }
            if (data.showDimensions !== undefined) {
                state.showDimensions = data.showDimensions;
                if (dom.dimensionsCheckbox) dom.dimensionsCheckbox.checked = data.showDimensions;
            }
            if (data.showZoom !== undefined && dom.zoomCheckbox) {
                dom.zoomCheckbox.checked = data.showZoom;
            }
            if (data.zoomAutoContrastLines !== undefined) {
                state.zoomAutoContrastLines = data.zoomAutoContrastLines === true;
                if (dom.zoomAutoContrastCheckbox) dom.zoomAutoContrastCheckbox.checked = state.zoomAutoContrastLines;
            }
            if (dom.settingsResetBtn) dom.settingsResetBtn.classList.remove('is-hidden');
        } catch (e) {
            console.error("Error parsing settings", e);
        }
    } else {
        if (dom.settingsResetBtn) dom.settingsResetBtn.classList.add('is-hidden');
    }
}

export function saveSettingsToStorage() {
    if (!dom.shareDataCheckbox || !dom.lineColor || !dom.lineOpacity) return;

    const settings = {
        shareData: dom.shareDataCheckbox.checked,
        detectionEngine: dom.detectionEngineSelect ? dom.detectionEngineSelect.value : 'ai',
        refineCorners: dom.refineCornersCheckbox ? dom.refineCornersCheckbox.checked : true,
        lineColor: dom.lineColor.value,
        lineOpacity: dom.lineOpacity.value,
        exportFormat: dom.exportFormatJpg && dom.exportFormatJpg.checked ? 'jpg' : 'png',
        exportQuality: dom.exportQualitySlider ? dom.exportQualitySlider.value : '90',
        exportOrientation: dom.exportOrientationSelect ? dom.exportOrientationSelect.value : 'auto',
        includeIni: isIniEnabled(),
        showMinimap: dom.minimapCheckbox ? dom.minimapCheckbox.checked : true,
        showZoom: dom.zoomCheckbox ? dom.zoomCheckbox.checked : true,
        zoomAutoContrastLines: !!(dom.zoomAutoContrastCheckbox && dom.zoomAutoContrastCheckbox.checked),
        showDimensions: state.showDimensions,
        normalizeLighting: !!(dom.normalizeLightingCheckbox && dom.normalizeLightingCheckbox.checked),
        autoWhiteBalance: !!(dom.autoWhiteBalanceCheckbox && dom.autoWhiteBalanceCheckbox.checked)
    };

    if (dom.detectionEngineSelect) {
        state.detectionEngine = settings.detectionEngine;
    }
    state.zoomAutoContrastLines = settings.zoomAutoContrastLines;

    const isDefault = settings.shareData === DEFAULT_SETTINGS.shareData &&
        settings.detectionEngine === DEFAULT_SETTINGS.detectionEngine &&
        settings.refineCorners === DEFAULT_SETTINGS.refineCorners &&
        settings.lineColor === DEFAULT_SETTINGS.lineColor &&
        settings.lineOpacity === DEFAULT_SETTINGS.lineOpacity &&
        settings.exportFormat === DEFAULT_SETTINGS.exportFormat &&
        settings.exportQuality === DEFAULT_SETTINGS.exportQuality &&
        settings.exportOrientation === DEFAULT_SETTINGS.exportOrientation &&
        settings.includeIni === DEFAULT_SETTINGS.includeIni &&
        settings.showMinimap === DEFAULT_SETTINGS.showMinimap &&
        settings.showZoom === DEFAULT_SETTINGS.showZoom &&
        settings.zoomAutoContrastLines === DEFAULT_SETTINGS.zoomAutoContrastLines &&
        settings.showDimensions === DEFAULT_SETTINGS.showDimensions &&
        settings.normalizeLighting === DEFAULT_SETTINGS.normalizeLighting &&
        settings.autoWhiteBalance === DEFAULT_SETTINGS.autoWhiteBalance;

    if (!isDefault) {
        localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
        if (dom.settingsResetBtn) dom.settingsResetBtn.classList.remove('is-hidden');
    } else {
        localStorage.removeItem(SETTINGS_KEY);
        if (dom.settingsResetBtn) dom.settingsResetBtn.classList.add('is-hidden');
    }
}

export function resetSettingsToDefault() {
    localStorage.removeItem(SETTINGS_KEY);
    if (dom.shareDataCheckbox) dom.shareDataCheckbox.checked = DEFAULT_SETTINGS.shareData;
    if (dom.detectionEngineSelect) {
        dom.detectionEngineSelect.value = DEFAULT_SETTINGS.detectionEngine;
        state.detectionEngine = DEFAULT_SETTINGS.detectionEngine;
    }
    if (dom.refineCornersCheckbox) {
        dom.refineCornersCheckbox.checked = DEFAULT_SETTINGS.refineCorners;
    }
    if (dom.lineColor) dom.lineColor.value = DEFAULT_SETTINGS.lineColor;
    if (dom.lineOpacity) {
        dom.lineOpacity.value = DEFAULT_SETTINGS.lineOpacity;
        if (dom.lineOpacityVal) dom.lineOpacityVal.textContent = DEFAULT_SETTINGS.lineOpacity;
    }
    if (dom.exportFormatPng) {
        dom.exportFormatPng.checked = true;
        if (dom.exportQualityRow) dom.exportQualityRow.classList.add('is-hidden');
    }
    if (dom.exportQualitySlider) {
        dom.exportQualitySlider.value = DEFAULT_SETTINGS.exportQuality;
        if (dom.exportQualityVal) dom.exportQualityVal.textContent = DEFAULT_SETTINGS.exportQuality + '%';
    }
    if (dom.exportOrientationSelect) {
        dom.exportOrientationSelect.value = DEFAULT_SETTINGS.exportOrientation;
    }
    if (dom.includeIniCheckbox) {
        dom.includeIniCheckbox.checked = DEFAULT_SETTINGS.includeIni;
    }
    if (dom.normalizeLightingCheckbox) {
        dom.normalizeLightingCheckbox.checked = DEFAULT_SETTINGS.normalizeLighting;
    }
    if (dom.autoWhiteBalanceCheckbox) {
        dom.autoWhiteBalanceCheckbox.checked = DEFAULT_SETTINGS.autoWhiteBalance;
    }
    if (dom.minimapCheckbox) {
        dom.minimapCheckbox.checked = DEFAULT_SETTINGS.showMinimap;
    }
    state.showDimensions = DEFAULT_SETTINGS.showDimensions;
    if (dom.dimensionsCheckbox) dom.dimensionsCheckbox.checked = DEFAULT_SETTINGS.showDimensions;
    if (dom.zoomCheckbox) {
        dom.zoomCheckbox.checked = DEFAULT_SETTINGS.showZoom;
    }
    state.zoomAutoContrastLines = DEFAULT_SETTINGS.zoomAutoContrastLines;
    if (dom.zoomAutoContrastCheckbox) {
        dom.zoomAutoContrastCheckbox.checked = DEFAULT_SETTINGS.zoomAutoContrastLines;
    }
    if (dom.settingsResetBtn) dom.settingsResetBtn.classList.add('is-hidden');
}

export function updateSettingsSummary() {
    if (!dom.settingsSummaryText) return;
    const sizes = getTargetSizes();
    const dpi = dom.dpiInput ? dom.dpiInput.value : '300';
    const dpiNum = parseInt(dpi) || 300;
    const isAiSharing = dom.shareDataCheckbox && dom.shareDataCheckbox.checked;

    let text = "";
    if (sizes.length === 0) {
        text = "Sizes not set";
    } else {
        text = sizes.map(s => {
            const pxW = Math.round((s.w * dpiNum) / 25.4);
            const pxH = Math.round((s.h * dpiNum) / 25.4);
            return `${s.w}x${s.h}mm (${pxW}x${pxH}px)`;
        }).join(' | ');
    }

    if (state.isImageLoaded) {
        text += ` | DPI ${dpi}`;
    }

    if (isAiSharing) {
        text += ` | AI sharing`;
    }

    const padX = parseInt(dom.paddingX?.value) || 0;
    const padY = parseInt(dom.paddingY?.value) || 0;
    if (padX > 0 || padY > 0) {
        text += ` | Pad ${padY}×${padX}px`;
    }

    const format = dom.exportFormatJpg && dom.exportFormatJpg.checked ? 'JPG' : 'PNG';
    if (format === 'JPG') {
        const quality = dom.exportQualitySlider ? dom.exportQualitySlider.value : '90';
        text += ` | ${format} ${quality}%`;
    } else {
        text += ` | ${format}`;
    }

    const orientation = dom.exportOrientationSelect ? dom.exportOrientationSelect.value : 'auto';
    if (orientation === 'portrait') text += ` | Portrait`;
    else if (orientation === 'landscape') text += ` | Landscape`;

    if (isIniEnabled()) {
        text += ` | +INI`;
    }

    if (dom.normalizeLightingCheckbox && dom.normalizeLightingCheckbox.checked) {
        text += ` | Lighting`;
    }
    if (dom.autoWhiteBalanceCheckbox && dom.autoWhiteBalanceCheckbox.checked) {
        text += ` | WB`;
    }
    if (state.zoomAutoContrastLines) {
        text += ` | Zoom contrast`;
    }

    const eeSummary = formatEdgeEnhanceSummary(state.edgeEnhance);
    if (eeSummary) {
        text += ` | ${eeSummary}`;
    }

    const isRefineEnabled = dom.refineCornersCheckbox ? dom.refineCornersCheckbox.checked : true;
    const engineStr = state.detectionEngine === 'ai'
        ? (isRefineEnabled ? 'ML' : 'ML (raw)')
        : (state.detectionEngine === 'hough' ? 'Hough' : 'OpenCV');
    text += ` | ${engineStr}`;

    if (state.expectedCardCount !== null) {
        text += ` | ${state.expectedCardCount} cards`;
    }

    dom.settingsSummaryText.textContent = text;
}

export function cancelRectMeasure() {
    state.rectMeasureAxis = null;
    state.rectMeasureStart = null;
    state.rectMeasureEnd = null;
    if (dom.rectMeasureWBtn) dom.rectMeasureWBtn.classList.remove('active');
    if (dom.rectMeasureHBtn) dom.rectMeasureHBtn.classList.remove('active');
}

export function applyModeUI(mode) {
    const isRect = mode === 'rect';

    // Toggle button active classes
    dom.freeformModeBtn.classList.toggle('active', !isRect);
    dom.rectModeBtn.classList.toggle('active', isRect);

    // Show/hide toolbar rows & sync Settings modal layout
    if (dom.freeformDimensionsRow) dom.freeformDimensionsRow.classList.toggle('is-hidden', isRect);
    if (dom.settingsSummaryRow) dom.settingsSummaryRow.classList.toggle('is-hidden', isRect);
    if (dom.settingsModal) dom.settingsModal.classList.toggle('is-rect-mode', isRect);
    if (dom.rectControls) dom.rectControls.classList.toggle('is-hidden', !isRect);

    // Swap instruction text
    if (dom.instrFreeform) dom.instrFreeform.classList.toggle('is-hidden', isRect);
    if (dom.instrRect) dom.instrRect.classList.toggle('is-hidden', !isRect);
    if (dom.guideFreeform) dom.guideFreeform.classList.toggle('is-active', !isRect);
    if (dom.guideRect) dom.guideRect.classList.toggle('is-active', isRect);
    if (dom.drawShapeBtn) dom.drawShapeBtn.classList.toggle('is-hidden', isRect);
}

export function pulseViewCoordsButton() {
    if (dom.viewCoordsButton) {
        dom.viewCoordsButton.classList.remove('highlight-pulse');
        void dom.viewCoordsButton.offsetWidth; // Trigger reflow
        dom.viewCoordsButton.classList.add('highlight-pulse');

        setTimeout(() => {
            if (dom.viewCoordsButton) {
                dom.viewCoordsButton.classList.remove('highlight-pulse');
            }
        }, 1000);
    }
}

export function blinkOverviewWindow() {
    const minimapContainer = document.getElementById('ceMinimapContainer');
    if (!minimapContainer) return;
    minimapContainer.classList.remove('blink-warning');
    void minimapContainer.offsetWidth; // Trigger reflow
    minimapContainer.classList.add('blink-warning');

    // Automatically remove the class after the animation completes
    setTimeout(() => {
        minimapContainer.classList.remove('blink-warning');
    }, 1500);
}

export function scrollToCorner(point, cornerIndex) {
    if (!point) return;
    const rect = dom.canvas.getBoundingClientRect();
    const scaleX = rect.width / dom.canvas.width;
    const scaleY = rect.height / dom.canvas.height;

    const vpX = rect.left + point.x * scaleX;
    const vpY = rect.top + point.y * scaleY;

    const stickyEl = dom.canvas.closest('.tab-content')?.querySelector('.sticky-controls');
    const stickyH = stickyEl ? stickyEl.getBoundingClientRect().height : 0;

    const pad = 20;
    let targetX = window.scrollX;
    let targetY = window.scrollY;

    switch (cornerIndex) {
        case 0:
            targetX += vpX - pad;
            targetY += vpY - (stickyH + pad);
            break;
        case 1:
            targetX += vpX - (window.innerWidth - pad);
            targetY += vpY - (stickyH + pad);
            break;
        case 2:
            targetX += vpX - (window.innerWidth - pad);
            targetY += vpY - (window.innerHeight - pad);
            break;
        case 3:
            targetX += vpX - pad;
            targetY += vpY - (window.innerHeight - pad);
            break;
    }

    window.scrollTo({ left: targetX, top: targetY, behavior: 'smooth' });
}

/**
 * Scroll the viewport so the center of a rect-mode card is visible.
 */
export function scrollToRectCard(card, corners) {
    if (!corners) return;
    const cx = corners.reduce((s, p) => s + p.x, 0) / 4;
    const cy = corners.reduce((s, p) => s + p.y, 0) / 4;
    const rect = dom.canvas.getBoundingClientRect();
    const scaleX = rect.width / dom.canvas.width;
    const scaleY = rect.height / dom.canvas.height;
    const vpX = rect.left + cx * scaleX;
    const vpY = rect.top + cy * scaleY;
    const stickyEl = dom.canvas.closest('.tab-content')?.querySelector('.sticky-controls');
    const stickyH = stickyEl ? stickyEl.getBoundingClientRect().height : 0;
    window.scrollTo({
        left: window.scrollX + vpX - window.innerWidth / 2,
        top: window.scrollY + vpY - (stickyH + (window.innerHeight - stickyH) / 2),
        behavior: 'smooth',
    });
}

let lastIniStatsState = null;
let iniStatsKeydownHandler = null;
let activeIniStatsDb = null;
let activePairDrag = null;
let pairControlsBound = false;

function buildModeIconSvg(record) {
    if (record.editMode === 'freeform') {
        return {
            modeTitle: 'Free form',
            iconSvg: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                <path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"></path>
                <path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"></path>
            </svg>`,
        };
    }
    return {
        modeTitle: 'Rectangular form',
        iconSvg: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                <rect x="3" y="3" width="18" height="18" rx="2" ry="2"></rect>
            </svg>`,
    };
}

async function applyRecordToCanvas(key, record) {
    if (!state.isImageLoaded) return;

    const currentDpi = parseInt(dom.dpiInput.value) || 300;
    const recordDpi = record.dpi || 300;

    if (currentDpi !== recordDpi) {
        const proceed = await showConfirm(`Warning: The loaded layout was saved with ${recordDpi} DPI, but the current image is set to ${currentDpi} DPI. The coordinates might not match exactly. Continue?`);
        if (!proceed) return;
    }

    const totalCards = state.editMode === 'freeform' ? state.detectedCards.length : state.rectCards.length;
    if (totalCards > 0) {
        const replace = await showConfirm(`You already have ${totalCards} card${totalCards !== 1 ? 's' : ''} on the current image. Loading this layout will replace them. Continue?`);
        if (!replace) return;
    }

    const targetMode = record.editMode || 'freeform';
    const historyMod = await import('./history.js');
    const beforeSnap = state.editMode === targetMode ? historyMod.captureSnapshot(targetMode) : null;

    state.editMode = targetMode;
    if (record.dpi && dom.dpiInput) dom.dpiInput.value = record.dpi;

    if (state.editMode === 'freeform') {
        state.detectedCards = JSON.parse(JSON.stringify(record.cards || []));
        state.rectCards = [];
    } else {
        state.rectCards = JSON.parse(JSON.stringify(record.rectCards || []));
        state.rectWidth = record.rectWidth || 0;
        state.rectHeight = record.rectHeight || 0;
        state.rectSkew = record.rectSkew || 0;
        state.detectedCards = [];
    }

    if (beforeSnap) {
        const afterSnap = historyMod.captureSnapshot(targetMode);
        if (!historyMod.snapshotsEqual(beforeSnap, afterSnap, targetMode)) {
            historyMod.pushSnapshot(beforeSnap, 'load layout', targetMode);
        }
    } else {
        historyMod.closeOpenStep();
    }

    if (dom.freeformModeBtn && dom.rectModeBtn) {
        applyModeUI(state.editMode);
    }
    if (state.editMode === 'rect') {
        if (dom.rectWidthPx) dom.rectWidthPx.value = state.rectWidth;
        if (dom.rectHeightPx) dom.rectHeightPx.value = state.rectHeight;
        if (dom.rectSkewPx) dom.rectSkewPx.value = state.rectSkew;
    }

    state.hasUnsavedChanges = true;
    state.selectedPoint = null;
    state.hoveredPoint = null;
    state.selectedRectCardIndex = -1;
    state.hoveredRectCardIndex = -1;

    updateButtonStates();
    redraw();

    dom.iniStatsModal.classList.add('is-hidden');
    pulseViewCoordsButton();
    dom.canvas.focus({ preventScroll: true });
}

function bindPairToolbarControls() {
    if (pairControlsBound) return;
    pairControlsBound = true;

    if (dom.batchStartNumInput) {
        dom.batchStartNumInput.addEventListener('input', () => {
            const parsed = parseInt(dom.batchStartNumInput.value, 10);
            if (!Number.isNaN(parsed) && parsed >= 0) {
                state.batchStartNumber = parsed;
                if (activeIniStatsDb) renderIniStatsGrid(activeIniStatsDb, true);
            }
        });
        dom.batchStartNumInput.addEventListener('change', () => {
            const parsed = parseInt(dom.batchStartNumInput.value, 10);
            const normalized = !Number.isNaN(parsed) && parsed >= 0 ? parsed : 1;
            state.batchStartNumber = normalized;
            dom.batchStartNumInput.value = String(normalized);
            if (activeIniStatsDb) renderIniStatsGrid(activeIniStatsDb, true);
        });
    }

    if (dom.autoPairBtn) {
        dom.autoPairBtn.addEventListener('click', () => {
            if (!activeIniStatsDb) return;
            state.layoutPairs = autoPairLayouts(activeIniStatsDb);
            renderIniStatsGrid(activeIniStatsDb);
        });
    }

    if (dom.unpairBtn) {
        dom.unpairBtn.addEventListener('click', () => {
            if (!activeIniStatsDb) return;
            state.layoutPairs = unpairLayouts(activeIniStatsDb);
            renderIniStatsGrid(activeIniStatsDb);
        });
    }
}

function createPairSlotElement({ db, key, count, rowIndex, side, startNum, padWidth, isMismatch, emptyLabel }) {
    const slot = document.createElement('div');
    slot.className = 'ce-pair-slot';
    if (!key) {
        slot.classList.add('is-empty');
        const hint = document.createElement('span');
        hint.className = 'ce-pair-empty-hint';
        hint.textContent = emptyLabel || (side === 'back' ? 'Drop Back here' : 'Empty');
        slot.appendChild(hint);
    } else {
        const record = db[key];
        const card = document.createElement('div');
        card.className = 'ce-pair-card';
        if (isMismatch) {
            card.classList.add('is-mismatch');
        }
        card.draggable = true;
        card.title = isMismatch
            ? `Card count mismatch — click to apply '${key}' or drag to pair`
            : "Click to apply this layout to the current image, or drag handle to pair";

        const handle = document.createElement('span');
        handle.className = 'ce-pair-handle';
        handle.innerHTML = '&#8942;&#8942;';
        handle.title = 'Drag between Front / Back columns';

        const { modeTitle, iconSvg } = buildModeIconSvg(record);
        const iconSpan = document.createElement('span');
        iconSpan.className = 'ce-ini-stats-icon';
        iconSpan.innerHTML = iconSvg;
        iconSpan.title = modeTitle;

        const nameSpan = document.createElement('span');
        nameSpan.className = 'ce-ini-stats-name';
        nameSpan.textContent = key;

        const meta = document.createElement('div');
        meta.className = 'ce-pair-meta';

        const countSpan = document.createElement('span');
        countSpan.className = 'ce-ini-stats-count';
        countSpan.textContent = `${count} card${count !== 1 ? 's' : ''}`;

        const sideSuffix = side === 'front' ? 'a' : 'b';
        const firstStr = String(startNum).padStart(padWidth, '0');
        const lastStr = String(startNum + count - 1).padStart(padWidth, '0');
        const rangeSpan = document.createElement('span');
        rangeSpan.className = 'ce-pair-range';
        rangeSpan.textContent = count === 1
            ? `${firstStr}${sideSuffix}`
            : `${firstStr}${sideSuffix}–${lastStr}${sideSuffix}`;

        meta.appendChild(countSpan);
        meta.appendChild(rangeSpan);

        const deleteBtn = document.createElement('button');
        deleteBtn.type = 'button';
        deleteBtn.className = 'delete-record-btn';
        deleteBtn.innerHTML = '&#x2715;';
        deleteBtn.title = 'Delete layout';

        deleteBtn.addEventListener('click', async (e) => {
            e.stopPropagation();
            const proceed = await showConfirm(`Are you sure you want to delete the layout for '${key}'?`);
            if (proceed) {
                delete db[key];
                state.hasUnsavedChanges = true;
                await showIniStatsModal(db);
            }
        });

        card.addEventListener('click', async (e) => {
            if (e.target.closest('.delete-record-btn') || e.target.closest('.ce-pair-handle')) return;
            await applyRecordToCanvas(key, record);
        });

        card.addEventListener('dragstart', (e) => {
            activePairDrag = { rowIndex, side };
            card.classList.add('is-dragging');
            if (e.dataTransfer) {
                e.dataTransfer.effectAllowed = 'move';
                e.dataTransfer.setData('text/plain', `${rowIndex}:${side}`);
            }
        });

        card.addEventListener('dragend', () => {
            card.classList.remove('is-dragging');
            activePairDrag = null;
            if (dom.iniStatsList) {
                dom.iniStatsList.querySelectorAll('.ce-pair-slot.is-drag-over').forEach(el => {
                    el.classList.remove('is-drag-over');
                });
            }
        });

        card.appendChild(handle);
        card.appendChild(iconSpan);
        card.appendChild(nameSpan);
        card.appendChild(meta);
        card.appendChild(deleteBtn);
        slot.appendChild(card);
    }

    slot.addEventListener('dragover', (e) => {
        if (!activePairDrag) return;
        if (activePairDrag.rowIndex === rowIndex && activePairDrag.side === side) return;
        e.preventDefault();
        if (e.dataTransfer) e.dataTransfer.dropEffect = 'move';
        slot.classList.add('is-drag-over');
    });

    slot.addEventListener('dragleave', (e) => {
        if (e.relatedTarget && slot.contains(e.relatedTarget)) return;
        slot.classList.remove('is-drag-over');
    });

    slot.addEventListener('drop', (e) => {
        e.preventDefault();
        slot.classList.remove('is-drag-over');
        let src = activePairDrag;
        if (!src && e.dataTransfer) {
            const raw = e.dataTransfer.getData('text/plain');
            const [rStr, s] = raw.split(':');
            const r = parseInt(rStr, 10);
            if (!Number.isNaN(r) && (s === 'front' || s === 'back')) {
                src = { rowIndex: r, side: s };
            }
        }
        activePairDrag = null;
        if (!src) return;
        if (src.rowIndex === rowIndex && src.side === side) return;
        state.layoutPairs = moveLayoutPairSlot(state.layoutPairs, src.rowIndex, src.side, rowIndex, side);
        renderIniStatsGrid(db);
    });

    return slot;
}

function renderIniStatsGrid(db, preserveStartInput = false) {
    if (!dom.iniStatsList) return;
    dom.iniStatsList.innerHTML = '';

    state.layoutPairs = syncLayoutPairs(db, state.layoutPairs);

    if (dom.batchStartNumInput && !preserveStartInput) {
        dom.batchStartNumInput.value = String(state.batchStartNumber ?? 1);
    }

    const { padWidth, rows } = getRowCardRanges(state.layoutPairs, db, state.batchStartNumber);

    let fileCount = 0;
    let hasAnyBack = false;

    for (const row of rows) {
        if (row.front) fileCount++;
        if (row.back) {
            fileCount++;
            hasAnyBack = true;
        }

        const li = document.createElement('li');
        li.className = 'ce-pair-row';

        const frontSlot = createPairSlotElement({
            db,
            key: row.front,
            count: row.frontCount,
            rowIndex: row.rowIndex,
            side: 'front',
            startNum: row.startNum,
            padWidth,
            isMismatch: false,
            emptyLabel: 'Drop Front here',
        });

        const backSlot = createPairSlotElement({
            db,
            key: row.back,
            count: row.backCount,
            rowIndex: row.rowIndex,
            side: 'back',
            startNum: row.startNum,
            padWidth,
            isMismatch: row.hasMismatch,
            emptyLabel: 'Drop Back here',
        });

        li.appendChild(frontSlot);
        li.appendChild(backSlot);
        dom.iniStatsList.appendChild(li);
    }

    if (hasAnyBack) {
        const newRowLi = document.createElement('li');
        newRowLi.className = 'ce-pair-row';
        const newFrontSlot = createPairSlotElement({
            db,
            key: null,
            count: 0,
            rowIndex: rows.length,
            side: 'front',
            startNum: 0,
            padWidth,
            isMismatch: false,
            emptyLabel: 'Drop here for new Front row',
        });
        const spacer = document.createElement('div');
        newRowLi.appendChild(newFrontSlot);
        newRowLi.appendChild(spacer);
        dom.iniStatsList.appendChild(newRowLi);
    }

    const hasEntries = fileCount > 0;
    const titleEl = document.getElementById('ceIniStatsTitle');
    if (titleEl) {
        if (fileCount > 0) {
            titleEl.textContent = `Cuts found for the following ${fileCount} file${fileCount !== 1 ? 's' : ''}:`;
        } else {
            titleEl.textContent = 'Cuts found for the following files:';
        }
    }

    if (dom.pairHeader) dom.pairHeader.classList.toggle('is-hidden', !hasEntries);
    if (dom.autoPairBtn) dom.autoPairBtn.disabled = fileCount < 2;
    if (dom.unpairBtn) dom.unpairBtn.classList.toggle('is-hidden', !hasAnyBack);

    const hasQueue = Boolean(state.imageQueue && state.imageQueue.length >= 2);
    const hasPdf = Boolean(state.isPdf && state.pdfDoc);
    let hasPdfSavedPage = false;
    if (hasPdf && db) {
        for (let p = 1; p <= state.pdfDoc.numPages; p++) {
            if (getRecordCardCount(db[`${state.currentFileName}#page_${p}`]) > 0) {
                hasPdfSavedPage = true;
                break;
            }
        }
    }
    if (dom.iniStatsExportQueueBtn) {
        dom.iniStatsExportQueueBtn.classList.toggle('is-hidden', !(hasQueue || hasPdf));
        dom.iniStatsExportQueueBtn.textContent = hasPdf ? 'Export All Pages' : 'Export Queue';
        dom.iniStatsExportQueueBtn.disabled = hasQueue ? !hasEntries : !hasPdfSavedPage;
    }

    if (!hasEntries) {
        const li = document.createElement('li');
        li.className = 'ce-ini-stats-empty';
        li.textContent = 'No cards found in the selected file.';
        dom.iniStatsList.appendChild(li);
    }
}

export async function showIniStatsModal(db) {
    if (!db || Object.keys(db).length === 0) {
        await showAlert("No layouts found in the selected file.");
        return;
    }

    activeIniStatsDb = db;
    bindPairToolbarControls();
    renderIniStatsGrid(db);

    dom.iniStatsModal.classList.remove('is-hidden');

    if (iniStatsKeydownHandler) {
        document.removeEventListener('keydown', iniStatsKeydownHandler);
    }
    iniStatsKeydownHandler = (e) => {
        // Avoid intercepting if a top-level alert/confirm is shown
        if (document.querySelector('#custom-dialogs-container .ce-modal')) return;

        if (e.key === 'Escape') {
            e.preventDefault();
            e.stopPropagation();
            if (dom.iniStatsCancelX) dom.iniStatsCancelX.click();
            document.removeEventListener('keydown', iniStatsKeydownHandler);
            iniStatsKeydownHandler = null;
        } else if (e.key === 'Enter') {
            if (e.target && e.target.closest && e.target.closest('input, textarea, select')) {
                if (e.target === dom.batchStartNumInput) {
                    e.target.blur();
                }
                return;
            }
            e.preventDefault();
            e.stopPropagation();
            if (dom.iniStatsOkBtn) dom.iniStatsOkBtn.click();
            document.removeEventListener('keydown', iniStatsKeydownHandler);
            iniStatsKeydownHandler = null;
        }
    };
    document.addEventListener('keydown', iniStatsKeydownHandler);
}
