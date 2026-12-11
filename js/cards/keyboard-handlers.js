import { state } from './state.js';
import { dom } from './dom.js';
import { redraw } from './renderer.js';
import { getRectCardCorners, rotateRectCard, moveRectCard } from './rect-mode.js';
import { deleteSelectedCard, deleteSelectedRectCard } from './card-operations.js';
import { saveCurrentToDatabase } from './ini-handler.js';
import { updateButtonStates, scrollToCorner, scrollToRectCard, saveSettingsToStorage, cancelRectMeasure } from './ui.js';
import { getPadding, orderPointsInPlace } from './utils.js';
import { handleAutoDetect } from './cv-detector.js';
import { captureSnapshot, recordStep, recordMoveStep, closeOpenStep, undo, redo } from './history.js';
import { stepImageQueue } from './file-loader.js';

function isAnyModalOpen() {
    if (document.querySelector('#custom-dialogs-container .ce-modal')) return true;
    const modals = [dom.settingsModal, dom.calcModal, dom.iniStatsModal, dom.edgeEnhanceModal];
    return modals.some(m => m && !m.classList.contains('is-hidden'));
}

let isRotatingCard = false;
let rotationDelta = 0;
let rotationTargetCard = null;

export function rotationLoop() {
    if (!isRotatingCard || !rotationTargetCard) return;
    rotateRectCard(rotationTargetCard, rotationDelta);
    redraw();
    requestAnimationFrame(rotationLoop);
}

function handleFreeformKeyDown(e) {
    if ((e.key === "Tab" || e.code === "Slash" || e.key === "/" || e.key === ".") && document.activeElement === dom.canvas) {
        e.preventDefault();

        if (state.detectedCards.length === 0) return;

        if (e.shiftKey) {
            if (!state.selectedPoint) {
                state.selectedPoint = state.detectedCards[0][0];
            } else {
                const cardIdx = state.detectedCards.findIndex(c => c.includes(state.selectedPoint));
                if (cardIdx !== -1) {
                    const cornerIdx = state.detectedCards[cardIdx].indexOf(state.selectedPoint);
                    const len = state.detectedCards[cardIdx].length;
                    state.selectedPoint = state.detectedCards[cardIdx][(cornerIdx + len - 1) % len];
                }
            }
        } else {
            if (!state.selectedPoint) {
                state.selectedPoint = state.detectedCards[0][0];
            } else {
                const cardIdx = state.detectedCards.findIndex(c => c.includes(state.selectedPoint));
                if (cardIdx !== -1) {
                    const cornerIdx = state.detectedCards[cardIdx].indexOf(state.selectedPoint);
                    const len = state.detectedCards[cardIdx].length;
                    state.selectedPoint = state.detectedCards[cardIdx][(cornerIdx + 1) % len];
                }
            }
        }

        const cardIdx = state.detectedCards.findIndex(c => c.includes(state.selectedPoint));
        if (cardIdx !== -1) {
            const cornerIdx = state.detectedCards[cardIdx].indexOf(state.selectedPoint);
            scrollToCorner(state.selectedPoint, cornerIdx);
        }

        closeOpenStep();
        updateButtonStates();
        redraw();
        return;
    }

    if (e.key === "Enter" && document.activeElement === dom.canvas) {
        e.preventDefault();
        if (state.detectedCards.length === 0) return;

        if (!state.selectedPoint) {
            state.selectedPoint = state.detectedCards[0][0];
        } else {
            const cardIdx = state.detectedCards.findIndex(c => c.includes(state.selectedPoint));
            if (e.shiftKey) {
                const prevCardIdx = (cardIdx - 1 + state.detectedCards.length) % state.detectedCards.length;
                state.selectedPoint = state.detectedCards[prevCardIdx][0];
            } else {
                const nextCardIdx = (cardIdx + 1) % state.detectedCards.length;
                state.selectedPoint = state.detectedCards[nextCardIdx][0];
            }
        }

        scrollToCorner(state.selectedPoint, 0);
        closeOpenStep();
        updateButtonStates();
        redraw();
        return;
    }

    if (!state.selectedPoint) return;

    let step = 1;
    let handled = false;
    let dx = 0, dy = 0;

    if (e.key === "ArrowLeft") { dx = -step; handled = true; }
    else if (e.key === "ArrowRight") { dx = step; handled = true; }
    else if (e.key === "ArrowUp") { dy = -step; handled = true; }
    else if (e.key === "ArrowDown") { dy = step; handled = true; }
    else if (e.key === "Delete" || e.key === "Backspace") { deleteSelectedCard(); handled = true; }

    let moved = false;
    if (handled && (dx !== 0 || dy !== 0)) {
        const cardIndex = state.detectedCards.findIndex(card => card.includes(state.selectedPoint));
        const pointIndex = cardIndex !== -1 ? state.detectedCards[cardIndex].indexOf(state.selectedPoint) : 0;
        const beforeSnap = captureSnapshot('freeform');

        const oldX = state.selectedPoint.x;
        const oldY = state.selectedPoint.y;

        const pad = getPadding();
        const imgW = dom.sourceCanvas.width;
        const imgH = dom.sourceCanvas.height;
        state.selectedPoint.x = Math.max(-pad.x, Math.min(imgW + pad.x, state.selectedPoint.x + dx));
        state.selectedPoint.y = Math.max(-pad.y, Math.min(imgH + pad.y, state.selectedPoint.y + dy));

        const actualDx = state.selectedPoint.x - oldX;
        const actualDy = state.selectedPoint.y - oldY;

        if ((e.shiftKey || e.ctrlKey || e.metaKey) && (actualDx !== 0 || actualDy !== 0)) {
            if (cardIndex !== -1) {
                const card = state.detectedCards[cardIndex];
                if (card.length === 4) {
                    if (e.ctrlKey || e.metaKey) {
                        // Move the entire card
                        for (let i = 0; i < 4; i++) {
                            if (i === pointIndex) continue;
                            card[i].x = Math.max(-pad.x, Math.min(imgW + pad.x, card[i].x + actualDx));
                            card[i].y = Math.max(-pad.y, Math.min(imgH + pad.y, card[i].y + actualDy));
                        }
                    } else if (e.shiftKey) {
                        // Move just the edge
                        if (actualDx !== 0) {
                            const partnerXIndex = 3 - pointIndex;
                            card[partnerXIndex].x = Math.max(-pad.x, Math.min(imgW + pad.x, card[partnerXIndex].x + actualDx));
                        }
                        if (actualDy !== 0) {
                            const partnerYIndex = pointIndex ^ 1;
                            card[partnerYIndex].y = Math.max(-pad.y, Math.min(imgH + pad.y, card[partnerYIndex].y + actualDy));
                        }
                    }
                }
            }
        }

        if (actualDx !== 0 || actualDy !== 0) {
            moved = true;
            if (e.ctrlKey || e.metaKey) {
                recordMoveStep({ mode: 'freeform', kind: 'card', cardIdx: cardIndex }, 'move card', beforeSnap);
            } else if (e.shiftKey) {
                recordMoveStep({ mode: 'freeform', kind: 'edge', cardIdx: cardIndex, cornerIdx: pointIndex }, 'move edge', beforeSnap);
            } else {
                recordMoveStep({ mode: 'freeform', kind: 'corner', cardIdx: cardIndex, cornerIdx: pointIndex }, 'move corner', beforeSnap);
            }
            if (cardIndex !== -1 && state.detectedCards[cardIndex].length === 4) {
                orderPointsInPlace(state.detectedCards[cardIndex]);
            }
        }
    }

    if (handled) {
        e.preventDefault();
        redraw();
        if (moved) {
            saveCurrentToDatabase();
            updateButtonStates();
        }
    }
}

function handleRectKeyDown(e) {
    // Navigation: Enter / Shift+Enter (next / prev card)
    if (e.key === "Enter" && document.activeElement === dom.canvas) {
        e.preventDefault();
        if (state.rectCards.length === 0) return;

        if (state.selectedRectCardIndex === -1) {
            state.selectedRectCardIndex = 0;
        } else {
            const n = state.rectCards.length;
            if (e.shiftKey) {
                state.selectedRectCardIndex = (state.selectedRectCardIndex - 1 + n) % n;
            } else {
                state.selectedRectCardIndex = (state.selectedRectCardIndex + 1) % n;
            }
        }

        const card = state.rectCards[state.selectedRectCardIndex];
        const corners = getRectCardCorners(card);
        scrollToRectCard(card, corners);
        closeOpenStep();
        updateButtonStates();
        redraw();
        return;
    }

    // Alt + Arrows: fine-tune global Rect Width / Height (±1 px), or Alt+Shift+Up/Down for Skew
    if (e.altKey && !e.ctrlKey && !e.metaKey) {
        let sizeChanged = false;
        if (e.shiftKey) {
            if (e.key === "ArrowUp") {
                state.rectSkew -= 1;
                if (dom.rectSkewPx) dom.rectSkewPx.value = state.rectSkew;
                sizeChanged = true;
            } else if (e.key === "ArrowDown") {
                state.rectSkew += 1;
                if (dom.rectSkewPx) dom.rectSkewPx.value = state.rectSkew;
                sizeChanged = true;
            }
        } else {
            if (e.key === "ArrowLeft") {
                state.rectWidth = Math.max(1, state.rectWidth - 1);
                if (dom.rectWidthPx) dom.rectWidthPx.value = state.rectWidth;
                sizeChanged = true;
            } else if (e.key === "ArrowRight") {
                state.rectWidth += 1;
                if (dom.rectWidthPx) dom.rectWidthPx.value = state.rectWidth;
                sizeChanged = true;
            } else if (e.key === "ArrowUp") {
                state.rectHeight = Math.max(1, state.rectHeight - 1);
                if (dom.rectHeightPx) dom.rectHeightPx.value = state.rectHeight;
                sizeChanged = true;
            } else if (e.key === "ArrowDown") {
                state.rectHeight += 1;
                if (dom.rectHeightPx) dom.rectHeightPx.value = state.rectHeight;
                sizeChanged = true;
            }
        }
        if (sizeChanged) {
            e.preventDefault();
            redraw();
            saveCurrentToDatabase();
        }
        return;
    }

    if (state.selectedRectCardIndex === -1) return;

    const card = state.rectCards[state.selectedRectCardIndex];

    if (e.code === 'Slash') {
        e.preventDefault();
        if (e.repeat) return; // ignore auto-repeat, we handle it smoothly

        const delta = e.shiftKey ? -0.05 : 0.05;
        recordMoveStep({ mode: 'rect', kind: 'card', cardIdx: state.selectedRectCardIndex }, 'rotate card');
        // immediate first step
        rotateRectCard(card, delta);
        updateButtonStates();
        redraw();

        isRotatingCard = true;
        rotationDelta = delta;
        rotationTargetCard = card;

        // start continuous rotation after a small delay
        setTimeout(() => {
            if (isRotatingCard) requestAnimationFrame(rotationLoop);
        }, 200);
        return;
    }

    // Arrow keys: move card
    let step = (e.ctrlKey || e.metaKey) ? 10 : 1;
    let dx = 0, dy = 0;
    let handled = false;

    if (e.key === "ArrowLeft") { dx = -step; handled = true; }
    else if (e.key === "ArrowRight") { dx = step; handled = true; }
    else if (e.key === "ArrowUp") { dy = -step; handled = true; }
    else if (e.key === "ArrowDown") { dy = step; handled = true; }
    else if (e.key === "Delete" || e.key === "Backspace") {
        deleteSelectedRectCard();
        handled = true;
    }

    if (handled && (dx !== 0 || dy !== 0)) {
        recordMoveStep({ mode: 'rect', kind: 'card', cardIdx: state.selectedRectCardIndex }, 'move card');
        moveRectCard(card, dx, dy);
    }

    if (handled) {
        e.preventDefault();
        redraw();
        if (dx !== 0 || dy !== 0) {
            saveCurrentToDatabase();
            updateButtonStates();
        }
    }
}

export function handleGlobalKeyDown(e) {
    if (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA' || e.target.tagName === 'SELECT') return;
    const tabCards = document.getElementById("tab-cards");
    if (tabCards && !tabCards.classList.contains("active")) return;

    if (state.editMode === 'rect' && state.rectMeasureAxis && e.key === 'Escape') {
        cancelRectMeasure();
        redraw();
        e.preventDefault();
        return;
    }

    if (state.isDrawingPolygon) {
        if ((e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && e.code === 'KeyZ') {
            if (state.draftPolygon.length > 0) {
                state.draftPolygon.pop();
                redraw();
            }
            e.preventDefault();
            return;
        }
        if (e.key === "Escape") {
            state.isDrawingPolygon = false;
            state.draftPolygon = [];
            if (dom.drawShapeBtn) dom.drawShapeBtn.classList.remove('active');
            dom.canvas.style.cursor = 'crosshair';
            redraw();
            e.preventDefault();
            return;
        }
        if (e.key === "Enter") {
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
            dom.canvas.style.cursor = 'crosshair';
            redraw();
            e.preventDefault();
            return;
        }
    }

    // Undo / Redo shortcuts (Ctrl+Z, Ctrl+Shift+Z, Ctrl+Y; match on e.code for Cyrillic layouts)
    if ((e.ctrlKey || e.metaKey) && !e.altKey && !isAnyModalOpen()) {
        if (e.code === 'KeyZ') {
            e.preventDefault();
            if (e.shiftKey) redo();
            else undo();
            return;
        }
        if (e.code === 'KeyY' && !e.shiftKey) {
            e.preventDefault();
            redo();
            return;
        }
    }

    // Global shortcuts (both modes)
    if (!e.ctrlKey && !e.metaKey && !e.altKey) {
        const key = e.key.toLowerCase();
        const code = e.code;
        if (key === 'o' || key === 'о' || code === 'KeyO') { dom.fileInput.click(); e.preventDefault(); return; }
        if (e.key === 'PageUp' || code === 'BracketLeft') {
            if (state.imageQueue.length >= 2) {
                e.preventDefault();
                stepImageQueue(-1);
                return;
            }
        }
        if (e.key === 'PageDown' || code === 'BracketRight') {
            if (state.imageQueue.length >= 2) {
                e.preventDefault();
                stepImageQueue(1);
                return;
            }
        }
        if (key === 'a' || key === 'ф' || code === 'KeyA') { if (!dom.processButton.disabled) handleAutoDetect(e); e.preventDefault(); return; }
        if (key === 's' || key === 'і' || key === 'ы' || code === 'KeyS') { if (!dom.downloadButton.disabled) dom.downloadButton.click(); e.preventDefault(); return; }
        if (key === 'z' || key === 'я' || code === 'KeyZ') {
            if (dom.zoomCheckbox) {
                dom.zoomCheckbox.checked = !dom.zoomCheckbox.checked;
                dom.zoomCheckbox.dispatchEvent(new Event('change'));
            }
            return;
        }
        if (key === 'd' || key === 'в' || code === 'KeyD') {
            state.showDimensions = !state.showDimensions;
            if (dom.dimensionsCheckbox) dom.dimensionsCheckbox.checked = state.showDimensions;
            saveSettingsToStorage();
            redraw();
            import('../dialogs.js').then(d => d.showToast(`Dimensions: ${state.showDimensions ? 'on' : 'off'}`));
            e.preventDefault();
            return;
        }
        if (key === 'm' || key === 'ь' || code === 'KeyM') {
            if (dom.minimapCheckbox) {
                dom.minimapCheckbox.checked = !dom.minimapCheckbox.checked;
                dom.minimapCheckbox.dispatchEvent(new Event('change'));
            }
            return;
        }
        if (key === 'c' || key === 'с' || code === 'KeyC') {
            const colors = ['#000000', '#ffffff', '#808080', '#00ff00', '#0000ff', '#ff0000'];
            const currentIndex = colors.indexOf(dom.lineColor.value.toLowerCase());
            const nextIndex = currentIndex === -1 ? 0 : (currentIndex + 1) % colors.length;
            dom.lineColor.value = colors[nextIndex];
            saveSettingsToStorage();
            redraw();
            e.preventDefault();
            return;
        }
        if (key === '+' || key === '=') {
            if (state.editMode === 'rect') {
                state.rectZoomLevel = Math.min(10, Math.round((state.rectZoomLevel + 0.5) * 10) / 10);
            } else {
                state.zoomLevel = Math.min(10, Math.round((state.zoomLevel + 0.5) * 10) / 10);
            }
            redraw(); return;
        }
        if (key === '-' || key === '_') {
            if (state.editMode === 'rect') {
                state.rectZoomLevel = Math.max(1, Math.round((state.rectZoomLevel - 0.5) * 10) / 10);
            } else {
                state.zoomLevel = Math.max(1, Math.round((state.zoomLevel - 0.5) * 10) / 10);
            }
            redraw(); return;
        }
        if (key >= '0' && key <= '9') {
            const count = key === '0' ? null : parseInt(key, 10);

            // If card count dialog is open, we should close it by simulating a click
            const btn = document.querySelector(`.count-btn[data-count="${key === '0' ? 'null' : key}"]`);
            if (btn) {
                btn.click();
            } else {
                state.expectedCardCount = count;
                import('./ui.js').then(ui => ui.updateSettingsSummary());
                import('../dialogs.js').then(d => d.showToast(count === null ? 'Auto card count' : `Expected cards: ${count}`));
            }
            e.preventDefault(); return;
        }
    }

    if (!state.isImageLoaded) return;

    if (state.editMode === 'rect') {
        handleRectKeyDown(e);
        return;
    }

    handleFreeformKeyDown(e);
}

export function handleGlobalKeyUp(e) {
    if (e.code === 'Slash') {
        if (isRotatingCard) {
            isRotatingCard = false;
            saveCurrentToDatabase();
        }
    }
}
