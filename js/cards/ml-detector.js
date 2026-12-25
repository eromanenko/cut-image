import { state } from './state.js';
import { dom, getTargetSizes } from './dom.js';
import { orderPoints, sortDetectedCards, getPolygonArea } from './utils.js';
import { applyDetectedToRectMode } from './rect-mode.js';
import { refineCardCorners } from './edge-refine.js';

let session = null;
let isSessionLoading = false;

// Size filter tolerances for AI detections vs. target sizes (see BACKLOG item 14)
const SIZE_SIDE_TOLERANCE = 0.15;   // ±15 % on long and short side
const SIZE_ASPECT_TOLERANCE = 0.10; // ±10 % on aspect ratio

/** Target sizes converted to px ({long, short}), or [] when sizes/DPI aren't set. */
function getTargetSizesPx() {
    if (state.editMode === 'rect') {
        if (state.rectWidth > 0 && state.rectHeight > 0) {
            return [{
                long: Math.max(state.rectWidth, state.rectHeight),
                short: Math.min(state.rectWidth, state.rectHeight),
            }];
        }
        return [];
    }
    const dpi = parseFloat(dom.dpiInput?.value) || 0;
    if (dpi <= 0) return [];
    return getTargetSizes().map(s => ({
        long: (Math.max(s.w, s.h) * dpi) / 25.4,
        short: (Math.min(s.w, s.h) * dpi) / 25.4,
    }));
}

/**
 * Best matching target for a detection of size w × h px.
 * @returns {{target: {long: number, short: number}, ok: boolean} | null}
 */
function matchTargetSize(w, h, targetsPx) {
    const long = Math.max(w, h);
    const short = Math.min(w, h);
    if (short <= 0) return null;
    let best = null;
    let bestErr = Infinity;
    for (const t of targetsPx) {
        const sideErr = Math.max(Math.abs(long / t.long - 1), Math.abs(short / t.short - 1));
        const aspectErr = Math.abs((long / short) / (t.long / t.short) - 1);
        if (sideErr < bestErr) {
            bestErr = sideErr;
            best = { target: t, ok: sideErr <= SIZE_SIDE_TOLERANCE && aspectErr <= SIZE_ASPECT_TOLERANCE };
        }
    }
    return best;
}

// ⚠️ UPGRADE GUIDE for onnxruntime-web >= 1.22
// ort.min.js no longer includes the wasm backend by default.
// Migration steps:
//   1. In index.html replace the script tag with:
//      <script type="module" src="https://cdn.jsdelivr.net/npm/onnxruntime-web@latest/dist/ort.wasm.bundle.min.mjs"></script>
//   2. Remove "import { ort }" pattern — the global `ort` will still be set on window.
//   3. Update wasmPaths version below to match.
//   4. Optionally switch executionProviders to ['webgpu', 'wasm'] for GPU acceleration.
export async function initML() {
    if (session) return;
    if (isSessionLoading) {
        // Wait until it's loaded if already in progress
        while (isSessionLoading) {
            await new Promise(r => setTimeout(r, 100));
        }
        return;
    }

    try {
        isSessionLoading = true;
        // Make sure ORT is loaded
        if (typeof ort === 'undefined') {
            throw new Error("ONNX Runtime Web is not loaded. Check your internet connection.");
        }
        // Load the ONNX model
        ort.env.wasm.wasmPaths = 'https://cdn.jsdelivr.net/npm/onnxruntime-web@1.21.0/dist/';
        session = await ort.InferenceSession.create('models/best.onnx', { executionProviders: ['wasm'] });
        console.log("ML Model loaded successfully");
    } catch (e) {
        console.error("Failed to load ML model:", e);
        throw e;
    } finally {
        isSessionLoading = false;
    }
}

export async function detectCardsML() {
    await initML();

    state.detectedCards.length = 0;

    const imgsz = 1024;
    const srcW = dom.sourceCanvas.width;
    const srcH = dom.sourceCanvas.height;
    
    // Letterbox padding to maintain aspect ratio
    const scale = Math.min(imgsz / srcW, imgsz / srcH);
    const newW = Math.round(srcW * scale);
    const newH = Math.round(srcH * scale);
    const padX = (imgsz - newW) / 2;
    const padY = (imgsz - newH) / 2;

    const offCanvas = document.createElement('canvas');
    offCanvas.width = imgsz;
    offCanvas.height = imgsz;
    const offCtx = offCanvas.getContext('2d', { willReadFrequently: true });
    
    offCtx.fillStyle = '#727272'; // YOLO padding color
    offCtx.fillRect(0, 0, imgsz, imgsz);
    offCtx.drawImage(dom.sourceCanvas, padX, padY, newW, newH);

    const imgData = offCtx.getImageData(0, 0, imgsz, imgsz);
    const data = imgData.data;

    // Convert to Float32Array [1, 3, 1024, 1024] and normalize to 0-1
    const floatData = new Float32Array(3 * imgsz * imgsz);
    let offset = 0;
    for (let c = 0; c < 3; c++) {
        for (let y = 0; y < imgsz; y++) {
            for (let x = 0; x < imgsz; x++) {
                const idx = (y * imgsz + x) * 4 + c;
                floatData[offset++] = data[idx] / 255.0;
            }
        }
    }

    const tensor = new ort.Tensor('float32', floatData, [1, 3, imgsz, imgsz]);

    // Run inference
    const feeds = {};
    feeds[session.inputNames[0]] = tensor;
    const results = await session.run(feeds);
    
    const output = results[session.outputNames[0]].data; 
    
    const numAnchors = 21504; // 1024x1024 standard anchor count
    const confThreshold = 0.5;

    let predictions = [];

    // output is contiguous array in shape [1, 6, 21504]
    // 0:cx, 1:cy, 2:w, 3:h, 4:conf, 5:angle
    for (let i = 0; i < numAnchors; i++) {
        const conf = output[4 * numAnchors + i];
        if (conf > confThreshold) {
            const cx = output[0 * numAnchors + i];
            const cy = output[1 * numAnchors + i];
            const w = output[2 * numAnchors + i];
            const h = output[3 * numAnchors + i];
            const angle = output[5 * numAnchors + i];

            predictions.push({ cx, cy, w, h, angle, conf });
        }
    }

    // Sort by confidence descending
    predictions.sort((a, b) => b.conf - a.conf);

    // NMS (Non-Maximum Suppression) based on center distance
    let finalDetections = [];
    const minCenterDistSq = (imgsz * 0.05) ** 2;

    for (const p of predictions) {
        let duplicate = false;
        for (const f of finalDetections) {
            const distSq = (p.cx - f.cx)**2 + (p.cy - f.cy)**2;
            if (distSq < minCenterDistSq) {
                duplicate = true;
                break;
            }
        }
        if (!duplicate) {
            finalDetections.push(p);
        }
    }

    const shouldRefine = dom.refineCornersCheckbox ? dom.refineCornersCheckbox.checked : true;
    const refineBand = Math.min(60, Math.max(10, Math.round(6 / scale)));

    // Filter detections by target sizes (if set). Never drop everything: in that case
    // the DPI is probably wrong, so keep all and don't use sizes for refinement either.
    const targetsPx = getTargetSizesPx();
    let detections = finalDetections.map(d => ({ d, match: null }));
    if (targetsPx.length > 0 && detections.length > 0) {
        for (const item of detections) {
            item.match = matchTargetSize(item.d.w / scale, item.d.h / scale, targetsPx);
        }
        const kept = detections.filter(item => item.match && item.match.ok);
        const ignored = detections.length - kept.length;
        if (kept.length === 0) {
            detections.forEach(item => { item.match = null; });
            const msg = state.editMode === 'rect'
                ? 'No detection matches the Rectangle Width/Height.'
                : 'No detection matches the target sizes. Check the DPI setting';
            import('../dialogs.js').then(dlg => dlg.showToast(msg));
        } else {
            detections = kept;
            if (ignored > 0) {
                import('../dialogs.js').then(dlg => dlg.showToast(
                    `Ignored ${ignored} detection${ignored === 1 ? '' : 's'} that don't match the target sizes`));
            }
        }
    }

    // Convert from letterbox space back to original canvas space
    for (const { d, match } of detections) {
        const origCx = (d.cx - padX) / scale;
        const origCy = (d.cy - padY) / scale;
        const origW = d.w / scale;
        const origH = d.h / scale;
        
        const cosA = Math.cos(d.angle);
        const sinA = Math.sin(d.angle);
        
        const dx1 = (origW / 2) * cosA;
        const dy1 = (origW / 2) * sinA;
        
        const dx2 = -(origH / 2) * sinA;
        const dy2 = (origH / 2) * cosA;

        let corners = [
            { x: origCx + dx1 + dx2, y: origCy + dy1 + dy2 },
            { x: origCx - dx1 + dx2, y: origCy - dy1 + dy2 },
            { x: origCx - dx1 - dx2, y: origCy - dy1 - dy2 },
            { x: origCx + dx1 - dx2, y: origCy + dy1 - dy2 }
        ];

        const ordered = orderPoints(corners);
        if (shouldRefine) {
            const refineOpts = { band: refineBand };
            if (match && match.ok) {
                refineOpts.expectedSize = { w: match.target.long, h: match.target.short };
            }
            state.detectedCards.push(orderPoints(refineCardCorners(dom.sourceCanvas, ordered, refineOpts)));
        } else {
            state.detectedCards.push(ordered);
        }
    }

    sortDetectedCards();

    if (state.expectedCardCount !== null && state.detectedCards.length > state.expectedCardCount) {
        state.detectedCards.sort((a, b) => {
            return getPolygonArea(b) - getPolygonArea(a);
        });
        state.detectedCards = state.detectedCards.slice(0, state.expectedCardCount);
        sortDetectedCards();
    }

    // Populate rect mode cards if needed
    if (state.editMode === 'rect') {
        applyDetectedToRectMode(dom);
    }

    if (state.expectedCardCount !== null) {
        const total = state.editMode === 'rect' ? state.rectCards.length : state.detectedCards.length;
        if (total < state.expectedCardCount) {
            import('../dialogs.js').then(d => d.showToast(`Only ${total} of ${state.expectedCardCount} cards found`));
            import('./ui.js').then(ui => ui.blinkOverviewWindow());
        }
    }

    return state.detectedCards.length + state.rectCards.length;
}
