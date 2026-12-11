import { state } from './state.js';
import { dom } from './dom.js';
import { redraw } from './renderer.js';
import { saveCurrentToDatabase } from './ini-handler.js';
import { updateButtonStates, scrollToCorner, scrollToRectCard, cancelRectMeasure } from './ui.js';
import { getRectCardCorners } from './rect-mode.js';
import { showToast } from '../dialogs.js';

export const MAX_HISTORY = 50;

export function clearHistory() {
    state.history = {
        freeform: { undo: [], redo: [] },
        rect: { undo: [], redo: [] },
        openStep: null,
    };
}

export function closeOpenStep() {
    state.history.openStep = null;
}

export function captureSnapshot(mode = state.editMode) {
    if (mode === 'rect') {
        return {
            cards: state.rectCards.map(c => ({ x: c.x, y: c.y, angle: c.angle })),
            rectWidth: state.rectWidth,
            rectHeight: state.rectHeight,
            rectSkew: state.rectSkew,
            selectedCardIdx: state.selectedRectCardIndex,
            selectedCornerIdx: 0,
            userEditedCoords: state.userEditedCoords,
        };
    }

    let selectedCardIdx = -1;
    let selectedCornerIdx = 0;
    if (state.selectedPoint) {
        selectedCardIdx = state.detectedCards.findIndex(c => c.includes(state.selectedPoint));
        if (selectedCardIdx !== -1) {
            selectedCornerIdx = state.detectedCards[selectedCardIdx].indexOf(state.selectedPoint);
        }
    }

    return {
        cards: state.detectedCards.map(card => card.map(pt => ({ x: pt.x, y: pt.y }))),
        selectedCardIdx,
        selectedCornerIdx,
        userEditedCoords: state.userEditedCoords,
    };
}

export function snapshotsEqual(a, b, mode = state.editMode) {
    if (!a || !b) return false;
    if (a.cards.length !== b.cards.length) return false;
    if (mode === 'rect') {
        if (a.rectWidth !== b.rectWidth || a.rectHeight !== b.rectHeight || a.rectSkew !== b.rectSkew) return false;
        for (let i = 0; i < a.cards.length; i++) {
            const ca = a.cards[i];
            const cb = b.cards[i];
            if (ca.x !== cb.x || ca.y !== cb.y || ca.angle !== cb.angle) return false;
        }
        return true;
    }
    for (let i = 0; i < a.cards.length; i++) {
        const ca = a.cards[i];
        const cb = b.cards[i];
        if (ca.length !== cb.length) return false;
        for (let j = 0; j < ca.length; j++) {
            if (ca[j].x !== cb[j].x || ca[j].y !== cb[j].y) return false;
        }
    }
    return true;
}

export function pushSnapshot(snapshot, label, mode = state.editMode) {
    const bucket = state.history[mode];
    if (!bucket) return;
    bucket.undo.push({ ...snapshot, label });
    if (bucket.undo.length > MAX_HISTORY) {
        bucket.undo.shift();
    }
    bucket.redo = [];
    state.history.openStep = null;
}

/**
 * Record a discrete (non-mergeable) edit step before mutating state.
 */
export function recordStep(label, mode = state.editMode) {
    pushSnapshot(captureSnapshot(mode), label, mode);
}

function sameOpenStep(a, b) {
    if (!a || !b) return false;
    return a.mode === b.mode &&
        a.kind === b.kind &&
        a.cardIdx === b.cardIdx &&
        (a.cornerIdx ?? null) === (b.cornerIdx ?? null);
}

/**
 * Record a mergeable move step (corner move, edge move, card move/rotate).
 * Consecutive moves of the same target merge into one undo step until
 * the user switches target or performs another action.
 */
export function recordMoveStep(stepKey, label, preCapturedSnapshot = null) {
    const mode = stepKey.mode || state.editMode;
    const normalizedKey = {
        mode,
        kind: stepKey.kind,
        cardIdx: stepKey.cardIdx,
        cornerIdx: stepKey.cornerIdx ?? null,
    };

    if (sameOpenStep(state.history.openStep, normalizedKey)) {
        return;
    }

    const snap = preCapturedSnapshot || captureSnapshot(mode);
    const bucket = state.history[mode];
    if (!bucket) return;
    bucket.undo.push({ ...snap, label });
    if (bucket.undo.length > MAX_HISTORY) {
        bucket.undo.shift();
    }
    bucket.redo = [];
    state.history.openStep = normalizedKey;
}

function isCanvasPointVisible(x, y) {
    if (!dom.canvas || dom.canvas.width === 0 || dom.canvas.height === 0) return true;
    const rect = dom.canvas.getBoundingClientRect();
    const scaleX = rect.width / dom.canvas.width;
    const scaleY = rect.height / dom.canvas.height;
    const vpX = rect.left + x * scaleX;
    const vpY = rect.top + y * scaleY;

    const stickyEl = dom.canvas.closest('.tab-content')?.querySelector('.sticky-controls');
    const stickyH = stickyEl ? stickyEl.getBoundingClientRect().height : 0;
    const margin = 20;

    return vpX >= margin &&
        vpX <= window.innerWidth - margin &&
        vpY >= stickyH + margin &&
        vpY <= window.innerHeight - margin;
}

function findFirstChangedCardIdx(prevCards, nextCards, mode) {
    const minLen = Math.min(prevCards.length, nextCards.length);
    for (let i = 0; i < minLen; i++) {
        if (mode === 'rect') {
            const a = prevCards[i];
            const b = nextCards[i];
            if (a.x !== b.x || a.y !== b.y || a.angle !== b.angle) return i;
        } else {
            const a = prevCards[i];
            const b = nextCards[i];
            if (a.length !== b.length) return i;
            for (let j = 0; j < a.length; j++) {
                if (a[j].x !== b[j].x || a[j].y !== b[j].y) return i;
            }
        }
    }
    if (nextCards.length > prevCards.length) return prevCards.length;
    return -1;
}

function applySnapshot(target, mode, prevCards) {
    // Clear transient interaction references (they point to old objects)
    state.isDraggingPoint = false;
    state.draggedPoint = null;
    state.hoveredPoint = null;
    state.hoveredCard = null;
    state.isDraggingCard = false;
    state.draggedCard = null;
    state.isDraggingRectCard = false;
    state.draggedRectCardIndex = -1;
    state.hoveredRectCardIndex = -1;

    if (state.isDrawingPolygon) {
        state.isDrawingPolygon = false;
        state.draftPolygon = [];
        if (dom.drawShapeBtn) dom.drawShapeBtn.classList.remove('active');
    }
    cancelRectMeasure();

    if (mode === 'rect') {
        if (typeof target.rectWidth === 'number') {
            state.rectWidth = target.rectWidth;
            if (dom.rectWidthPx) dom.rectWidthPx.value = target.rectWidth > 0 ? target.rectWidth : '';
        }
        if (typeof target.rectHeight === 'number') {
            state.rectHeight = target.rectHeight;
            if (dom.rectHeightPx) dom.rectHeightPx.value = target.rectHeight > 0 ? target.rectHeight : '';
        }
        if (typeof target.rectSkew === 'number') {
            state.rectSkew = target.rectSkew;
            if (dom.rectSkewPx) dom.rectSkewPx.value = target.rectSkew;
        }
        state.rectCards = target.cards.map(c => ({ x: c.x, y: c.y, angle: c.angle }));
        let selIdx = target.selectedCardIdx;
        if (selIdx < 0 || selIdx >= state.rectCards.length) {
            selIdx = findFirstChangedCardIdx(prevCards, state.rectCards, 'rect');
        }
        state.selectedRectCardIndex = selIdx;

        if (selIdx >= 0 && selIdx < state.rectCards.length) {
            const card = state.rectCards[selIdx];
            const corners = getRectCardCorners(card);
            const cx = corners.reduce((s, p) => s + p.x, 0) / 4;
            const cy = corners.reduce((s, p) => s + p.y, 0) / 4;
            if (!isCanvasPointVisible(cx, cy)) {
                scrollToRectCard(card, corners);
            }
        }
    } else {
        state.detectedCards = target.cards.map(card => card.map(pt => ({ x: pt.x, y: pt.y })));
        let selCardIdx = target.selectedCardIdx;
        let selCornerIdx = target.selectedCornerIdx;
        if (selCardIdx < 0 || selCardIdx >= state.detectedCards.length) {
            selCardIdx = findFirstChangedCardIdx(prevCards, state.detectedCards, 'freeform');
            selCornerIdx = 0;
        }
        if (selCardIdx >= 0 && selCardIdx < state.detectedCards.length) {
            const card = state.detectedCards[selCardIdx];
            const ci = (selCornerIdx >= 0 && selCornerIdx < card.length) ? selCornerIdx : 0;
            state.selectedPoint = card[ci];
            if (!isCanvasPointVisible(state.selectedPoint.x, state.selectedPoint.y)) {
                scrollToCorner(state.selectedPoint, ci);
            }
        } else {
            state.selectedPoint = null;
        }
    }

    state.userEditedCoords = target.userEditedCoords;
    saveCurrentToDatabase(true, false);
    updateButtonStates();
    redraw();
}

export function undo() {
    if (!state.isImageLoaded) return false;
    const mode = state.editMode;
    const bucket = state.history[mode];
    if (!bucket || bucket.undo.length === 0) return false;

    state.history.openStep = null;
    const target = bucket.undo.pop();
    const current = captureSnapshot(mode);
    bucket.redo.push({ ...current, label: target.label });

    applySnapshot(target, mode, current.cards);
    showToast(`Undo: ${target.label}`);
    return true;
}

export function redo() {
    if (!state.isImageLoaded) return false;
    const mode = state.editMode;
    const bucket = state.history[mode];
    if (!bucket || bucket.redo.length === 0) return false;

    state.history.openStep = null;
    const target = bucket.redo.pop();
    const current = captureSnapshot(mode);
    bucket.undo.push({ ...current, label: target.label });

    applySnapshot(target, mode, current.cards);
    showToast(`Redo: ${target.label}`);
    return true;
}
