import { dom } from './dom.js';
import { state } from './state.js';

export function hexToRgb(hex) {
    let r = parseInt(hex.slice(1, 3), 16);
    let g = parseInt(hex.slice(3, 5), 16);
    let b = parseInt(hex.slice(5, 7), 16);
    return { r, g, b };
}

export function getRenderScale() {
    if (!dom.canvas || dom.canvas.clientWidth === 0) return 1;
    return dom.canvas.width / dom.canvas.clientWidth;
}

/**
 * Get current canvas padding (px). Reads from DOM inputs.
 * Returns image-pixel coordinates offset.
 */
export function getPadding() {
    const px = parseInt(dom.paddingX?.value) || 0;
    const py = parseInt(dom.paddingY?.value) || 0;
    return { x: px, y: py };
}

export function getMousePos(event) {
    const rect = dom.canvas.getBoundingClientRect();
    const scaleX = dom.canvas.width / rect.width;
    const scaleY = dom.canvas.height / rect.height;
    const pad = getPadding();
    // Return image-relative coordinates (subtracting padding offset)
    return {
        x: (event.clientX - rect.left) * scaleX - pad.x,
        y: (event.clientY - rect.top) * scaleY - pad.y
    };
}

export function findPointNear(x, y) {
    let closest = null;
    const scale = getRenderScale();
    let minDistance = 20 * scale;
    for (const card of state.detectedCards) {
        for (const pt of card) {
            const dist = Math.hypot(pt.x - x, pt.y - y);
            if (dist < minDistance) {
                minDistance = dist;
                closest = pt;
            }
        }
    }
    return closest;
}

export function findCardContaining(x, y) {
    for (const card of state.detectedCards) {
        dom.ctx.beginPath();
        dom.ctx.moveTo(card[0].x, card[0].y);
        for (let j = 1; j < card.length; j++) {
            dom.ctx.lineTo(card[j].x, card[j].y);
        }
        dom.ctx.closePath();
        if (dom.ctx.isPointInPath(x, y)) {
            return card;
        }
    }
    return null;
}

/**
 * Order 4 quad corners clockwise starting from top-left (smallest x + y).
 * Preserves the original point object references. Non-4-point arrays are
 * returned as a shallow copy in their original order.
 */
export function orderPoints(pts) {
    if (!pts || pts.length !== 4) return pts ? [...pts] : [];

    const cx = (pts[0].x + pts[1].x + pts[2].x + pts[3].x) / 4;
    const cy = (pts[0].y + pts[1].y + pts[2].y + pts[3].y) / 4;

    // Sort clockwise around centroid (screen coords: x right, y down => ascending atan2 is CW)
    const sorted = [...pts].sort((a, b) =>
        Math.atan2(a.y - cy, a.x - cx) - Math.atan2(b.y - cy, b.x - cx)
    );

    // Rotate so index 0 is the corner with the smallest x + y (top-left)
    let tlIdx = 0;
    let minSum = sorted[0].x + sorted[0].y;
    for (let i = 1; i < 4; i++) {
        const sum = sorted[i].x + sorted[i].y;
        if (sum < minSum || (sum === minSum && sorted[i].y < sorted[tlIdx].y)) {
            minSum = sum;
            tlIdx = i;
        }
    }

    return [
        sorted[tlIdx],
        sorted[(tlIdx + 1) % 4],
        sorted[(tlIdx + 2) % 4],
        sorted[(tlIdx + 3) % 4],
    ];
}

/**
 * Re-order a 4-point quad array in place (TL, TR, BR, BL) while keeping
 * the same point object references so selectedPoint/hoveredPoint stay valid.
 * N-gons (length !== 4) are left untouched.
 */
export function orderPointsInPlace(pts) {
    if (!pts || pts.length !== 4) return pts;
    const ordered = orderPoints(pts);
    for (let i = 0; i < 4; i++) {
        pts[i] = ordered[i];
    }
    return pts;
}

export function sortDetectedCards() {
    if (state.detectedCards.length <= 1) return;

    state.detectedCards.sort((cardA, cardB) => {
        let cyA = cardA.reduce((sum, p) => sum + p.y, 0) / cardA.length;
        let cyB = cardB.reduce((sum, p) => sum + p.y, 0) / cardB.length;
        let cxA = cardA.reduce((sum, p) => sum + p.x, 0) / cardA.length;
        let cxB = cardB.reduce((sum, p) => sum + p.x, 0) / cardB.length;

        let minY_A = Math.min(...cardA.map(p => p.y));
        let maxY_A = Math.max(...cardA.map(p => p.y));
        let hA = maxY_A - minY_A;

        if (Math.abs(cyA - cyB) < hA * 0.5) {
            return cxA - cxB;
        }
        return cyA - cyB;
    });
}

export function getPolygonArea(pts) {
    let area = 0;
    for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
        area += (pts[j].x + pts[i].x) * (pts[j].y - pts[i].y);
    }
    return Math.abs(area / 2);
}

/**
 * Measures a 4-corner card: averages opposite sides, returns short/long side
 * in px and mm (using the current DPI). Returns null for non-quads.
 */
export function measureQuadMm(pts, dpi) {
    if (!pts || pts.length !== 4) return null;
    const dist = (a, b) => Math.hypot(b.x - a.x, b.y - a.y);
    const avgW = (dist(pts[0], pts[1]) + dist(pts[2], pts[3])) / 2;
    const avgH = (dist(pts[1], pts[2]) + dist(pts[3], pts[0])) / 2;
    return sizePxToMm(Math.min(avgW, avgH), Math.max(avgW, avgH), dpi);
}

export function sizePxToMm(pxW, pxH, dpi) {
    const w = Math.min(pxW, pxH);
    const h = Math.max(pxW, pxH);
    return { mmW: (w * 25.4) / dpi, mmH: (h * 25.4) / dpi };
}
