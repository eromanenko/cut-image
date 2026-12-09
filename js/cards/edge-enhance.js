// ============================================================
// Edge Enhance — unified outer-edge & rounded-corner fill
// Supports Content-Aware Fill (Web Worker), Black, White,
// per-card Accent Color, and Eyedropper.
// ============================================================

export const DEFAULT_EDGE_ENHANCE = {
    fillEdges: false,
    edgePx: 3,
    fillCorners: false,
    cornerPx: 25,
    fillMode: 'content-aware', // 'content-aware' | 'black' | 'white' | 'accent' | 'eyedropper'
    eyedropperColor: null,     // '#rrggbb' or null
};

const FILL_MODE_LABELS = {
    'content-aware': 'CAF',
    'black': 'Black',
    'white': 'White',
    'accent': 'Accent',
    'eyedropper': 'Eyedropper',
};

export function isEdgeEnhanceActive(cfg) {
    if (!cfg) return false;
    return Boolean(
        (cfg.fillEdges && Number(cfg.edgePx) > 0) ||
        (cfg.fillCorners && Number(cfg.cornerPx) > 0)
    );
}

export function formatEdgeEnhanceSummary(cfg) {
    if (!isEdgeEnhanceActive(cfg)) return '';
    const hasEdges = cfg.fillEdges && Number(cfg.edgePx) > 0;
    const hasCorners = cfg.fillCorners && Number(cfg.cornerPx) > 0;
    const edgePx = Math.round(Number(cfg.edgePx) || 0);
    const cornerPx = Math.round(Number(cfg.cornerPx) || 0);

    let target = '';
    if (hasEdges && hasCorners) {
        target = `Edge ${edgePx}px + Corners ${cornerPx}px`;
    } else if (hasEdges) {
        target = `Edges ${edgePx}px`;
    } else {
        target = `Corners ${cornerPx}px`;
    }

    const mode = cfg.fillMode || 'content-aware';
    const modeLabel = mode === 'eyedropper' && cfg.eyedropperColor
        ? cfg.eyedropperColor.toUpperCase()
        : (FILL_MODE_LABELS[mode] || 'CAF');

    return `${target} (${modeLabel})`;
}

export function getEffectiveRadii(w, h, cfg) {
    if (!cfg || w <= 0 || h <= 0) return { e: 0, r: 0 };
    const minDim = Math.min(w, h);
    const e = cfg.fillEdges
        ? Math.max(0, Math.min(Math.floor(minDim / 4), Math.round(Number(cfg.edgePx) || 0)))
        : 0;
    const r = cfg.fillCorners
        ? Math.max(0, Math.min(Math.floor(minDim / 2), Math.round(Number(cfg.cornerPx) || 0)))
        : 0;
    return { e, r };
}

/**
 * Signed distance from the fill boundary:
 *   > 0  inside the region to fill (outer edge strip / outer corner arcs)
 *   <= 0 inside the kept card interior
 */
export function computeFillSignedDist(x, y, w, h, e, r) {
    const px = x + 0.5;
    const py = y + 0.5;

    const sdEdge = e > 0
        ? Math.max(e - px, px - (w - e), e - py, py - (h - e))
        : -Infinity;

    let sdCorner = -Infinity;
    if (r > 0) {
        const dx = Math.max(r - px, px - (w - r), 0);
        const dy = Math.max(r - py, py - (h - r), 0);
        if (dx > 0 && dy > 0) {
            sdCorner = Math.hypot(dx, dy) - r;
        }
    }

    return Math.max(sdEdge, sdCorner);
}

export function rgbToHex(r, g, b) {
    const clampByte = (v) => Math.max(0, Math.min(255, Math.round(v)));
    return '#' + [clampByte(r), clampByte(g), clampByte(b)]
        .map(v => v.toString(16).padStart(2, '0'))
        .join('');
}

export function parseHexColor(hex) {
    if (typeof hex !== 'string') return null;
    const m = /^#?([0-9a-fA-F]{6})$/.exec(hex.trim());
    if (!m) return null;
    const n = parseInt(m[1], 16);
    return [(n >> 16) & 0xff, (n >> 8) & 0xff, n & 0xff];
}

function medianSortedUint8(arr) {
    if (!arr.length) return 0;
    arr.sort((a, b) => a - b);
    const mid = Math.floor(arr.length / 2);
    return arr.length % 2 !== 0 ? arr[mid] : Math.round((arr[mid - 1] + arr[mid]) / 2);
}

/**
 * Sample dominant border/corner color for one card from a narrow inner band
 * right inside the fill boundary (quantized buckets of step 8 -> median of largest bucket).
 */
export function sampleAccentColor(imageData, cfg) {
    const { width: w, height: h, data } = imageData;
    const { e, r } = getEffectiveRadii(w, h, cfg);
    const band = Math.max(12, Math.min(30, Math.round(Math.min(w, h) * 0.04)));

    const step = w * h > 500000 ? 2 : 1;
    const buckets = new Map();

    const addSample = (p4) => {
        if (data[p4 + 3] < 128) return;
        const rv = data[p4];
        const gv = data[p4 + 1];
        const bv = data[p4 + 2];
        const key = ((rv & 0xf8) << 16) | ((gv & 0xf8) << 8) | (bv & 0xf8);
        let list = buckets.get(key);
        if (!list) {
            list = [];
            buckets.set(key, list);
        }
        list.push(rv, gv, bv);
    };

    if (e === 0 && r > 0) {
        const patch = Math.min(Math.floor(Math.min(w, h) / 2), r + band);
        const corners = [
            [0, patch, 0, patch],
            [w - patch, w, 0, patch],
            [0, patch, h - patch, h],
            [w - patch, w, h - patch, h],
        ];
        for (const [x0, x1, y0, y1] of corners) {
            for (let y = y0; y < y1; y += step) {
                for (let x = x0; x < x1; x += step) {
                    const sd = computeFillSignedDist(x, y, w, h, 0, r);
                    if (sd >= -band && sd <= -1.5) {
                        addSample((y * w + x) * 4);
                    }
                }
            }
        }
    } else if (e > 0) {
        const margin = Math.max(e, r) + band;
        for (let y = 0; y < h; y += step) {
            const inTopOrBottom = y < margin || y >= h - margin;
            for (let x = 0; x < w; x += step) {
                if (!inTopOrBottom && x >= margin && x < w - margin) {
                    x = w - margin - step;
                    continue;
                }
                const sd = computeFillSignedDist(x, y, w, h, e, r);
                if (sd >= -band && sd <= -1.5) {
                    addSample((y * w + x) * 4);
                }
            }
        }
    }

    // Fallback if band yielded nothing (e.g. tiny synthetic image)
    if (buckets.size === 0) {
        for (let y = 0; y < h; y += Math.max(1, step * 2)) {
            for (let x = 0; x < w; x += Math.max(1, step * 2)) {
                const sd = computeFillSignedDist(x, y, w, h, e, r);
                if (sd <= -0.5 || !Number.isFinite(sd)) {
                    addSample((y * w + x) * 4);
                }
            }
        }
    }

    if (buckets.size === 0) {
        return { r: 0, g: 0, b: 0, hex: '#000000' };
    }

    let bestList = null;
    for (const list of buckets.values()) {
        if (!bestList || list.length > bestList.length) {
            bestList = list;
        }
    }

    const n = bestList.length / 3;
    const rs = new Uint8Array(n);
    const gs = new Uint8Array(n);
    const bs = new Uint8Array(n);
    for (let i = 0; i < n; i++) {
        rs[i] = bestList[i * 3];
        gs[i] = bestList[i * 3 + 1];
        bs[i] = bestList[i * 3 + 2];
    }

    const mr = medianSortedUint8(rs);
    const mg = medianSortedUint8(gs);
    const mb = medianSortedUint8(bs);
    return { r: mr, g: mg, b: mb, hex: rgbToHex(mr, mg, mb) };
}

function resolveSolidRgb(imageData, cfg, rgbOverride) {
    if (Array.isArray(rgbOverride) && rgbOverride.length >= 3) {
        return rgbOverride;
    }
    const mode = cfg?.fillMode || 'black';
    if (mode === 'black') return [0, 0, 0];
    if (mode === 'white') return [255, 255, 255];
    if (mode === 'eyedropper') {
        const parsed = parseHexColor(cfg?.eyedropperColor);
        if (parsed) return parsed;
    }
    const sampled = sampleAccentColor(imageData, cfg);
    return [sampled.r, sampled.g, sampled.b];
}

export function applySolidEdgeEnhanceToImageData(imageData, cfg, rgbOverride = null) {
    const { width: w, height: h, data } = imageData;
    const { e, r } = getEffectiveRadii(w, h, cfg);
    if (e === 0 && r === 0) {
        return { colorHex: cfg?.eyedropperColor || null, rgb: null };
    }

    const rgb = resolveSolidRgb(imageData, cfg, rgbOverride);
    const [tr, tg, tb] = rgb;
    const margin = Math.max(e, r) + 1;

    for (let y = 0; y < h; y++) {
        const inTopOrBottom = y < margin || y >= h - margin;
        for (let x = 0; x < w; x++) {
            if (!inTopOrBottom && x >= margin && x < w - margin) {
                x = w - margin - 1;
                continue;
            }
            const sd = computeFillSignedDist(x, y, w, h, e, r);
            if (sd <= -0.5) continue;
            const alpha = sd >= 0.5 ? 1 : sd + 0.5;
            const p4 = (y * w + x) * 4;
            if (alpha >= 1) {
                data[p4] = tr;
                data[p4 + 1] = tg;
                data[p4 + 2] = tb;
                if (data[p4 + 3] < 255) data[p4 + 3] = 255;
            } else {
                const inv = 1 - alpha;
                data[p4] = Math.round(data[p4] * inv + tr * alpha);
                data[p4 + 1] = Math.round(data[p4 + 1] * inv + tg * alpha);
                data[p4 + 2] = Math.round(data[p4 + 2] * inv + tb * alpha);
                if (data[p4 + 3] < 255) {
                    data[p4 + 3] = Math.round(data[p4 + 3] * inv + 255 * alpha);
                }
            }
        }
    }

    return { colorHex: rgbToHex(tr, tg, tb), rgb };
}

function extractRoiRect(w, rgba, rx, ry, rw, rh, maskFn) {
    const len = rw * rh;
    const roiRgba = new Uint8ClampedArray(len * 4);
    const cover = new Float32Array(len);
    const source = new Uint8Array(len);

    for (let ly = 0; ly < rh; ly++) {
        const gy = ry + ly;
        const srcRow = (gy * w + rx) * 4;
        const dstRow = ly * rw;
        roiRgba.set(rgba.subarray(srcRow, srcRow + rw * 4), dstRow * 4);
        for (let lx = 0; lx < rw; lx++) {
            const gx = rx + lx;
            const idx = dstRow + lx;
            const { c, s } = maskFn(gx, gy);
            cover[idx] = c;
            source[idx] = s;
        }
    }

    return { rx, ry, w: rw, h: rh, rgba: roiRgba, cover, source };
}

function compositeRoiRect(w, targetRgba, rx, ry, rw, rh, filledRgba, cover) {
    for (let ly = 0; ly < rh; ly++) {
        const gy = ry + ly;
        const dstRow = (gy * w + rx) * 4;
        const srcRow = ly * rw;
        for (let lx = 0; lx < rw; lx++) {
            if (cover[srcRow + lx] <= 0.05) continue;
            const s4 = (srcRow + lx) * 4;
            const d4 = dstRow + lx * 4;
            targetRgba[d4] = filledRgba[s4];
            targetRgba[d4 + 1] = filledRgba[s4 + 1];
            targetRgba[d4 + 2] = filledRgba[s4 + 2];
            targetRgba[d4 + 3] = 255;
        }
    }
}

/**
 * Build minimal ROI descriptors for Content-Aware Fill.
 * Returns { stages: [roisStage1, roisStage2?] } so edge/corner junctions meet seamlessly.
 */
export function buildContentAwareStages(w, h, e, r) {
    if (e === 0 && r === 0) return [];

    // Case 1: Rounded corners only -> 4 independent corner ROIs
    if (e === 0 && r > 0) {
        const pad = Math.max(24, Math.min(48, Math.ceil(r * 0.8)));
        const band = Math.max(16, Math.min(36, Math.ceil(r * 0.6) + 12));
        const roiSize = Math.min(Math.floor(Math.min(w, h) / 2), r + pad);
        if (roiSize * 2 < w && roiSize * 2 < h && roiSize > 8) {
            const coords = [
                [0, 0],
                [w - roiSize, 0],
                [0, h - roiSize],
                [w - roiSize, h - roiSize],
            ];
            return [
                coords.map(([rx, ry]) => ({
                    rx,
                    ry,
                    rw: roiSize,
                    rh: roiSize,
                    maskFn: (gx, gy) => {
                        const sd = computeFillSignedDist(gx, gy, w, h, 0, r);
                        const c = sd > -0.5 ? Math.min(1, sd + 0.5) : 0;
                        const s = (sd <= -0.5 && sd >= -band) ? 1 : 0;
                        return { c, s };
                    },
                })),
            ];
        }
    }

    const band = Math.max(24, Math.min(44, e * 4 + 20));
    const topDepth = Math.min(Math.floor(h / 2), Math.max(e, r) + band);
    const leftDepth = Math.min(Math.floor(w / 2), e + band);

    // Fallback for tiny cards: single full-card ROI
    if (topDepth * 2 >= h || leftDepth * 2 >= w) {
        return [[{
            rx: 0,
            ry: 0,
            rw: w,
            rh: h,
            maskFn: (gx, gy) => {
                const sd = computeFillSignedDist(gx, gy, w, h, e, r);
                const c = sd > -0.5 ? Math.min(1, sd + 0.5) : 0;
                const s = (sd <= -0.5 && sd >= -band) ? 1 : 0;
                return { c, s };
            },
        }]];
    }

    // Stage 1: Top & Bottom strips (include rounded corners & side edge tips)
    const stage1 = [
        {
            rx: 0,
            ry: 0,
            rw: w,
            rh: topDepth,
            maskFn: (gx, gy) => {
                const sd = computeFillSignedDist(gx, gy, w, h, e, r);
                const c = sd > -0.5 ? Math.min(1, sd + 0.5) : 0;
                const s = c <= 0.05 ? 1 : 0;
                return { c, s };
            },
        },
        {
            rx: 0,
            ry: h - topDepth,
            rw: w,
            rh: topDepth,
            maskFn: (gx, gy) => {
                const sd = computeFillSignedDist(gx, gy, w, h, e, r);
                const c = sd > -0.5 ? Math.min(1, sd + 0.5) : 0;
                const s = c <= 0.05 ? 1 : 0;
                return { c, s };
            },
        },
    ];

    // Stage 2: Left & Right middle strips overlapping Stage 1 by 8 px
    const overlap = 8;
    const yMid0 = Math.max(0, topDepth - overlap);
    const yMid1 = Math.min(h, h - topDepth + overlap);
    const midH = yMid1 - yMid0;

    if (midH <= 0 || e === 0) {
        return [stage1];
    }

    const stage2 = [
        {
            rx: 0,
            ry: yMid0,
            rw: leftDepth,
            rh: midH,
            maskFn: (gx, gy) => {
                if (gy < topDepth || gy >= h - topDepth) {
                    return { c: 0, s: 1 };
                }
                const sd = computeFillSignedDist(gx, gy, w, h, e, r);
                const c = sd > -0.5 ? Math.min(1, sd + 0.5) : 0;
                const s = c <= 0.05 ? 1 : 0;
                return { c, s };
            },
        },
        {
            rx: w - leftDepth,
            ry: yMid0,
            rw: leftDepth,
            rh: midH,
            maskFn: (gx, gy) => {
                if (gy < topDepth || gy >= h - topDepth) {
                    return { c: 0, s: 1 };
                }
                const sd = computeFillSignedDist(gx, gy, w, h, e, r);
                const c = sd > -0.5 ? Math.min(1, sd + 0.5) : 0;
                const s = c <= 0.05 ? 1 : 0;
                return { c, s };
            },
        },
    ];

    return [stage1, stage2];
}

// ---------------------------------------------------------------------------
// Shared lazy Web Worker client (with Node/no-Worker fallback)
// ---------------------------------------------------------------------------

let inpaintWorker = null;
let nextJobId = 1;
const pendingJobs = new Map();

function getInpaintWorker() {
    if (typeof Worker === 'undefined') return null;
    if (inpaintWorker) return inpaintWorker;

    inpaintWorker = new Worker(new URL('./inpaint/inpaint-worker.js', import.meta.url), {
        type: 'module',
    });
    inpaintWorker.onmessage = (e) => {
        const { id, ok, results, error } = e.data;
        const job = pendingJobs.get(id);
        if (!job) return;
        pendingJobs.delete(id);
        if (ok) job.resolve(results);
        else job.reject(new Error(error || 'Inpaint worker failed'));
    };
    inpaintWorker.onerror = (err) => {
        const msg = err?.message || 'Inpaint worker error';
        for (const job of pendingJobs.values()) {
            job.reject(new Error(msg));
        }
        pendingJobs.clear();
        inpaintWorker = null;
    };
    return inpaintWorker;
}

async function runInpaintRois(rois, options = {}) {
    const worker = getInpaintWorker();
    if (!worker) {
        const { contentAwareFill } = await import('./inpaint/contentAwareFill.js');
        return rois.map(roi =>
            contentAwareFill(roi.w, roi.h, roi.rgba, roi.cover, roi.source, options).buffer
        );
    }

    const id = nextJobId++;
    const payloadRois = [];
    const transfer = [];

    for (const roi of rois) {
        const rgbaBuf = roi.rgba.buffer;
        const coverBuf = roi.cover.buffer;
        const sourceBuf = roi.source ? roi.source.buffer : null;
        payloadRois.push({
            w: roi.w,
            h: roi.h,
            rgbaBuffer: rgbaBuf,
            coverBuffer: coverBuf,
            sourceBuffer: sourceBuf,
            options,
        });
        transfer.push(rgbaBuf, coverBuf);
        if (sourceBuf) transfer.push(sourceBuf);
    }

    return new Promise((resolve, reject) => {
        pendingJobs.set(id, { resolve, reject });
        worker.postMessage({ id, rois: payloadRois }, transfer);
    });
}

async function applyContentAwareToImageData(imageData, cfg) {
    const { width: w, height: h, data } = imageData;
    const { e, r } = getEffectiveRadii(w, h, cfg);
    if (e === 0 && r === 0) return;

    const stages = buildContentAwareStages(w, h, e, r);
    const cafOptions = {
        patchRadius: 3,
        emIters: 5,
        minEmIters: 3,
        pmIters: 2,
        colorAdaptation: 'default',
    };

    for (const stageSpecs of stages) {
        const extracted = stageSpecs.map(spec =>
            extractRoiRect(w, data, spec.rx, spec.ry, spec.rw, spec.rh, spec.maskFn)
        );
        // Keep a copy of cover masks since runInpaintRois transfers cover.buffer
        const covers = extracted.map(roi => new Float32Array(roi.cover));
        const resultBuffers = await runInpaintRois(extracted, cafOptions);

        for (let i = 0; i < extracted.length; i++) {
            const roi = extracted[i];
            const filledRgba = new Uint8ClampedArray(resultBuffers[i]);
            compositeRoiRect(w, data, roi.rx, roi.ry, roi.w, roi.h, filledRgba, covers[i]);
        }
    }
}

export async function applyEdgeEnhanceToImageData(imageData, cfg) {
    if (!isEdgeEnhanceActive(cfg)) {
        return { colorHex: null };
    }
    const mode = cfg.fillMode || 'content-aware';
    if (mode === 'content-aware') {
        await applyContentAwareToImageData(imageData, cfg);
        return { colorHex: null };
    }
    const res = applySolidEdgeEnhanceToImageData(imageData, cfg);
    return { colorHex: res.colorHex };
}

export async function applyEdgeEnhance(canvas, cfg) {
    if (!canvas || !isEdgeEnhanceActive(cfg)) return { colorHex: null };
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height);
    const res = await applyEdgeEnhanceToImageData(imgData, cfg);
    ctx.putImageData(imgData, 0, 0);
    return res;
}

/**
 * Draw the exact Edge Enhance fill boundary over a card preview canvas.
 * Assumes `ctx` is already transformed into card pixel space (0..w, 0..h).
 */
export function drawEdgeEnhanceBoundary(ctx, w, h, cfg, screenScale = 1) {
    if (!isEdgeEnhanceActive(cfg) || w <= 0 || h <= 0) return;
    const { e, r } = getEffectiveRadii(w, h, cfg);
    if (e === 0 && r === 0) return;

    const strokeDual = (traceFn) => {
        const baseLw = 1.5 / Math.max(0.1, screenScale);
        const dash = [5 / Math.max(0.1, screenScale), 4 / Math.max(0.1, screenScale)];

        ctx.save();
        ctx.beginPath();
        traceFn();
        ctx.strokeStyle = 'rgba(15, 23, 42, 0.85)';
        ctx.lineWidth = baseLw * 2;
        ctx.setLineDash([]);
        ctx.stroke();

        ctx.beginPath();
        traceFn();
        ctx.strokeStyle = '#2dd4bf';
        ctx.lineWidth = baseLw;
        ctx.setLineDash(dash);
        ctx.stroke();
        ctx.restore();
    };

    if (r <= 0) {
        strokeDual(() => {
            ctx.rect(e, e, w - 2 * e, h - 2 * e);
        });
        return;
    }

    if (e <= 0) {
        strokeDual(() => {
            // Top-left
            ctx.moveTo(0, r);
            ctx.arc(r, r, r, Math.PI, Math.PI * 1.5, false);
            // Top-right
            ctx.moveTo(w - r, 0);
            ctx.arc(w - r, r, r, -Math.PI / 2, 0, false);
            // Bottom-right
            ctx.moveTo(w, h - r);
            ctx.arc(w - r, h - r, r, 0, Math.PI / 2, false);
            // Bottom-left
            ctx.moveTo(r, h);
            ctx.arc(r, h - r, r, Math.PI / 2, Math.PI, false);
        });
        return;
    }

    const threshold = r * (1 - Math.SQRT1_2);
    if (e >= threshold) {
        strokeDual(() => {
            ctx.rect(e, e, w - 2 * e, h - 2 * e);
        });
        return;
    }

    const re = r - e;
    const delta = Math.sqrt(Math.max(0, r * r - re * re));
    strokeDual(() => {
        // Start on top edge after top-left arc
        ctx.moveTo(r - delta, e);
        ctx.lineTo(w - (r - delta), e);
        // Top-right clipped arc
        ctx.arc(w - r, r, r, Math.atan2(-re, delta), Math.atan2(-delta, re), false);
        // Right edge
        ctx.lineTo(w - e, h - (r - delta));
        // Bottom-right clipped arc
        ctx.arc(w - r, h - r, r, Math.atan2(delta, re), Math.atan2(re, delta), false);
        // Bottom edge
        ctx.lineTo(r - delta, h - e);
        // Bottom-left clipped arc
        ctx.arc(r, h - r, r, Math.atan2(re, -delta), Math.atan2(delta, -re), false);
        // Left edge
        ctx.lineTo(e, r - delta);
        // Top-left clipped arc
        ctx.arc(r, r, r, Math.atan2(-delta, -re), Math.atan2(-re, -delta), false);
        ctx.closePath();
    });
}
