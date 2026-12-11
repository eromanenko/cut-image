/**
 * Optional photo lighting normalization (LAB + CLAHE) and white-paper auto white balance.
 * Used only during card export when explicitly enabled by the user.
 */

function clamp(v, min, max) {
    return v < min ? min : v > max ? max : v;
}

function medianSorted(sorted) {
    if (!sorted.length) return 0;
    const mid = Math.floor(sorted.length / 2);
    return sorted.length % 2 !== 0 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

function pointInPolygon(px, py, poly) {
    let inside = false;
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
        const xi = poly[i].x, yi = poly[i].y;
        const xj = poly[j].x, yj = poly[j].y;
        if (((yi > py) !== (yj > py)) && (px < ((xj - xi) * (py - yi)) / (yj - yi) + xi)) {
            inside = !inside;
        }
    }
    return inside;
}

function expandPolygon(poly, margin) {
    if (!poly || poly.length < 3 || margin <= 0) return poly;
    let cx = 0, cy = 0;
    for (const p of poly) {
        cx += p.x;
        cy += p.y;
    }
    cx /= poly.length;
    cy /= poly.length;
    return poly.map(p => {
        const dx = p.x - cx;
        const dy = p.y - cy;
        const len = Math.hypot(dx, dy);
        if (len <= 1e-6) return { x: p.x, y: p.y };
        return { x: p.x + (dx / len) * margin, y: p.y + (dy / len) * margin };
    });
}

function getBBox(poly, pad = 0) {
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (const p of poly) {
        if (p.x < minX) minX = p.x;
        if (p.y < minY) minY = p.y;
        if (p.x > maxX) maxX = p.x;
        if (p.y > maxY) maxY = p.y;
    }
    return { minX: minX - pad, minY: minY - pad, maxX: maxX + pad, maxY: maxY + pad };
}

function pointInBBox(x, y, box) {
    return x >= box.minX && x <= box.maxX && y >= box.minY && y <= box.maxY;
}

/**
 * Estimate illuminated white-paper color (Rw, Gw, Bw) from background pixels outside
 * all detected card polygons, preferring a ring around each card.
 * Rejects clearly colored/dark backgrounds so accidental enablement on colored mats skips safely.
 *
 * @param {ImageData} imageData
 * @param {{x: number, y: number}[][]} cardPolygons
 * @returns {{ ok: boolean, reason?: string, rw?: number, gw?: number, bw?: number, gainR?: number, gainG?: number, gainB?: number }}
 */
export function estimateWhitePaperColor(imageData, cardPolygons = []) {
    const w = imageData.width;
    const h = imageData.height;
    const data = imageData.data;
    if (w <= 0 || h <= 0) return { ok: false, reason: 'empty-image' };

    const minDim = Math.min(w, h);
    const innerMargin = Math.max(6, Math.round(minDim * 0.008));
    const ringPad = Math.max(12, Math.round(minDim * 0.03));

    const validPolys = (cardPolygons || []).filter(p => Array.isArray(p) && p.length >= 3);
    const expandedPolys = validPolys.map(p => expandPolygon(p, innerMargin));
    const innerBoxes = expandedPolys.map(p => getBBox(p, 0));
    const ringBoxes = expandedPolys.map(p => getBBox(p, ringPad));

    const step = Math.max(1, Math.round(Math.max(w, h) / 400));
    const ringSamples = [];
    const outerSamples = [];

    for (let y = 0; y < h; y += step) {
        for (let x = 0; x < w; x += step) {
            const idx = (y * w + x) * 4;
            if (data[idx + 3] < 128) continue;

            const r = data[idx];
            const g = data[idx + 1];
            const b = data[idx + 2];
            const maxC = Math.max(r, g, b);
            const luma = 0.299 * r + 0.587 * g + 0.114 * b;
            if (luma < 40 || maxC >= 253) continue;

            let insideCard = false;
            for (let i = 0; i < expandedPolys.length; i++) {
                if (pointInBBox(x, y, innerBoxes[i]) && pointInPolygon(x, y, expandedPolys[i])) {
                    insideCard = true;
                    break;
                }
            }
            if (insideCard) continue;

            let inRing = false;
            for (let i = 0; i < ringBoxes.length; i++) {
                if (pointInBBox(x, y, ringBoxes[i])) {
                    inRing = true;
                    break;
                }
            }
            const sample = { r, g, b, luma };
            if (inRing) ringSamples.push(sample);
            else outerSamples.push(sample);
        }
    }

    const pool = ringSamples.length >= 100
        ? ringSamples
        : ringSamples.concat(outerSamples);

    if (pool.length < 30) {
        return { ok: false, reason: 'non-white-background' };
    }

    pool.sort((a, b) => a.luma - b.luma);
    const lo = Math.floor(pool.length * 0.50);
    const hi = Math.max(lo + 1, Math.ceil(pool.length * 0.90));
    const brightSlice = pool.slice(lo, hi);

    const rs = brightSlice.map(s => s.r).sort((a, b) => a - b);
    const gs = brightSlice.map(s => s.g).sort((a, b) => a - b);
    const bs = brightSlice.map(s => s.b).sort((a, b) => a - b);

    const rw = medianSorted(rs);
    const gw = medianSorted(gs);
    const bw = medianSorted(bs);

    const maxW = Math.max(rw, gw, bw);
    const minW = Math.min(rw, gw, bw);
    const sat = maxW > 0 ? (maxW - minW) / maxW : 1;

    if (maxW < 90 || sat > 0.42) {
        return { ok: false, reason: 'non-white-background', rw, gw, bw };
    }

    const lRef = 0.299 * rw + 0.587 * gw + 0.114 * bw;
    const gainR = clamp(lRef / Math.max(1, rw), 0.65, 1.55);
    const gainG = clamp(lRef / Math.max(1, gw), 0.65, 1.55);
    const gainB = clamp(lRef / Math.max(1, bw), 0.65, 1.55);

    return { ok: true, rw, gw, bw, gainR, gainG, gainB };
}

/**
 * Apply Von Kries RGB channel gains in-place to an ImageData buffer via 256-entry LUTs.
 */
export function applyWhiteBalanceToImageData(imageData, { gainR, gainG, gainB }) {
    const lutR = new Uint8Array(256);
    const lutG = new Uint8Array(256);
    const lutB = new Uint8Array(256);
    for (let i = 0; i < 256; i++) {
        lutR[i] = Math.min(255, Math.max(0, Math.round(i * gainR)));
        lutG[i] = Math.min(255, Math.max(0, Math.round(i * gainG)));
        lutB[i] = Math.min(255, Math.max(0, Math.round(i * gainB)));
    }

    const data = imageData.data;
    for (let i = 0; i < data.length; i += 4) {
        data[i] = lutR[data[i]];
        data[i + 1] = lutG[data[i + 1]];
        data[i + 2] = lutB[data[i + 2]];
    }
}

/**
 * Clone srcCanvas with white-paper auto white balance applied, or return srcCanvas unchanged if skipped.
 * @param {HTMLCanvasElement} srcCanvas
 * @param {{x: number, y: number}[][]} cardPolygons
 * @returns {{ canvas: HTMLCanvasElement, applied: boolean, reason?: string }}
 */
export function applyWhiteBalance(srcCanvas, cardPolygons) {
    const w = srcCanvas.width;
    const h = srcCanvas.height;
    if (w <= 0 || h <= 0) return { canvas: srcCanvas, applied: false, reason: 'empty-image' };

    const srcCtx = srcCanvas.getContext('2d', { willReadFrequently: true });
    const imageData = srcCtx.getImageData(0, 0, w, h);
    const est = estimateWhitePaperColor(imageData, cardPolygons);
    if (!est.ok) {
        return { canvas: srcCanvas, applied: false, reason: est.reason };
    }

    applyWhiteBalanceToImageData(imageData, est);
    const outCanvas = document.createElement('canvas');
    outCanvas.width = w;
    outCanvas.height = h;
    outCanvas.getContext('2d', { willReadFrequently: true }).putImageData(imageData, 0, 0);
    return { canvas: outCanvas, applied: true };
}

function isOpenCvReady() {
    return typeof window !== 'undefined' && window.openCvReady === true && window.cv && window.cv.Mat;
}

function percentileFloat32(arr, p) {
    if (!arr || arr.length === 0) return 0;
    const copy = Float32Array.from(arr);
    copy.sort();
    const idx = Math.min(copy.length - 1, Math.max(0, Math.floor((p / 100) * (copy.length - 1))));
    return copy[idx];
}

/**
 * Stage 1 of lighting normalization: flatten uneven illumination across the full image
 * using downscaled Gaussian light-map estimation in LAB space (L channel only).
 * @param {HTMLCanvasElement} srcCanvas
 * @returns {{ canvas: HTMLCanvasElement, applied: boolean, reason?: string }}
 */
export function flattenFullImageLighting(srcCanvas) {
    if (!isOpenCvReady()) {
        return { canvas: srcCanvas, applied: false, reason: 'no-opencv' };
    }

    const cv = window.cv;
    const RGB2LAB = cv.COLOR_RGB2Lab ?? cv.COLOR_RGB2LAB;
    const LAB2RGB = cv.COLOR_Lab2RGB ?? cv.COLOR_LAB2RGB;
    if (RGB2LAB === undefined || LAB2RGB === undefined) {
        return { canvas: srcCanvas, applied: false, reason: 'no-lab' };
    }

    const w = srcCanvas.width;
    const h = srcCanvas.height;
    if (w <= 0 || h <= 0) return { canvas: srcCanvas, applied: false, reason: 'empty-image' };

    let src = null;
    let rgb = null;
    let lab = null;
    let channels = null;
    let lMat = null;
    let aMat = null;
    let bMat = null;
    let lFloat = null;
    let lSmall = null;
    let illumSmall = null;
    let illum = null;
    let lCorr = null;
    let mergedVec = null;
    let labCorr = null;
    let rgbCorr = null;
    let rgbaCorr = null;

    try {
        src = cv.imread(srcCanvas);
        rgb = new cv.Mat();
        lab = new cv.Mat();
        channels = new cv.MatVector();
        lFloat = new cv.Mat();
        lSmall = new cv.Mat();
        illumSmall = new cv.Mat();
        illum = new cv.Mat();
        lCorr = new cv.Mat(h, w, cv.CV_8UC1);
        mergedVec = new cv.MatVector();
        labCorr = new cv.Mat();
        rgbCorr = new cv.Mat();
        rgbaCorr = new cv.Mat();

        cv.cvtColor(src, rgb, cv.COLOR_RGBA2RGB, 0);
        cv.cvtColor(rgb, lab, RGB2LAB, 0);
        cv.split(lab, channels);
        lMat = channels.get(0);
        aMat = channels.get(1);
        bMat = channels.get(2);

        lMat.convertTo(lFloat, cv.CV_32F);
        const smallW = 256;
        const smallH = Math.max(1, Math.round(h * (smallW / w)));
        cv.resize(lFloat, lSmall, new cv.Size(smallW, smallH), 0, 0, cv.INTER_AREA);
        cv.GaussianBlur(lSmall, illumSmall, new cv.Size(0, 0), 55, 55, cv.BORDER_DEFAULT);
        cv.resize(illumSmall, illum, new cv.Size(w, h), 0, 0, cv.INTER_CUBIC);

        const targetL = percentileFloat32(illumSmall.data32F, 85);
        const lData = lFloat.data32F;
        const illumData = illum.data32F;
        const outData = lCorr.data;

        for (let i = 0; i < outData.length; i++) {
            const val = (lData[i] / (illumData[i] + 1e-5)) * targetL;
            outData[i] = val <= 0 ? 0 : val >= 255 ? 255 : (val + 0.5) | 0;
        }

        mergedVec.push_back(lCorr);
        mergedVec.push_back(aMat);
        mergedVec.push_back(bMat);
        cv.merge(mergedVec, labCorr);
        cv.cvtColor(labCorr, rgbCorr, LAB2RGB, 0);
        cv.cvtColor(rgbCorr, rgbaCorr, cv.COLOR_RGB2RGBA, 0);

        const outCanvas = document.createElement('canvas');
        outCanvas.width = w;
        outCanvas.height = h;
        cv.imshow(outCanvas, rgbaCorr);
        return { canvas: outCanvas, applied: true };
    } finally {
        if (src) src.delete();
        if (rgb) rgb.delete();
        if (lab) lab.delete();
        if (channels) channels.delete();
        if (lMat) lMat.delete();
        if (aMat) aMat.delete();
        if (bMat) bMat.delete();
        if (lFloat) lFloat.delete();
        if (lSmall) lSmall.delete();
        if (illumSmall) illumSmall.delete();
        if (illum) illum.delete();
        if (lCorr) lCorr.delete();
        if (mergedVec) mergedVec.delete();
        if (labCorr) labCorr.delete();
        if (rgbCorr) rgbCorr.delete();
        if (rgbaCorr) rgbaCorr.delete();
    }
}

/**
 * Stage 2 of lighting normalization: apply gentle CLAHE (clipLimit=1.2, 8x8) on L channel
 * of a single warped card canvas in place.
 * @param {HTMLCanvasElement} cardCanvas
 */
export function normalizeCardLighting(cardCanvas) {
    if (!isOpenCvReady()) return;
    const cv = window.cv;
    const hasClahe = typeof cv.createCLAHE === 'function' || typeof cv.CLAHE === 'function';
    const RGB2LAB = cv.COLOR_RGB2Lab ?? cv.COLOR_RGB2LAB;
    const LAB2RGB = cv.COLOR_Lab2RGB ?? cv.COLOR_LAB2RGB;
    if (!hasClahe || RGB2LAB === undefined || LAB2RGB === undefined) return;
    if (cardCanvas.width <= 0 || cardCanvas.height <= 0) return;

    let src = null;
    let rgb = null;
    let lab = null;
    let channels = null;
    let lMat = null;
    let aMat = null;
    let bMat = null;
    let lClahe = null;
    let mergedVec = null;
    let labOut = null;
    let rgbOut = null;
    let rgbaOut = null;
    let clahe = null;

    try {
        src = cv.imread(cardCanvas);
        rgb = new cv.Mat();
        lab = new cv.Mat();
        channels = new cv.MatVector();
        lClahe = new cv.Mat();
        mergedVec = new cv.MatVector();
        labOut = new cv.Mat();
        rgbOut = new cv.Mat();
        rgbaOut = new cv.Mat();
        clahe = typeof cv.createCLAHE === 'function'
            ? cv.createCLAHE(1.2, new cv.Size(8, 8))
            : new cv.CLAHE(1.2, new cv.Size(8, 8));

        cv.cvtColor(src, rgb, cv.COLOR_RGBA2RGB, 0);
        cv.cvtColor(rgb, lab, RGB2LAB, 0);
        cv.split(lab, channels);
        lMat = channels.get(0);
        aMat = channels.get(1);
        bMat = channels.get(2);

        clahe.apply(lMat, lClahe);

        mergedVec.push_back(lClahe);
        mergedVec.push_back(aMat);
        mergedVec.push_back(bMat);
        cv.merge(mergedVec, labOut);
        cv.cvtColor(labOut, rgbOut, LAB2RGB, 0);
        cv.cvtColor(rgbOut, rgbaOut, cv.COLOR_RGB2RGBA, 0);
        cv.imshow(cardCanvas, rgbaOut);
    } finally {
        if (clahe && typeof clahe.delete === 'function') clahe.delete();
        if (src) src.delete();
        if (rgb) rgb.delete();
        if (lab) lab.delete();
        if (channels) channels.delete();
        if (lMat) lMat.delete();
        if (aMat) aMat.delete();
        if (bMat) bMat.delete();
        if (lClahe) lClahe.delete();
        if (mergedVec) mergedVec.delete();
        if (labOut) labOut.delete();
        if (rgbOut) rgbOut.delete();
        if (rgbaOut) rgbaOut.delete();
    }
}

/**
 * Prepare a source canvas for card export according to photo enhancement flags.
 * Pipeline order: White Balance -> full-image lighting flattening -> (caller warps) -> per-card CLAHE.
 * When both options are off, returns srcCanvas untouched with applyPostCard = null.
 *
 * @param {HTMLCanvasElement} srcCanvas
 * @param {{x: number, y: number}[][]} cardPolygons
 * @param {{ normalizeLighting?: boolean, autoWhiteBalance?: boolean, onWarn?: (msg: string, code: string) => void }} [opts]
 * @returns {{ canvas: HTMLCanvasElement, applyPostCard: ((cardCanvas: HTMLCanvasElement) => void) | null }}
 */
export function prepareExportSource(srcCanvas, cardPolygons, opts = {}) {
    const { normalizeLighting = false, autoWhiteBalance = false, onWarn = null } = opts;
    if (!normalizeLighting && !autoWhiteBalance) {
        return { canvas: srcCanvas, applyPostCard: null };
    }

    let workCanvas = srcCanvas;
    if (autoWhiteBalance) {
        const wb = applyWhiteBalance(workCanvas, cardPolygons);
        if (wb.applied) {
            workCanvas = wb.canvas;
        } else if (onWarn) {
            onWarn("White balance skipped: background doesn't look like white paper", 'wb-skipped');
        }
    }

    let applyPostCard = null;
    if (normalizeLighting) {
        const lit = flattenFullImageLighting(workCanvas);
        if (lit.applied) {
            workCanvas = lit.canvas;
            applyPostCard = normalizeCardLighting;
        } else if (onWarn) {
            onWarn('Lighting normalization skipped: OpenCV is not ready', 'no-opencv');
        }
    }

    return { canvas: workCanvas, applyPostCard };
}
