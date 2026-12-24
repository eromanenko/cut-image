import { dom } from './dom.js';
import { state } from './state.js';
import { redraw, updateZoomWindow } from './renderer.js';
import { handleAutoDetect } from './cv-detector.js';
import { exportCards } from './export.js';
import { handleFileUpload, renderPdfPageForPreview, stepImageQueue, saveCurrentLayoutBeforeSwitch } from './file-loader.js';
import { updateButtonStates, applyModeUI, showIniStatsModal, pulseViewCoordsButton, updateSettingsSummary, loadSettingsFromStorage, saveSettingsToStorage, resetSettingsToDefault, isIniEnabled, cancelRectMeasure } from './ui.js';
import { showAlert, showToast } from '../dialogs.js';
import { initCalculator, openCalculator } from './calculator.js';
import { saveCurrentToDatabase, serializeDatabaseToIni, parseIniToDatabase, getCurrentFileKey } from './ini-handler.js';
import { runBatchExport, clearSummary } from './batch-export.js';
import { matchFileToDbKey, getRecordCardCount } from './layout-pairing.js';
import { switchMode } from './card-operations.js';
import { handleZoomTitleMouseDown, handleZoomResizerMouseDown, handleZoomMouseMove, handleZoomMouseUp } from './zoom-ui.js';
import { handleMinimapTitleMouseDown, handleMinimapMouseMove, handleMinimapMouseUp } from './minimap-ui.js';
import { handleGlobalKeyDown, handleGlobalKeyUp } from './keyboard-handlers.js';
import { initCardContextMenu } from './context-menu.js';
import { measureQuadMm } from './utils.js';
import { handleCanvasMouseDown, handleCanvasMouseMove, handleGlobalMouseUp } from './mouse-handlers.js';
import { undo, redo, captureSnapshot, snapshotsEqual, pushSnapshot, recordMoveStep } from './history.js';
import { initEdgeEnhanceModal, openEdgeEnhanceModal } from './edge-enhance-modal.js';

function syncRectDimensions() {
    const w = parseFloat(dom.rectWidthPx.value)  || 0;
    const h = parseFloat(dom.rectHeightPx.value) || 0;
    const s = parseFloat(dom.rectSkewPx.value)   || 0;
    state.rectWidth  = w;
    state.rectHeight = h;
    state.rectSkew   = s;
}

function buildBatchExportSettings() {
    return {
        format: dom.exportFormatJpg && dom.exportFormatJpg.checked ? 'jpg' : 'png',
        quality: dom.exportQualitySlider ? parseInt(dom.exportQualitySlider.value, 10) : 90,
        orientation: dom.exportOrientationSelect ? dom.exportOrientationSelect.value : 'auto',
        normalizeLighting: !!(dom.normalizeLightingCheckbox && dom.normalizeLightingCheckbox.checked),
        autoWhiteBalance: !!(dom.autoWhiteBalanceCheckbox && dom.autoWhiteBalanceCheckbox.checked),
        edgeEnhance: { ...state.edgeEnhance },
        layoutPairs: state.layoutPairs,
        startNumber: state.batchStartNumber ?? 1,
        rawPrefix: (dom.prefixInput && dom.prefixInput.dataset.autoFilled === 'false') ? dom.prefixInput.value : '',
    };
}

export function bindEvents() {
    initCalculator();
    initEdgeEnhanceModal();

    if (dom.drawShapeBtn) {
        dom.drawShapeBtn.addEventListener('click', () => {
            state.isDrawingPolygon = !state.isDrawingPolygon;
            if (state.isDrawingPolygon) {
                state.draftPolygon = [];
                dom.drawShapeBtn.classList.add('active');
                dom.canvas.style.cursor = 'crosshair';
            } else {
                dom.drawShapeBtn.classList.remove('active');
            }
            dom.canvas.focus({ preventScroll: true });
        });
    }

    if (dom.undoBtn) {
        dom.undoBtn.addEventListener('click', () => {
            undo();
            dom.canvas.focus({ preventScroll: true });
        });
    }

    if (dom.redoBtn) {
        dom.redoBtn.addEventListener('click', () => {
            redo();
            dom.canvas.focus({ preventScroll: true });
        });
    }

    dom.processButton.addEventListener('click', handleAutoDetect);
    dom.downloadButton.addEventListener('click', () => { exportCards(); dom.canvas.focus({ preventScroll: true }); });
    if (dom.edgeEnhanceBtn) {
        dom.edgeEnhanceBtn.addEventListener('click', () => {
            openEdgeEnhanceModal();
        });
    }
    dom.fileInput.addEventListener('change', handleFileUpload);

    if (dom.saveCoordsButton) {
        dom.saveCoordsButton.addEventListener('click', () => {
            const ini = serializeDatabaseToIni();
            if (!ini) return;
            const blob = new Blob([ini], { type: 'text/plain' });
            const url = URL.createObjectURL(blob);
            const a = document.createElement('a');
            a.href = url;
            a.download = 'cut-coords.ini';
            a.click();
            URL.revokeObjectURL(url);
            state.hasUnsavedChanges = false;
            dom.canvas.focus({ preventScroll: true });
        });
    }

    if (dom.viewCoordsButton) {
        dom.viewCoordsButton.addEventListener('click', () => {
            saveCurrentToDatabase(false);
            showIniStatsModal(state.coordsDatabase);
            dom.canvas.focus({ preventScroll: true });
        });
    }

    if (dom.loadCoordsButton) {
        dom.loadCoordsButton.addEventListener('click', () => {
            dom.loadCoordsInput.click();
        });
        dom.loadCoordsInput.addEventListener('change', (e) => {
            const file = e.target.files[0];
            if (!file) return;
            const reader = new FileReader();
            reader.onload = (ev) => {
                const beforeMode = state.editMode;
                const beforeSnap = state.isImageLoaded ? captureSnapshot(beforeMode) : null;
                parseIniToDatabase(ev.target.result);
                if (beforeSnap && state.editMode === beforeMode) {
                    const afterSnap = captureSnapshot(beforeMode);
                    if (!snapshotsEqual(beforeSnap, afterSnap, beforeMode)) {
                        pushSnapshot(beforeSnap, 'load layout', beforeMode);
                    }
                }
                state.hasUnsavedChanges = false;
                showIniStatsModal(state.coordsDatabase);
                updateButtonStates();
                dom.canvas.focus({ preventScroll: true });
            };
            reader.readAsText(file);
            e.target.value = '';
        });
    }

    if (dom.iniStatsOkBtn) dom.iniStatsOkBtn.addEventListener('click', () => { dom.iniStatsModal.classList.add('is-hidden'); clearSummary(); pulseViewCoordsButton(); dom.canvas.focus({ preventScroll: true }); });
    if (dom.iniStatsCancelX) dom.iniStatsCancelX.addEventListener('click', () => { dom.iniStatsModal.classList.add('is-hidden'); clearSummary(); pulseViewCoordsButton(); dom.canvas.focus({ preventScroll: true }); });

    if (dom.iniStatsLoadMoreBtn && dom.iniStatsLoadMoreInput) {
        dom.iniStatsLoadMoreBtn.addEventListener('click', () => {
            dom.iniStatsLoadMoreInput.click();
        });
        dom.iniStatsLoadMoreInput.addEventListener('change', (e) => {
            const fileList = e.target.files;
            if (!fileList || fileList.length === 0) return;
            
            const files = Array.from(fileList);
            const totalFiles = files.length;
            let filesRead = 0;
            
            for (let i = 0; i < totalFiles; i++) {
                const reader = new FileReader();
                reader.onload = (ev) => {
                    const beforeMode = state.editMode;
                    const beforeSnap = state.isImageLoaded ? captureSnapshot(beforeMode) : null;
                    parseIniToDatabase(ev.target.result, true); // true = merge
                    if (beforeSnap && state.editMode === beforeMode) {
                        const afterSnap = captureSnapshot(beforeMode);
                        if (!snapshotsEqual(beforeSnap, afterSnap, beforeMode)) {
                            pushSnapshot(beforeSnap, 'load layout', beforeMode);
                        }
                    }
                    filesRead++;
                    if (filesRead === totalFiles) {
                        state.hasUnsavedChanges = false;
                        showIniStatsModal(state.coordsDatabase);
                        updateButtonStates();
                        dom.canvas.focus({ preventScroll: true });
                    }
                };
                reader.readAsText(files[i]);
            }
            e.target.value = '';
        });
    }

    if (dom.batchExportBtn && dom.batchExportInput) {
        dom.batchExportBtn.addEventListener('click', () => {
            dom.batchExportInput.click();
        });

        // Format radio → show/hide quality row
        const onFormatChange = () => {
            const isJpg = dom.exportFormatJpg && dom.exportFormatJpg.checked;
            if (dom.exportQualityRow) dom.exportQualityRow.classList.toggle('is-hidden', !isJpg);
        };
        if (dom.exportFormatPng) dom.exportFormatPng.addEventListener('change', onFormatChange);
        if (dom.exportFormatJpg) dom.exportFormatJpg.addEventListener('change', onFormatChange);

        // Quality slider → update value label
        if (dom.exportQualitySlider) {
            dom.exportQualitySlider.addEventListener('input', () => {
                if (dom.exportQualityVal) dom.exportQualityVal.textContent = dom.exportQualitySlider.value + '%';
            });
        }

        if (dom.batchExportInput) {
            dom.batchExportInput.addEventListener('change', async (e) => {
                const files = Array.from(e.target.files);
                e.target.value = '';
                if (!files.length) return;
                await runBatchExport(files, buildBatchExportSettings());
            });
        }
    }

    if (dom.iniStatsExportQueueBtn) {
        dom.iniStatsExportQueueBtn.addEventListener('click', async () => {
            if (state.imageQueue && state.imageQueue.length >= 2) {
                saveCurrentLayoutBeforeSwitch();
                await runBatchExport(state.imageQueue, buildBatchExportSettings());
                return;
            }
            if (state.isPdf && state.pdfDoc) {
                saveCurrentLayoutBeforeSwitch();
                const db = state.coordsDatabase || {};
                const pdfSources = [];
                for (let p = 1; p <= state.pdfDoc.numPages; p++) {
                    const key = `${state.currentFileName}#page_${p}`;
                    if (getRecordCardCount(db[key]) > 0) {
                        pdfSources.push({
                            name: key,
                            pdfDoc: state.pdfDoc,
                            pageNumber: p,
                            isPdfPage: true,
                        });
                    }
                }
                if (pdfSources.length === 0) {
                    showToast('No cards saved on PDF pages yet.');
                    return;
                }
                await runBatchExport(pdfSources, buildBatchExportSettings());
            }
        });
    }

    // ── Settings Modal ──────────────────────────────────────────────────────
    if (dom.settingsBtn) {
        dom.settingsBtn.addEventListener('click', () => {
            dom.settingsModal.classList.remove('is-hidden');
        });
    }
    const closeSettingsModal = () => {
        dom.settingsModal.classList.add('is-hidden');
        saveSettingsToStorage();
        updateSettingsSummary();
        updateButtonStates();
        redraw();
        dom.canvas.focus({ preventScroll: true });
    };
    if (dom.settingsCancelX) dom.settingsCancelX.addEventListener('click', closeSettingsModal);
    if (dom.settingsOkBtn) dom.settingsOkBtn.addEventListener('click', closeSettingsModal);
    
    if (dom.settingsResetBtn) {
        dom.settingsResetBtn.addEventListener('click', () => {
            resetSettingsToDefault();
            updateSettingsSummary();
            updateButtonStates();
            redraw();
        });
    }
    
    // Initial update
    loadSettingsFromStorage();
    updateSettingsSummary();

    // Mode toggle
    dom.freeformModeBtn.addEventListener('click', () => { switchMode('freeform'); dom.canvas.focus({ preventScroll: true }); });
    dom.rectModeBtn.addEventListener('click',     () => { switchMode('rect'); dom.canvas.focus({ preventScroll: true }); });

    // Rect-mode dimension inputs → update state & redraw
    [dom.rectWidthPx, dom.rectHeightPx, dom.rectSkewPx].forEach(input => {
        input.addEventListener('input', () => {
            const w = parseFloat(dom.rectWidthPx.value)  || 0;
            const h = parseFloat(dom.rectHeightPx.value) || 0;
            const s = parseFloat(dom.rectSkewPx.value)   || 0;
            if (w !== state.rectWidth || h !== state.rectHeight || s !== state.rectSkew) {
                recordMoveStep({ mode: 'rect', kind: 'rectSize', cardIdx: -1 }, 'resize cards');
            }
            syncRectDimensions();
            saveCurrentToDatabase();
            updateButtonStates();
            redraw();
        });
    });

    if (dom.prefixInput) {
        dom.prefixInput.addEventListener('input', () => {
            dom.prefixInput.dataset.autoFilled = 'false';
        });
    }

    // Rect-mode ruler buttons → toggle edge-to-edge measurement on canvas
    const toggleRectMeasure = (axis) => {
        if (!state.isImageLoaded) return;
        if (state.rectMeasureAxis === axis) {
            cancelRectMeasure();
        } else {
            state.rectMeasureAxis = axis;
            state.rectMeasureStart = null;
            state.rectMeasureEnd = null;
            updateButtonStates();
            dom.canvas.style.cursor = 'crosshair';
        }
        dom.canvas.focus({ preventScroll: true });
        redraw();
    };
    if (dom.rectMeasureWBtn) dom.rectMeasureWBtn.addEventListener('click', () => toggleRectMeasure('w'));
    if (dom.rectMeasureHBtn) dom.rectMeasureHBtn.addEventListener('click', () => toggleRectMeasure('h'));

    dom.dpiInput.addEventListener('change', () => {
        if (state.isPdf && state.pdfDoc) {
            const requestedDpi = parseInt(dom.dpiInput.value) || 300;
            state.PDF_SCALE = requestedDpi / 72;
            renderPdfPageForPreview(state.currentPreviewPage);
        } else if (state.isImageLoaded) {
            const key = getCurrentFileKey();
            if (key && state.coordsDatabase[key]) {
                state.coordsDatabase[key].dpi = parseInt(dom.dpiInput.value) || 300;
            }
        }
        updateSettingsSummary();
    });

    dom.sizeListContainer.addEventListener("click", async (e) => {
        const calcBtn = e.target.closest('.ceFreeformCalcBtn');
        if (calcBtn) {
            const row = calcBtn.closest('.ce-size-row');
            openCalculator('freeform', row);
            return;
        }

        const getBtn = e.target.closest('.ceGetSizeBtn');
        if (getBtn) {
            if (state.detectedCards.length === 0) {
                await showAlert("No cards available. Please add a manual card or detect cards first.");
                return;
            }

            let card = null;
            if (state.selectedPoint) {
                card = state.detectedCards.find(c => c.includes(state.selectedPoint));
            }
            if (!card) card = state.detectedCards[0];

            const dpi  = parseFloat(dom.dpiInput.value) || 300;
            const size = measureQuadMm(card, dpi);
            if (!size) {
                await showAlert("Only cards with 4 corners can be used as a target size.");
                return;
            }
            const { mmW, mmH } = size;

            const row = getBtn.closest('.ce-size-row');
            row.querySelector('.ceWidthInput').value  = mmW.toFixed(1);
            row.querySelector('.ceHeightInput').value = mmH.toFixed(1);
            dom.canvas.focus({ preventScroll: true });
            return;
        }

        const rmBtn = e.target.closest('.ceRemoveSizeBtn');
        if (rmBtn) {
            const row = rmBtn.closest('.ce-size-row');
            row.remove();
            const rows = dom.sizeListContainer.querySelectorAll('.ce-size-row');
            if (rows.length === 1) {
                rows[0].querySelector('.ceRemoveSizeBtn').classList.add('is-hidden');
            }
            dom.canvas.focus({ preventScroll: true });
            return;
        }
    });

    dom.addSizeBtn.addEventListener("click", () => {
        const rows = dom.sizeListContainer.querySelectorAll('.ce-size-row');
        const newRow = rows[0].cloneNode(true);
        newRow.querySelector('.ceWidthInput').value = '';
        newRow.querySelector('.ceHeightInput').value = '';
        
        rows[0].querySelector('.ceRemoveSizeBtn').classList.remove('is-hidden');
        newRow.querySelector('.ceRemoveSizeBtn').classList.remove('is-hidden');
        
        dom.sizeListContainer.appendChild(newRow);
    });

    // ── Styles (freeform only) ───────────────────────────────────────────────
    dom.lineColor.addEventListener("input", redraw);
    document.querySelectorAll(".fixed-color-btn").forEach(btn => {
        btn.addEventListener("click", () => { dom.lineColor.value = btn.dataset.color; redraw(); });
    });

    dom.lineOpacity.addEventListener("input", (e) => {
        dom.lineOpacityVal.textContent = parseFloat(e.target.value).toFixed(2);
        redraw();
    });

    dom.zoomCheckbox.addEventListener("change", () => {
        saveSettingsToStorage();
        updateZoomWindow();
    });

    if (dom.zoomAutoContrastCheckbox) {
        dom.zoomAutoContrastCheckbox.addEventListener("change", () => {
            state.zoomAutoContrastLines = dom.zoomAutoContrastCheckbox.checked;
            saveSettingsToStorage();
            updateSettingsSummary();
            updateZoomWindow();
        });
    }

    dom.minimapCheckbox.addEventListener("change", () => {
        saveSettingsToStorage();
        updateZoomWindow(); // This will trigger updateMinimapWindow if we call it from there, or we can just call redraw
        redraw();
    });

    if (dom.dimensionsCheckbox) {
        dom.dimensionsCheckbox.addEventListener("change", () => {
            state.showDimensions = dom.dimensionsCheckbox.checked;
            saveSettingsToStorage();
            redraw();
        });
    }

    dom.zoomTitle.addEventListener("mousedown", handleZoomTitleMouseDown);
    dom.zoomResizer.addEventListener("mousedown", handleZoomResizerMouseDown);

    dom.minimapTitle.addEventListener("mousedown", handleMinimapTitleMouseDown);

    // ── PDF Pagination ───────────────────────────────────────────────────────
    dom.prevPageBtn.addEventListener("click", () => {
        if (state.currentPreviewPage > 1) {
            saveCurrentLayoutBeforeSwitch();
            state.currentPreviewPage--;
            renderPdfPageForPreview(state.currentPreviewPage);
            dom.canvas.focus({ preventScroll: true });
        }
    });

    dom.nextPageBtn.addEventListener("click", () => {
        if (state.pdfDoc && state.currentPreviewPage < state.pdfDoc.numPages) {
            saveCurrentLayoutBeforeSwitch();
            state.currentPreviewPage++;
            renderPdfPageForPreview(state.currentPreviewPage);
            dom.canvas.focus({ preventScroll: true });
        }
    });

    if (dom.exportPdfBtn) {
        dom.exportPdfBtn.addEventListener("click", () => {
            if (!state.isPdf || !state.pdfDoc) return;
            saveCurrentLayoutBeforeSwitch();

            const db = state.coordsDatabase || {};
            let hasSavedLayout = false;
            for (let p = 1; p <= state.pdfDoc.numPages; p++) {
                if (getRecordCardCount(db[`${state.currentFileName}#page_${p}`]) > 0) {
                    hasSavedLayout = true;
                    break;
                }
            }

            if (!hasSavedLayout) {
                showToast('No cards saved on PDF pages yet.');
                return;
            }

            clearSummary();
            showIniStatsModal(state.coordsDatabase);
        });
    }

    // ── Multi-Image Queue Navigation ────────────────────────────────────────
    if (dom.prevImageBtn) {
        dom.prevImageBtn.addEventListener("click", () => {
            stepImageQueue(-1);
            dom.canvas.focus({ preventScroll: true });
        });
    }
    if (dom.nextImageBtn) {
        dom.nextImageBtn.addEventListener("click", () => {
            stepImageQueue(1);
            dom.canvas.focus({ preventScroll: true });
        });
    }
    if (dom.exportQueueBtn) {
        dom.exportQueueBtn.addEventListener("click", () => {
            if (state.imageQueue.length < 2) return;
            saveCurrentLayoutBeforeSwitch();

            const db = state.coordsDatabase || {};
            const hasSavedLayout = state.imageQueue.some(file => {
                const key = matchFileToDbKey(file.name, db);
                return key ? getRecordCardCount(db[key]) > 0 : false;
            });

            if (!hasSavedLayout) {
                showToast('No cards saved on queued images yet.');
                return;
            }

            clearSummary();
            showIniStatsModal(state.coordsDatabase);
        });
    }

    // ── Canvas Mouse Events ──────────────────────────────────────────────────
    dom.canvas.addEventListener("mousedown", handleCanvasMouseDown);
    dom.canvas.addEventListener("mousemove", handleCanvasMouseMove);
    initCardContextMenu();

    window.addEventListener("mousemove", (e) => {
        handleZoomMouseMove(e);
        handleMinimapMouseMove(e);
    });
    window.addEventListener("mouseup", () => {
        handleZoomMouseUp();
        handleMinimapMouseUp();
        handleGlobalMouseUp();
    });

    // ── Keyboard Events ──────────────────────────────────────────────────────
    window.addEventListener("keydown", handleGlobalKeyDown);
    window.addEventListener("keyup", handleGlobalKeyUp);

    // ── Warn before leaving with unsaved changes ──
    window.addEventListener("beforeunload", (e) => {
        if (state.hasUnsavedChanges && isIniEnabled()) {
            e.preventDefault();
            e.returnValue = "You have unsaved changes. Are you sure you want to leave?";
            return e.returnValue;
        }
    });
}
