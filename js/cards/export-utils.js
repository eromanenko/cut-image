import { orderPoints } from './utils.js';

/**
 * Prepare a card's corner points and output pixel dimensions for perspective warp.
 * Shared by single export (export.js) and batch export (batch-export.js).
 *
 * - For 4-point Freeform quads: normalizes corner order (TL, TR, BR, BL) as a
 *   safety net against mirrored exports and computes natural output size.
 * - For Rect mode cards: preserves the rect corner order and uses rectWidth × rectHeight.
 * - For N-gons (pts.length !== 4): returns points unchanged with outW/outH = 0.
 * - Optional `orientation` ('auto' | 'portrait' | 'landscape') rotates 90° CW in a
 *   single warp pass when needed to match the requested output orientation.
 *
 * @param {{x: number, y: number}[]} pts
 * @param {{ isRect?: boolean, rectWidth?: number, rectHeight?: number, orientation?: 'auto'|'portrait'|'landscape' }} [opts]
 * @returns {{ pts: {x: number, y: number}[], outW: number, outH: number }}
 */
export function prepareCardExport(pts, opts = {}) {
    if (!pts || pts.length !== 4) {
        return { pts, outW: 0, outH: 0 };
    }

    let outPts;
    let outW;
    let outH;

    if (opts.isRect) {
        outPts = pts;
        outW = Math.round(opts.rectWidth || 0);
        outH = Math.round(opts.rectHeight || 0);
    } else {
        const ordered = orderPoints(pts);
        const widthA = Math.hypot(ordered[2].x - ordered[3].x, ordered[2].y - ordered[3].y);
        const widthB = Math.hypot(ordered[1].x - ordered[0].x, ordered[1].y - ordered[0].y);
        const heightA = Math.hypot(ordered[1].x - ordered[2].x, ordered[1].y - ordered[2].y);
        const heightB = Math.hypot(ordered[0].x - ordered[3].x, ordered[0].y - ordered[3].y);

        outPts = ordered;
        outW = Math.round(Math.max(widthA, widthB));
        outH = Math.round(Math.max(heightA, heightB));
    }

    const orientation = opts.orientation || 'auto';
    const shouldRotate90 =
        (orientation === 'portrait' && outW > outH) ||
        (orientation === 'landscape' && outH > outW);
    if (shouldRotate90) {
        // Rotate output 90° clockwise in a single warp pass (preserves CW winding, no mirroring)
        outPts = [outPts[3], outPts[0], outPts[1], outPts[2]];
        [outW, outH] = [outH, outW];
    }

    return { pts: outPts, outW, outH };
}

/**
 * Rotate a non-4-sided card canvas 90° CW if needed to match target export orientation.
 * @param {HTMLCanvasElement} canvas
 * @param {'auto'|'portrait'|'landscape'} [orientation]
 * @returns {HTMLCanvasElement}
 */
export function applyCanvasOrientation(canvas, orientation = 'auto') {
    if (!canvas) return canvas;
    const shouldRotate90 =
        (orientation === 'portrait' && canvas.width > canvas.height) ||
        (orientation === 'landscape' && canvas.height > canvas.width);
    if (!shouldRotate90) return canvas;

    const rot = document.createElement('canvas');
    rot.width = canvas.height;
    rot.height = canvas.width;
    const ctx = rot.getContext('2d');
    ctx.translate(rot.width, 0);
    ctx.rotate(Math.PI / 2);
    ctx.drawImage(canvas, 0, 0);
    return rot;
}
