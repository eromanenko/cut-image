import { state } from './state.js';
import { dom, getTargetSizes } from './dom.js';
import { redraw } from './renderer.js';
import { getMousePos, findPointNear, findCardContaining, getPadding, orderPointsInPlace } from './utils.js';
import { createRectCard, moveRectCard, pointInRectCard } from './rect-mode.js';
import { showAlert, showToast } from '../dialogs.js';
import { startAutoScroll, stopAutoScroll, updateAutoScrollMousePos } from './auto-scroll.js';
import { saveCurrentToDatabase } from './ini-handler.js';
import { updateButtonStates, cancelRectMeasure } from './ui.js';
import { captureSnapshot, recordStep, recordMoveStep, closeOpenStep } from './history.js';

let pendingDrag = null; // { snapshot, stepKey, label, committed }
let isAddingCardDrag = false;

function createFreeformCardAt(cx, cy) {
    const dpi  = parseFloat(dom.dpiInput.value) || 300;
    const targetSizes = getTargetSizes();
    
    let w, h;

    if (state.selectedPoint) {
        const selCard = state.detectedCards.find(c => c.includes(state.selectedPoint));
        if (selCard) {
            const dist = (a, b) => Math.hypot(b.x - a.x, b.y - a.y);
            const w1 = dist(selCard[0], selCard[1]);
            const w2 = dist(selCard[2], selCard[3]);
            const h1 = dist(selCard[1], selCard[2]);
            const h2 = dist(selCard[3], selCard[0]);
            w = (w1 + w2) / 2;
            h = (h1 + h2) / 2;
        }
    }

    if ((!w || !h) && targetSizes.length > 0) {
        const firstSize = targetSizes[0];
        w = (firstSize.w * dpi) / 25.4;
        h = (firstSize.h * dpi) / 25.4;
    }

    if (!w || !h) {
        const phW = 61;
        const phH = 112;
        w = (phW * dpi) / 25.4;
        h = (phH * dpi) / 25.4;
    }

    return [
        { x: cx - w / 2, y: cy - h / 2 },
        { x: cx + w / 2, y: cy - h / 2 },
        { x: cx + w / 2, y: cy + h / 2 },
        { x: cx - w / 2, y: cy + h / 2 },
    ];
}

function handleFreeformMouseDown(pos) {
    if (state.isDrawingPolygon) {
        if (state.draftPolygon.length > 0) {
            const firstPt = state.draftPolygon[0];
            const dist = Math.hypot(pos.x - firstPt.x, pos.y - firstPt.y);
            // If clicked near the first point, close the polygon
            if (dist < 20) {
                if (state.draftPolygon.length >= 3) {
                    recordStep('draw card', 'freeform');
                    const newCard = [...state.draftPolygon];
                    orderPointsInPlace(newCard);
                    state.detectedCards.push(newCard);
                    saveCurrentToDatabase();
                    updateButtonStates();
                }
                state.isDrawingPolygon = false;
                state.draftPolygon = [];
                if (dom.drawShapeBtn) dom.drawShapeBtn.classList.remove('active');
                redraw();
                return;
            }
        }
        state.draftPolygon.push({ x: pos.x, y: pos.y });
        redraw();
        return;
    }

    const hitPoint = findPointNear(pos.x, pos.y);

    if (hitPoint) {
        const cardIdx = state.detectedCards.findIndex(c => c.includes(hitPoint));
        const cornerIdx = cardIdx !== -1 ? state.detectedCards[cardIdx].indexOf(hitPoint) : 0;
        const os = state.history.openStep;
        if (!os || os.mode !== 'freeform' || os.kind !== 'corner' || os.cardIdx !== cardIdx || os.cornerIdx !== cornerIdx) {
            closeOpenStep();
        }
        state.selectedPoint   = hitPoint;
        state.isDraggingPoint = true;
        state.draggedPoint    = hitPoint;
        isAddingCardDrag = false;
        pendingDrag = {
            snapshot: captureSnapshot('freeform'),
            stepKey: { mode: 'freeform', kind: 'corner', cardIdx, cornerIdx },
            label: 'move corner',
            committed: false,
        };
    } else {
        const hitCard = findCardContaining(pos.x, pos.y);
        if (hitCard) {
            const cardIdx = state.detectedCards.indexOf(hitCard);
            const os = state.history.openStep;
            if (!os || os.mode !== 'freeform' || os.kind !== 'card' || os.cardIdx !== cardIdx) {
                closeOpenStep();
            }
            state.isDraggingCard = true;
            state.draggedCard    = hitCard;
            state.dragStartX     = pos.x;
            state.dragStartY     = pos.y;
            state.selectedPoint  = hitCard[0];
            isAddingCardDrag = false;
            pendingDrag = {
                snapshot: captureSnapshot('freeform'),
                stepKey: { mode: 'freeform', kind: 'card', cardIdx },
                label: 'move card',
                committed: false,
            };
        } else {
            recordStep('add card', 'freeform');
            const newCard = createFreeformCardAt(pos.x, pos.y);
            state.detectedCards.push(newCard);
            state.selectedPoint  = newCard[0];
            state.isDraggingCard = true;
            state.draggedCard    = newCard;
            state.dragStartX     = pos.x;
            state.dragStartY     = pos.y;
            isAddingCardDrag = true;
            pendingDrag = null;
        }
    }
}

function handleFreeformMouseMove(pos, e) {
    if (state.isDrawingPolygon) {
        state.currentMousePos = { x: pos.x, y: pos.y };
        redraw();
        return;
    }

    if (state.isDraggingPoint && state.draggedPoint) {
        updateAutoScrollMousePos(e.clientX, e.clientY);
        const pad = getPadding();
        const imgW = dom.sourceCanvas.width;
        const imgH = dom.sourceCanvas.height;
        const nextX = Math.max(-pad.x, Math.min(imgW + pad.x, pos.x));
        const nextY = Math.max(-pad.y, Math.min(imgH + pad.y, pos.y));
        if (nextX !== state.draggedPoint.x || nextY !== state.draggedPoint.y) {
            if (pendingDrag && !pendingDrag.committed) {
                recordMoveStep(pendingDrag.stepKey, pendingDrag.label, pendingDrag.snapshot);
                pendingDrag.committed = true;
            }
            state.draggedPoint.x = nextX;
            state.draggedPoint.y = nextY;
        }
        dom.canvas.style.cursor = 'grabbing';
        startAutoScroll();
        redraw();
    } else if (state.isDraggingCard && state.draggedCard) {
        updateAutoScrollMousePos(e.clientX, e.clientY);
        const dx = pos.x - state.dragStartX;
        const dy = pos.y - state.dragStartY;
        if ((dx !== 0 || dy !== 0) && pendingDrag && !pendingDrag.committed && !isAddingCardDrag) {
            recordMoveStep(pendingDrag.stepKey, pendingDrag.label, pendingDrag.snapshot);
            pendingDrag.committed = true;
        }
        for (const pt of state.draggedCard) {
            const pad = getPadding();
            const imgW = dom.sourceCanvas.width;
            const imgH = dom.sourceCanvas.height;
            pt.x = Math.max(-pad.x, Math.min(imgW + pad.x, pt.x + dx));
            pt.y = Math.max(-pad.y, Math.min(imgH + pad.y, pt.y + dy));
        }
        state.dragStartX = pos.x;
        state.dragStartY = pos.y;
        dom.canvas.style.cursor = 'grabbing';
        startAutoScroll();
        redraw();
    } else {
        state.hoveredPoint = findPointNear(pos.x, pos.y);
        state.hoveredCard  = findCardContaining(pos.x, pos.y);
        dom.canvas.style.cursor =
            state.hoveredPoint ? 'grab' :
            state.hoveredCard  ? 'move' : 'crosshair';
        redraw();
    }
}

async function handleRectMouseDown(pos, e) {
    if (state.rectMeasureAxis) {
        state.rectMeasureStart = { x: pos.x, y: pos.y };
        state.rectMeasureEnd = { x: pos.x, y: pos.y };
        state.currentMousePos = { x: pos.x, y: pos.y };
        return;
    }

    let hitIdx = -1;
    for (let i = state.rectCards.length - 1; i >= 0; i--) {
        if (pointInRectCard(pos.x, pos.y, state.rectCards[i])) {
            hitIdx = i;
            break;
        }
    }

    if (hitIdx !== -1) {
        const os = state.history.openStep;
        if (!os || os.mode !== 'rect' || os.kind !== 'card' || os.cardIdx !== hitIdx) {
            closeOpenStep();
        }
        state.selectedRectCardIndex = hitIdx;
        state.isDraggingRectCard    = true;
        state.draggedRectCardIndex  = hitIdx;
        state.dragRectStartX        = pos.x;
        state.dragRectStartY        = pos.y;
        isAddingCardDrag = false;
        pendingDrag = {
            snapshot: captureSnapshot('rect'),
            stepKey: { mode: 'rect', kind: 'card', cardIdx: hitIdx },
            label: 'move card',
            committed: false,
        };
    } else {
        if (state.rectWidth <= 0 || state.rectHeight <= 0) {
            await showAlert("Please set Width and Height (px) for Rectangle mode first.");
            return;
        }
        recordStep('add card', 'rect');
        const angle = state.selectedRectCardIndex >= 0 && state.rectCards[state.selectedRectCardIndex] 
            ? state.rectCards[state.selectedRectCardIndex].angle 
            : 0;
        const card = createRectCard(pos.x, pos.y, angle);
        state.rectCards.push(card);
        state.selectedRectCardIndex = state.rectCards.length - 1;
        state.isDraggingRectCard   = true;
        state.draggedRectCardIndex = state.selectedRectCardIndex;
        state.dragRectStartX       = pos.x;
        state.dragRectStartY       = pos.y;
        isAddingCardDrag = true;
        pendingDrag = null;
    }
}

function handleRectMouseMove(pos, e) {
    if (state.rectMeasureAxis) {
        state.currentMousePos = { x: pos.x, y: pos.y };
        if (state.rectMeasureStart) {
            state.rectMeasureEnd = { x: pos.x, y: pos.y };
            updateAutoScrollMousePos(e.clientX, e.clientY);
            startAutoScroll();
        }
        dom.canvas.style.cursor = 'crosshair';
        redraw();
        return;
    }

    if (state.isDraggingRectCard) {
        updateAutoScrollMousePos(e.clientX, e.clientY);
        const card = state.rectCards[state.draggedRectCardIndex];
        if (card) {
            const dx = pos.x - state.dragRectStartX;
            const dy = pos.y - state.dragRectStartY;
            if ((dx !== 0 || dy !== 0) && pendingDrag && !pendingDrag.committed && !isAddingCardDrag) {
                recordMoveStep(pendingDrag.stepKey, pendingDrag.label, pendingDrag.snapshot);
                pendingDrag.committed = true;
            }
            moveRectCard(card, dx, dy);
            state.dragRectStartX = pos.x;
            state.dragRectStartY = pos.y;
        }
        dom.canvas.style.cursor = 'grabbing';
        startAutoScroll();
        redraw();
    } else {
        let hoveredIdx = -1;
        for (let i = state.rectCards.length - 1; i >= 0; i--) {
            if (pointInRectCard(pos.x, pos.y, state.rectCards[i])) {
                hoveredIdx = i;
                break;
            }
        }
        state.hoveredRectCardIndex = hoveredIdx;
        dom.canvas.style.cursor    = hoveredIdx !== -1 ? 'move' : 'crosshair';
        redraw();
    }
}

export function handleCanvasMouseDown(e) {
    if (!state.isImageLoaded) return;
    // Only the primary button edits the canvas; right-click is handled by the context menu
    if (e.button !== 0) return;
    dom.canvas.focus({ preventScroll: true });

    const pos = getMousePos(e);

    if (state.editMode === 'rect') {
        handleRectMouseDown(pos, e);
    } else {
        handleFreeformMouseDown(pos);
    }

    updateButtonStates();
    redraw();
}

export function handleCanvasMouseMove(e) {
    if (!state.isImageLoaded) return;
    const pos = getMousePos(e);

    if (state.editMode === 'rect') {
        handleRectMouseMove(pos, e);
    } else {
        handleFreeformMouseMove(pos, e);
    }
}

export function handleGlobalMouseUp() {
    if (state.rectMeasureAxis && state.rectMeasureStart && state.rectMeasureEnd) {
        stopAutoScroll();
        const dist = Math.round(Math.hypot(
            state.rectMeasureEnd.x - state.rectMeasureStart.x,
            state.rectMeasureEnd.y - state.rectMeasureStart.y
        ));
        if (dist >= 5) {
            const axis = state.rectMeasureAxis;
            recordStep(axis === 'w' ? 'measure width' : 'measure height', 'rect');
            if (axis === 'w') {
                state.rectWidth = dist;
                if (dom.rectWidthPx) dom.rectWidthPx.value = dist;
            } else {
                state.rectHeight = dist;
                if (dom.rectHeightPx) dom.rectHeightPx.value = dist;
            }
            const dpi = parseFloat(dom.dpiInput?.value) || 300;
            const mm = (dist * 25.4 / dpi).toFixed(1);
            showToast(`${axis === 'w' ? 'Width' : 'Height'} set: ${dist} px (${mm} mm)`);
            cancelRectMeasure();
            saveCurrentToDatabase();
            updateButtonStates();
            redraw();
        } else {
            state.rectMeasureStart = null;
            state.rectMeasureEnd = null;
            redraw();
        }
        return;
    }

    let coordsChanged = false;
    let reordered = false;
    if (state.isDraggingPoint) {
        if (state.draggedPoint) {
            const card = state.detectedCards.find(c => c.includes(state.draggedPoint));
            if (card && card.length === 4) {
                orderPointsInPlace(card);
                reordered = true;
            }
        }
        state.isDraggingPoint = false;
        state.draggedPoint    = null;
        stopAutoScroll();
        coordsChanged = true;
        if (dom.canvas.matches(':hover')) {
            dom.canvas.style.cursor = state.hoveredPoint ? 'grab' : 'crosshair';
        }
    }
    if (state.isDraggingCard) {
        state.isDraggingCard = false;
        state.draggedCard    = null;
        stopAutoScroll();
        coordsChanged = true;
        if (dom.canvas.matches(':hover')) dom.canvas.style.cursor = 'crosshair';
    }
    if (state.isDraggingRectCard) {
        state.isDraggingRectCard   = false;
        state.draggedRectCardIndex = -1;
        stopAutoScroll();
        coordsChanged = true;
        if (dom.canvas.matches(':hover')) dom.canvas.style.cursor = 'move';
    }
    const actuallyChanged = isAddingCardDrag || (pendingDrag && pendingDrag.committed);
    pendingDrag = null;
    isAddingCardDrag = false;
    if (coordsChanged && actuallyChanged) {
        saveCurrentToDatabase();
        updateButtonStates();
        if (reordered) redraw();
    }
}
