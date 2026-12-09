// ============================================================
// Card Extractor — Content-Aware Fill Web Worker
// ============================================================

import { contentAwareFill } from './contentAwareFill.js';

self.onmessage = (e) => {
    const data = e.data;
    const { id } = data;
    try {
        if (Array.isArray(data.rois)) {
            const results = [];
            const transfer = [];
            for (const roi of data.rois) {
                const rgba = new Uint8ClampedArray(roi.rgbaBuffer);
                const cover = new Float32Array(roi.coverBuffer);
                const source = roi.sourceBuffer ? new Uint8Array(roi.sourceBuffer) : null;
                const filled = contentAwareFill(roi.w, roi.h, rgba, cover, source, roi.options);
                results.push(filled.buffer);
                transfer.push(filled.buffer);
            }
            self.postMessage({ id, ok: true, results }, transfer);
        } else {
            const rgba = new Uint8ClampedArray(data.rgbaBuffer);
            const cover = new Float32Array(data.coverBuffer);
            const source = data.sourceBuffer ? new Uint8Array(data.sourceBuffer) : null;
            const filled = contentAwareFill(data.w, data.h, rgba, cover, source, data.options);
            self.postMessage({ id, ok: true, results: [filled.buffer] }, [filled.buffer]);
        }
    } catch (err) {
        self.postMessage({ id, ok: false, error: err?.message || String(err) });
    }
};
