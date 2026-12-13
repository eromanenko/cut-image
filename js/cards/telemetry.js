// telemetry.js
import { dom } from './dom.js';
import { state } from './state.js';
import { getRectCardCorners } from './rect-mode.js';
import { getCurrentFileKey } from './ini-handler.js';

const telemetryQueue = [];
let isFlushingTelemetry = false;

function getTelemetryUrl() {
    return window.location.hostname.endsWith('.github.io')
        ? 'https://cut-image.netlify.app/.netlify/functions/save-dataset'
        : '/.netlify/functions/save-dataset';
}

function isTelemetryEnabled() {
    const checkbox = document.getElementById('ceShareDataCheckbox');
    return !!(checkbox && checkbox.checked);
}

/**
 * Compresses a source canvas to a smaller JPEG and returns it as a Base64 string.
 * This is to save bandwidth when sending telemetry.
 */
function getCompressedImageBase64(sourceCanvas, maxDimension = 1000, quality = 0.6) {
    if (!sourceCanvas) return null;

    const cw = sourceCanvas.width;
    const ch = sourceCanvas.height;
    if (cw === 0 || ch === 0) return null;

    let scale = 1;
    if (cw > maxDimension || ch > maxDimension) {
        scale = Math.min(maxDimension / cw, maxDimension / ch);
    }

    const newW = Math.round(cw * scale);
    const newH = Math.round(ch * scale);

    const tmpCanvas = document.createElement('canvas');
    tmpCanvas.width = newW;
    tmpCanvas.height = newH;
    const ctx = tmpCanvas.getContext('2d');

    // Draw scaled down
    ctx.drawImage(sourceCanvas, 0, 0, newW, newH);

    // Convert to base64 jpeg
    const dataUrl = tmpCanvas.toDataURL('image/jpeg', quality);
    // Remove "data:image/jpeg;base64," prefix to send pure base64
    return dataUrl.split(',')[1];
}

/**
 * Normalizes card polygons to [0.0, 1.0] for model training robustness.
 */
function normalizeCoordinates(polygons, width, height) {
    if (!width || !height) return [];
    return polygons.map(pts => pts.map(pt => ({
        x: pt.x / width,
        y: pt.y / height
    })));
}

async function flushTelemetryQueue() {
    if (isFlushingTelemetry) return;
    isFlushingTelemetry = true;
    try {
        const telemetryUrl = getTelemetryUrl();
        while (telemetryQueue.length > 0) {
            const payload = telemetryQueue.shift();
            try {
                const response = await fetch(telemetryUrl, {
                    method: 'POST',
                    headers: {
                        'Content-Type': 'application/json'
                    },
                    body: JSON.stringify(payload)
                });
                if (response.ok) {
                    console.log("Telemetry sent successfully. Thanks for contributing!");
                } else {
                    console.warn("Failed to send telemetry:", response.status);
                }
            } catch (err) {
                console.warn("Error sending telemetry (network issue):", err);
            }
        }
    } finally {
        isFlushingTelemetry = false;
    }
}

/**
 * Queues a background telemetry upload for any canvas + card polygon array.
 * Returns true if enqueued, false if skipped.
 */
export function sendTelemetryForCanvas(sourceCanvas, polygons, mode, { userEdited = true } = {}) {
    if (!isTelemetryEnabled()) return false;
    if (!sourceCanvas || !polygons || polygons.length === 0) return false;

    if (!userEdited) {
        console.log("Telemetry skipped: no manual edits made (model predicted perfectly).");
        return false;
    }

    try {
        console.log("Preparing telemetry data...");
        const imageBase64 = getCompressedImageBase64(sourceCanvas);
        if (!imageBase64) return false;

        const coordinates = normalizeCoordinates(polygons, sourceCanvas.width, sourceCanvas.height);
        telemetryQueue.push({
            image: imageBase64,
            coordinates,
            dimensions: {
                width: sourceCanvas.width,
                height: sourceCanvas.height
            },
            mode: mode || 'freeform',
            timestamp: new Date().toISOString()
        });

        flushTelemetryQueue();
        return true;
    } catch (e) {
        console.error("Error collecting telemetry data:", e);
        return false;
    }
}

export async function sendTelemetryData() {
    if (!isTelemetryEnabled()) return;

    const key = getCurrentFileKey();
    const record = key ? state.coordsDatabase[key] : null;
    if (record && record.telemetrySent) return;

    const isRect = state.editMode === 'rect';
    const polygons = isRect
        ? state.rectCards.map(c => getRectCardCorners(c))
        : state.detectedCards;

    const queued = sendTelemetryForCanvas(dom.sourceCanvas, polygons, state.editMode, {
        userEdited: state.userEditedCoords
    });
    if (queued && record) {
        record.telemetrySent = true;
    }
}
