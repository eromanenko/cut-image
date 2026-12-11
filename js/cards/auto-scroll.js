import { state } from './state.js';
import { dom } from './dom.js';
import { redraw } from './renderer.js';
import { moveRectCard } from './rect-mode.js';
import { getPadding } from './utils.js';

let autoScrollRaf = null;
let lastMouseClientX = 0;
let lastMouseClientY = 0;
const SCROLL_ZONE = 80;
const SCROLL_MAX  = 20;

export function updateAutoScrollMousePos(clientX, clientY) {
    lastMouseClientX = clientX;
    lastMouseClientY = clientY;
}

function getScrollSpeed(distance) {
    const t = 1 - distance / SCROLL_ZONE;
    return Math.round(t * t * SCROLL_MAX);
}

export function autoScrollStep() {
    const isMeasuringRect = Boolean(state.rectMeasureAxis && state.rectMeasureStart);
    const dragging = state.isDraggingPoint || state.isDraggingCard || state.isDraggingRectCard || isMeasuringRect;
    if (!dragging) { autoScrollRaf = null; return; }

    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const cx = lastMouseClientX;
    const cy = lastMouseClientY;

    let dx = 0, dy = 0;
    if (cx < SCROLL_ZONE)            dx = -getScrollSpeed(cx);
    else if (cx > vw - SCROLL_ZONE)  dx =  getScrollSpeed(vw - cx);
    if (cy < SCROLL_ZONE)            dy = -getScrollSpeed(cy);
    else if (cy > vh - SCROLL_ZONE)  dy =  getScrollSpeed(vh - cy);

    if (dx !== 0 || dy !== 0) {
        const prevScrollX = window.scrollX;
        const prevScrollY = window.scrollY;
        window.scrollBy(dx, dy);
        const actualDx = window.scrollX - prevScrollX;
        const actualDy = window.scrollY - prevScrollY;
        if (actualDx !== 0 || actualDy !== 0) {
            const scaleX = dom.canvas.getBoundingClientRect().width  / dom.canvas.width;
            const scaleY = dom.canvas.getBoundingClientRect().height / dom.canvas.height;
            const moveX = actualDx / scaleX;
            const moveY = actualDy / scaleY;

            if (state.isDraggingPoint && state.draggedPoint) {
                state.draggedPoint.x = Math.max(0, Math.min(dom.canvas.width,  state.draggedPoint.x + moveX));
                state.draggedPoint.y = Math.max(0, Math.min(dom.canvas.height, state.draggedPoint.y + moveY));
                redraw();
            } else if (state.isDraggingCard && state.draggedCard) {
                for (const pt of state.draggedCard) {
                    pt.x = Math.max(0, Math.min(dom.canvas.width,  pt.x + moveX));
                    pt.y = Math.max(0, Math.min(dom.canvas.height, pt.y + moveY));
                }
                state.dragStartX += moveX;
                state.dragStartY += moveY;
                redraw();
            } else if (state.isDraggingRectCard) {
                const card = state.rectCards[state.draggedRectCardIndex];
                if (card) {
                    moveRectCard(card, moveX, moveY);
                    state.dragRectStartX += moveX;
                    state.dragRectStartY += moveY;
                    redraw();
                }
            } else if (isMeasuringRect && state.rectMeasureEnd) {
                const pad = getPadding();
                const imgW = dom.sourceCanvas ? dom.sourceCanvas.width : dom.canvas.width;
                const imgH = dom.sourceCanvas ? dom.sourceCanvas.height : dom.canvas.height;
                const nextX = Math.max(-pad.x, Math.min(imgW + pad.x, state.rectMeasureEnd.x + moveX));
                const nextY = Math.max(-pad.y, Math.min(imgH + pad.y, state.rectMeasureEnd.y + moveY));
                state.rectMeasureEnd = { x: nextX, y: nextY };
                state.currentMousePos = { x: nextX, y: nextY };
                redraw();
            }
        }
    }

    autoScrollRaf = requestAnimationFrame(autoScrollStep);
}

export function startAutoScroll() {
    if (!autoScrollRaf) autoScrollRaf = requestAnimationFrame(autoScrollStep);
}

export function stopAutoScroll() {
    if (autoScrollRaf) { cancelAnimationFrame(autoScrollRaf); autoScrollRaf = null; }
}
