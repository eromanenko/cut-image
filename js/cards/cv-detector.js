import { dom, getTargetSizes } from './dom.js';
import { state } from './state.js';
import { orderPoints, getPolygonArea, sortDetectedCards } from './utils.js';
import { redraw } from './renderer.js';
import { updateButtonStates, scrollToCorner, scrollToRectCard, cancelRectMeasure } from './ui.js';
import { applyDetectedToRectMode, getRectCardCorners } from './rect-mode.js';
import { showAlert, showConfirm } from '../dialogs.js';
import { captureSnapshot, snapshotsEqual, pushSnapshot } from './history.js';

export async function detectCards() {
    let src = cv.imread(dom.sourceCanvas);
    let imgArea = src.rows * src.cols;
    let minCardArea = imgArea * 0.01;

    let targetParams = [];
    if (state.editMode === 'rect') {
        if (state.rectWidth > 0 && state.rectHeight > 0) {
            const w = state.rectWidth;
            const h = state.rectHeight;
            targetParams.push({
                area: w * h,
                ar: Math.max(w / h, h / w),
                minPx: Math.min(w, h),
                maxPx: Math.max(w, h)
            });
        }
    } else {
        const dpi = parseFloat(dom.dpiInput.value) || 300;
        const targetSizes = getTargetSizes();
        for (const size of targetSizes) {
            if (size.w > 0 && size.h > 0) {
                const w = (size.w * dpi) / 25.4;
                const h = (size.h * dpi) / 25.4;
                targetParams.push({
                    area: w * h,
                    ar: Math.max(w / h, h / w),
                    minPx: Math.min(w, h),
                    maxPx: Math.max(w, h)
                });
            }
        }
    }

    const distSq = (p1, p2) => (p1.x - p2.x) ** 2 + (p1.y - p2.y) ** 2;

    const relaxations = [
        { t1: 30, t2: 100 },
        { t1: 20, t2: 80 },
        { t1: 10, t2: 50 }
    ];

    const maxAttempts = state.expectedCardCount !== null ? relaxations.length : 1;
    let bestCards = [];

    for (let attempt = 0; attempt < maxAttempts; attempt++) {
        state.detectedCards.length = 0;
        let gray = new cv.Mat();
        let blurred = new cv.Mat();
        let edges = new cv.Mat();

        cv.cvtColor(src, gray, cv.COLOR_RGBA2GRAY, 0);
        cv.GaussianBlur(gray, blurred, new cv.Size(5, 5), 0, 0, cv.BORDER_DEFAULT);
        
        const params = relaxations[attempt];
        cv.Canny(blurred, edges, params.t1, params.t2);

        let M = cv.Mat.ones(3, 3, cv.CV_8U);
        cv.dilate(edges, edges, M, new cv.Point(-1, -1), 1, cv.BORDER_CONSTANT, cv.morphologyDefaultBorderValue());

        let contours = new cv.MatVector();
        let hierarchy = new cv.Mat();
        cv.findContours(edges, contours, hierarchy, cv.RETR_EXTERNAL, cv.CHAIN_APPROX_SIMPLE);

        let foundCenters = [];

        for (let i = 0; i < contours.size(); ++i) {
            let contour = contours.get(i);
            let area = cv.contourArea(contour);

            if (area < minCardArea && targetParams.length === 0) continue;

            let rect = cv.minAreaRect(contour);

            // Prevent duplicate detections
            let duplicate = false;
            for (const cx of foundCenters) {
                if (distSq(rect.center, cx) < 2500) { duplicate = true; break; }
            }
            if (duplicate) continue;

            let rectW = rect.size.width;
            let rectH = rect.size.height;
            let rectArea = rectW * rectH;
            let rectAR = rectW > 0 && rectH > 0 ? Math.max(rectW / rectH, rectH / rectW) : 0;

            if (targetParams.length > 0) {
                let matchedParam = null;
                for (const param of targetParams) {
                    if (rectArea >= param.area * 0.40 && rectArea <= param.area * 1.30) {
                        if (param.ar > 0 && Math.abs(rectAR - param.ar) / param.ar <= 0.20) {
                            matchedParam = param;
                            break;
                        }
                    }
                }
                if (!matchedParam) continue;

                // Snap to exact physical dimensions
                if (rect.size.width < rect.size.height) {
                    rect.size.width = matchedParam.minPx;
                    rect.size.height = matchedParam.maxPx;
                } else {
                    rect.size.width = matchedParam.maxPx;
                    rect.size.height = matchedParam.minPx;
                }
            } else {
                if (area < minCardArea) continue;
                let perimeter = cv.arcLength(contour, true);
                let approx = new cv.Mat();
                cv.approxPolyDP(contour, approx, 0.02 * perimeter, true);
                let isQuad = (approx.rows === 4 && cv.isContourConvex(approx));
                approx.delete();
                if (!isQuad) continue;
            }

            foundCenters.push(rect.center);

            let vertices = cv.RotatedRect.points(rect);
            let pts = [];
            for (let j = 0; j < 4; j++) pts.push({ x: vertices[j].x, y: vertices[j].y });

            state.detectedCards.push(orderPoints(pts));
        }

        gray.delete(); blurred.delete(); edges.delete(); M.delete();
        contours.delete(); hierarchy.delete();

        bestCards = [...state.detectedCards];

        if (state.expectedCardCount !== null) {
            if (state.detectedCards.length >= state.expectedCardCount) {
                break; // Found enough cards
            }
        }
    }

    src.delete();

    state.detectedCards = bestCards;

    // Sort detected cards (top-to-bottom, left-to-right)
    sortDetectedCards();

    // If expected count is set, enforce top N by area
    if (state.expectedCardCount !== null && state.detectedCards.length > state.expectedCardCount) {
        state.detectedCards.sort((a, b) => {
            const areaA = getPolygonArea(a);
            const areaB = getPolygonArea(b);
            return areaB - areaA;
        });
        state.detectedCards = state.detectedCards.slice(0, state.expectedCardCount);
        sortDetectedCards(); // re-sort top-to-bottom
    }

    // ── Rect mode: convert detected quads to rect-mode cards ─────────────
    if (state.editMode === 'rect') {
        applyDetectedToRectMode(dom);
        if (state.selectedRectCardIndex >= 0) {
            const c = state.rectCards[state.selectedRectCardIndex];
            scrollToRectCard(c, getRectCardCorners(c));
        }
    } else {
        // Freeform mode: select the first corner of the first card
        if (state.detectedCards.length > 0) {
            state.selectedPoint = state.detectedCards[0][0];
            // Also scroll to it so the user sees the selection
            scrollToCorner(state.selectedPoint, 0);
        } else {
            state.selectedPoint = null;
        }
    }

    if (state.expectedCardCount !== null) {
        const total = state.editMode === 'rect' ? state.rectCards.length : state.detectedCards.length;
        if (total < state.expectedCardCount) {
            import('../dialogs.js').then(d => d.showToast(`Only ${total} of ${state.expectedCardCount} cards found`));
            import('./ui.js').then(ui => ui.blinkOverviewWindow());
        }
    } else {
        if (state.detectedCards.length === 0 && state.rectCards.length === 0) {
            await showAlert("No cards could be automatically detected. Make sure the background contrasts with the cards.");
        }
    }

    import('./ini-handler.js').then(m => m.saveCurrentToDatabase(true, false));

    redraw();
    updateButtonStates();
}

export async function handleAutoDetect(e) {
    if (state.detectionEngine !== 'ai' && !state.isCvReady) {
        await showAlert("OpenCV is not available (still loading or failed to load). Switch to AI Detection in Settings, or reload the page.");
        return;
    }

    if (e && e.shiftKey) {
        const { showCardCountDialog } = await import('../dialogs.js');
        const { updateSettingsSummary } = await import('./ui.js');
        const result = await showCardCountDialog(dom.sourceCanvas);
        if (result !== undefined) {
            state.expectedCardCount = result;
            updateSettingsSummary();
        } else {
            return; // User cancelled
        }
    }

    const totalCards = state.detectedCards.length + state.rectCards.length;
    if (totalCards > 0) {
        const proceed = await showConfirm(`You have ${totalCards} card${totalCards !== 1 ? 's' : ''}. Auto-detect will unselect all of them. Continue?`);
        if (!proceed) return;
    }

    cancelRectMeasure();

    dom.processButton.disabled    = true;
    dom.processButton.textContent = "Processing...";

    const modeBefore = state.editMode;
    const beforeSnap = captureSnapshot(modeBefore);

    setTimeout(async () => {
        try {
            if (state.detectionEngine === 'ai') {
                const { detectCardsML } = await import('./ml-detector.js');
                const count = await detectCardsML();
                if (count === 0) {
                    await showAlert("No cards detected by AI. Try OpenCV mode in Settings.");
                } else {
                    // Similar post-processing as OpenCV
                    if (state.editMode === 'freeform') {
                        state.selectedPoint = state.detectedCards[0][0];
                        scrollToCorner(state.selectedPoint, 0);
                    } else if (state.editMode === 'rect' && state.selectedRectCardIndex >= 0) {
                        const c = state.rectCards[state.selectedRectCardIndex];
                        scrollToRectCard(c, getRectCardCorners(c));
                    }
                    state.userEditedCoords = false;
                    import('./ini-handler.js').then(m => m.saveCurrentToDatabase(true, false));
                    redraw();
                }
            } else if (state.detectionEngine === 'hough') {
                const { detectCardsHough } = await import('./hough-detector.js');
                await detectCardsHough();
                state.userEditedCoords = false;
            } else {
                await detectCards();
                state.userEditedCoords = false;
            }

            const afterSnap = captureSnapshot(modeBefore);
            if (!snapshotsEqual(beforeSnap, afterSnap, modeBefore)) {
                pushSnapshot(beforeSnap, 'auto-detect', modeBefore);
            }
        } catch (err) {
            console.error("Processing Error:", err);
            await showAlert("An error occurred during card detection.");
        } finally {
            dom.processButton.disabled    = false;
            dom.processButton.textContent = "Auto-Detect";
            updateButtonStates();
            // Focus canvas so keyboard navigation works immediately
            dom.canvas.focus({ preventScroll: true });
        }
    }, 50);
}
