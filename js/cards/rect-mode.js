import { state } from './state.js';

// ---------------------------------------------------------------------------
// Core geometry
// ---------------------------------------------------------------------------

/**
 * Rotate a single point around a center by angleRad radians.
 */
function rotatePoint(pt, center, angleRad) {
    const cos = Math.cos(angleRad);
    const sin = Math.sin(angleRad);
    const dx = pt.x - center.x;
    const dy = pt.y - center.y;
    return {
        x: center.x + dx * cos - dy * sin,
        y: center.y + dx * sin + dy * cos,
    };
}

/**
 * Return the geometric center of a rect-mode card (in canvas coordinates).
 * The unrotated parallelogram TL is at (card.x, card.y), so the center lies at:
 *   cx = card.x + W/2
 *   cy = card.y + S/2 + H/2
 * where W=rectWidth, H=rectHeight, S=rectSkew.
 */
export function getRectCardCenter(card) {
    const W = state.rectWidth;
    const H = state.rectHeight;
    const S = state.rectSkew;
    return {
        x: card.x + W / 2,
        y: card.y + S / 2 + H / 2,
    };
}

/**
 * Compute the 4 canvas corners of a rect-mode card.
 * Corner order: [TL, TR, BR, BL] — same convention as freeform mode.
 *
 * Unrotated parallelogram:
 *   TL = (x,      y          )
 *   TR = (x + W,  y + S      )
 *   BR = (x + W,  y + S + H  )
 *   BL = (x,      y + H      )
 * Then the whole shape is rotated by card.angle° around the center.
 */
export function getRectCardCorners(card) {
    const W = state.rectWidth;
    const H = state.rectHeight;
    const S = state.rectSkew;

    const unrotated = [
        { x: card.x,     y: card.y         },  // TL
        { x: card.x + W, y: card.y + S     },  // TR
        { x: card.x + W, y: card.y + S + H },  // BR
        { x: card.x,     y: card.y + H     },  // BL
    ];

    if (card.angle === 0) return unrotated;

    const center = getRectCardCenter(card);
    const angleRad = (card.angle * Math.PI) / 180;
    return unrotated.map(pt => rotatePoint(pt, center, angleRad));
}

// ---------------------------------------------------------------------------
// Card CRUD helpers
// ---------------------------------------------------------------------------

/**
 * Create a new rect-mode card whose *center* sits at (cx, cy).
 */
export function createRectCard(cx, cy, angle = 0) {
    const W = state.rectWidth;
    const H = state.rectHeight;
    const S = state.rectSkew;
    return {
        x: cx - W / 2,
        y: cy - S / 2 - H / 2,
        angle: angle,
    };
}

/** Translate a rect-mode card by (dx, dy). */
export function moveRectCard(card, dx, dy) {
    card.x += dx;
    card.y += dy;
}

/**
 * Rotate a rect-mode card by deltaDeg degrees around its own center.
 * The center remains fixed, so (card.x, card.y) shifts correspondingly.
 */
export function rotateRectCard(card, deltaDeg) {
    const oldCenter = getRectCardCenter(card);
    card.angle = (card.angle + deltaDeg) % 360;
    // After the angle changes the stored (x,y) — which is the TL of the
    // *unrotated* parallelogram — must be recalculated so the visual center
    // stays in the same place.
    const newCenter = getRectCardCenter(card);
    card.x += oldCenter.x - newCenter.x;
    card.y += oldCenter.y - newCenter.y;
}

// ---------------------------------------------------------------------------
// Hit-testing
// ---------------------------------------------------------------------------

/** Ray-casting polygon point-in-polygon test. */
function pointInPolygon(px, py, poly) {
    let inside = false;
    const n = poly.length;
    for (let i = 0, j = n - 1; i < n; j = i++) {
        const xi = poly[i].x, yi = poly[i].y;
        const xj = poly[j].x, yj = poly[j].y;
        if (((yi > py) !== (yj > py)) &&
            (px < ((xj - xi) * (py - yi)) / (yj - yi) + xi)) {
            inside = !inside;
        }
    }
    return inside;
}

/**
 * Returns true if canvas point (px, py) is inside the given rect-mode card.
 */
export function pointInRectCard(px, py, card) {
    return pointInPolygon(px, py, getRectCardCorners(card));
}

// ---------------------------------------------------------------------------
// CV-detector helper
// ---------------------------------------------------------------------------

/**
 * Given 4 detected corner points (TL, TR, BR, BL order from freeform detector),
 * produce a rect-mode card { x, y, angle } that best fits them, using the
 * current global rectWidth / rectHeight / rectSkew dimensions.
 */
export function fitRectCardToDetected(corners4pts) {
    // Center of the detected quad
    const cx = corners4pts.reduce((s, p) => s + p.x, 0) / 4;
    const cy = corners4pts.reduce((s, p) => s + p.y, 0) / 4;

    // Angle from the top edge TL→TR
    const tl = corners4pts[0];
    const tr = corners4pts[1];
    const bl = corners4pts[3];
    
    let angle = Math.atan2(tr.y - tl.y, tr.x - tl.x) * 180 / Math.PI;

    const W = state.rectWidth;
    const H = state.rectHeight;
    const S = state.rectSkew;

    // Check if we need to rotate by 90 degrees due to orientation mismatch
    // (e.g. card on image is landscape, but user set W < H portrait)
    const distW = Math.hypot(tr.x - tl.x, tr.y - tl.y);
    const distH = Math.hypot(bl.x - tl.x, bl.y - tl.y);
    
    // We consider it landscape if width > height
    const detectedIsLandscape = distW > distH;
    const rectIsLandscape = W > H;
    
    if (detectedIsLandscape !== rectIsLandscape) {
        // Rotate by 90 degrees to align the rect bounding box with the detected quad
        angle += 90;
    }

    const card = { x: cx - W / 2, y: cy - S / 2 - H / 2, angle };
    // Compensate so center of the *new* card lands exactly at (cx, cy)
    const center = getRectCardCenter(card);
    card.x += cx - center.x;
    card.y += cy - center.y;
    return card;
}


export function sortRectCards() {
    if (state.rectCards.length <= 1) return;
    const selectedCard = state.selectedRectCardIndex >= 0
        ? state.rectCards[state.selectedRectCardIndex] : null;
    const draggedCard = state.draggedRectCardIndex >= 0
        ? state.rectCards[state.draggedRectCardIndex] : null;
    const hoveredCard = state.hoveredRectCardIndex >= 0
        ? state.rectCards[state.hoveredRectCardIndex] : null;
    const rowTolerance = (state.rectHeight || 100) * 0.5;
    state.rectCards.sort((a, b) => {
        const ca = getRectCardCenter(a);
        const cb = getRectCardCenter(b);
        if (Math.abs(ca.y - cb.y) < rowTolerance) return ca.x - cb.x;
        return ca.y - cb.y;
    });
    if (selectedCard !== null) {
        state.selectedRectCardIndex = state.rectCards.indexOf(selectedCard);
    }
    if (draggedCard !== null) {
        state.draggedRectCardIndex = state.rectCards.indexOf(draggedCard);
    }
    if (hoveredCard !== null) {
        state.hoveredRectCardIndex = state.rectCards.indexOf(hoveredCard);
    }
}

function median(values) {
    const sorted = [...values].sort((a, b) => a - b);
    const mid = Math.floor(sorted.length / 2);
    return sorted.length % 2 !== 0 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

/**
 * Convert detected 4-point quads in state.detectedCards into rect-mode cards.
 * If rectWidth or rectHeight is not set yet (<= 0), auto-measures the median
 * width/height from the detected quads and fills the inputs.
 */
export function applyDetectedToRectMode(dom) {
    if (state.detectedCards.length === 0) {
        state.rectCards = [];
        state.selectedRectCardIndex = -1;
        return { count: 0, autoMeasured: null };
    }

    const needW = !(state.rectWidth > 0);
    const needH = !(state.rectHeight > 0);
    let autoMeasured = null;

    if (needW || needH) {
        const shorts = [];
        const longs = [];
        let landscapeCount = 0;
        let portraitCount = 0;
        for (const c of state.detectedCards) {
            if (!c || c.length !== 4) continue;
            const w = (Math.hypot(c[1].x - c[0].x, c[1].y - c[0].y) + Math.hypot(c[2].x - c[3].x, c[2].y - c[3].y)) / 2;
            const h = (Math.hypot(c[2].x - c[1].x, c[2].y - c[1].y) + Math.hypot(c[3].x - c[0].x, c[3].y - c[0].y)) / 2;
            shorts.push(Math.min(w, h));
            longs.push(Math.max(w, h));
            if (w > h) landscapeCount++;
            else portraitCount++;
        }
        if (shorts.length > 0 && longs.length > 0) {
            const medShort = Math.max(1, Math.round(median(shorts)));
            const medLong = Math.max(1, Math.round(median(longs)));
            if (needW && needH) {
                const exportOrientation = dom?.exportOrientationSelect?.value || 'auto';
                let useLandscape;
                if (exportOrientation === 'portrait') useLandscape = false;
                else if (exportOrientation === 'landscape') useLandscape = true;
                else useLandscape = landscapeCount > portraitCount;
                state.rectWidth = useLandscape ? medLong : medShort;
                state.rectHeight = useLandscape ? medShort : medLong;
                if (dom?.rectWidthPx) dom.rectWidthPx.value = state.rectWidth;
                if (dom?.rectHeightPx) dom.rectHeightPx.value = state.rectHeight;
            } else if (needW) {
                const existing = state.rectHeight;
                const heightIsLong = Math.abs(existing - medLong) < Math.abs(existing - medShort);
                state.rectWidth = heightIsLong ? medShort : medLong;
                if (dom?.rectWidthPx) dom.rectWidthPx.value = state.rectWidth;
            } else {
                const existing = state.rectWidth;
                const widthIsLong = Math.abs(existing - medLong) < Math.abs(existing - medShort);
                state.rectHeight = widthIsLong ? medShort : medLong;
                if (dom?.rectHeightPx) dom.rectHeightPx.value = state.rectHeight;
            }
            const dpi = parseFloat(dom?.dpiInput?.value) || 300;
            const wMm = (state.rectWidth * 25.4 / dpi).toFixed(1);
            const hMm = (state.rectHeight * 25.4 / dpi).toFixed(1);
            autoMeasured = { width: state.rectWidth, height: state.rectHeight, wMm, hMm };
            if (typeof document !== 'undefined') {
                import('../dialogs.js').then(d => d.showToast(
                    `Auto-measured card size: ${state.rectWidth} × ${state.rectHeight} px (${wMm} × ${hMm} mm)`
                ));
            }
        }
    }

    state.rectCards = state.detectedCards.map(corners => fitRectCardToDetected(corners));
    state.detectedCards.length = 0;
    state.selectedRectCardIndex = state.rectCards.length > 0 ? 0 : -1;
    return { count: state.rectCards.length, autoMeasured };
}
