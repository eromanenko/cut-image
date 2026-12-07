import { orderPoints } from './utils.js';

/**
 * Prepare a card's corner points and output pixel dimensions for perspective warp.
 * Shared by single export (export.js) and batch export (batch-export.js).
 *
 * - For 4-point Freeform quads: normalizes corner order (TL, TR, BR, BL) as a
 *   safety net against mirrored exports and computes natural output size.
 * - For Rect mode cards: preserves the rect corner order and uses rectWidth × rectHeight.
 * - For N-gons (pts.length !== 4): returns points unchanged with outW/outH = 0.
 *
 * @param {{x: number, y: number}[]} pts
 * @param {{ isRect?: boolean, rectWidth?: number, rectHeight?: number }} [opts]
 * @returns {{ pts: {x: number, y: number}[], outW: number, outH: number }}
 */
export function prepareCardExport(pts, opts = {}) {
    if (!pts || pts.length !== 4) {
        return { pts, outW: 0, outH: 0 };
    }

    if (opts.isRect) {
        return {
            pts,
            outW: Math.round(opts.rectWidth || 0),
            outH: Math.round(opts.rectHeight || 0),
        };
    }

    const ordered = orderPoints(pts);
    const widthA = Math.hypot(ordered[2].x - ordered[3].x, ordered[2].y - ordered[3].y);
    const widthB = Math.hypot(ordered[1].x - ordered[0].x, ordered[1].y - ordered[0].y);
    const heightA = Math.hypot(ordered[1].x - ordered[2].x, ordered[1].y - ordered[2].y);
    const heightB = Math.hypot(ordered[0].x - ordered[3].x, ordered[0].y - ordered[3].y);

    return {
        pts: ordered,
        outW: Math.round(Math.max(widthA, widthB)),
        outH: Math.round(Math.max(heightA, heightB)),
    };
}
