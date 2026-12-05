import { dom } from './dom.js';
import { state } from './state.js';
import { updateButtonStates, isIniEnabled } from './ui.js';
import { getRectCardCorners } from './rect-mode.js';
import { injectPngDpi } from '../grid/png-modifier.js';
import { generateCurrentIniFileContent } from './ini-handler.js';
import { showAlert } from '../dialogs.js';
import { sendTelemetryData } from './telemetry.js';
import { createWarper } from './warp.js';

function getExportOptions() {
    const format = dom.exportFormatJpg && dom.exportFormatJpg.checked ? 'jpg' : 'png';
    return {
        prefix: dom.prefixInput.value,
        dpi: parseFloat(dom.dpiInput.value) || 300,
        format,
        quality: dom.exportQualitySlider ? parseInt(dom.exportQualitySlider.value, 10) : 90,
        ext: format === 'jpg' ? 'jpg' : 'png',
    };
}

/** Warps (or masks, for N-gons) one card and encodes it as a PNG/JPG blob. */
async function renderCardBlob(warper, i, isRect, format, quality, dpi) {
    const pts = isRect ? getRectCardCorners(state.rectCards[i]) : state.detectedCards[i];
    let tempCanvas;

    if (pts.length === 4) {
        let outW, outH;
        if (isRect) {
            outW = state.rectWidth;
            outH = state.rectHeight;
        } else {
            const widthA = Math.hypot(pts[2].x - pts[3].x, pts[2].y - pts[3].y);
            const widthB = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
            const heightA = Math.hypot(pts[1].x - pts[2].x, pts[1].y - pts[2].y);
            const heightB = Math.hypot(pts[0].x - pts[3].x, pts[0].y - pts[3].y);
            outW = Math.round(Math.max(widthA, widthB));
            outH = Math.round(Math.max(heightA, heightB));
        }

        tempCanvas = warper.warp(pts, outW, outH);
    } else {
        tempCanvas = document.createElement('canvas');
        // For N-sided polygons, find bounding box and mask
        let minX = Infinity, minY = Infinity;
        let maxX = -Infinity, maxY = -Infinity;
        for (const p of pts) {
            minX = Math.min(minX, p.x);
            minY = Math.min(minY, p.y);
            maxX = Math.max(maxX, p.x);
            maxY = Math.max(maxY, p.y);
        }

        // Keep within image bounds
        minX = Math.max(0, Math.floor(minX));
        minY = Math.max(0, Math.floor(minY));
        maxX = Math.min(dom.sourceCanvas.width, Math.ceil(maxX));
        maxY = Math.min(dom.sourceCanvas.height, Math.ceil(maxY));

        const outW = maxX - minX;
        const outH = maxY - minY;

        tempCanvas.width = outW;
        tempCanvas.height = outH;
        const tCtx = tempCanvas.getContext('2d');

        // Create clipping mask
        tCtx.beginPath();
        tCtx.moveTo(pts[0].x - minX, pts[0].y - minY);
        for (let j = 1; j < pts.length; j++) {
            tCtx.lineTo(pts[j].x - minX, pts[j].y - minY);
        }
        tCtx.closePath();
        tCtx.clip();

        // Draw image portion
        tCtx.drawImage(
            dom.sourceCanvas,
            minX, minY, outW, outH,
            0, 0, outW, outH
        );
    }

    if (format === 'jpg') {
        const flatCanvas = document.createElement('canvas');
        flatCanvas.width = tempCanvas.width;
        flatCanvas.height = tempCanvas.height;
        const flatCtx = flatCanvas.getContext('2d');
        flatCtx.fillStyle = '#ffffff';
        flatCtx.fillRect(0, 0, flatCanvas.width, flatCanvas.height);
        flatCtx.drawImage(tempCanvas, 0, 0);
        return new Promise(resolve => flatCanvas.toBlob(resolve, 'image/jpeg', quality / 100));
    }
    const blob = await new Promise(resolve => tempCanvas.toBlob(resolve, 'image/png'));
    return injectPngDpi(blob, dpi);
}

function downloadBlob(blob, filename) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(a.href);
}

/** Returns the file name a card will get when exported, e.g. "card_03.png". */
export function getCardFileName(cardIndex) {
    const { prefix, ext } = getExportOptions();
    return `${prefix}${String(cardIndex + 1).padStart(2, '0')}.${ext}`;
}

export function getExportExt() {
    return getExportOptions().ext;
}

/** Exports one card as a direct file download (no ZIP). */
export async function exportSingleCard(cardIndex) {
    const isRect = state.editMode === 'rect';
    const cards = isRect ? state.rectCards : state.detectedCards;
    if (cardIndex < 0 || cardIndex >= cards.length) return;

    const { format, quality, dpi } = getExportOptions();
    let warper = null;
    try {
        warper = createWarper(dom.sourceCanvas);
        const blob = await renderCardBlob(warper, cardIndex, isRect, format, quality, dpi);
        downloadBlob(blob, getCardFileName(cardIndex));
    } catch (e) {
        console.error(e);
        await showAlert('Error saving card.');
    } finally {
        if (warper) warper.dispose();
    }
}

export async function exportCards() {
    const isRect = state.editMode === 'rect';
    const cardCount = isRect ? state.rectCards.length : state.detectedCards.length;

    if (cardCount === 0) return;

    if (state.expectedCardCount !== null && cardCount !== state.expectedCardCount) {
        const { showConfirm } = await import('../dialogs.js');
        const proceed = await showConfirm(`Detected cards count (${cardCount}) does not match the expected count (${state.expectedCardCount}). Continue downloading?`);
        if (!proceed) return;
    }

    // Send telemetry in the background if the user agreed
    sendTelemetryData();

    dom.downloadButton.disabled = true;
    dom.downloadButton.textContent = "Processing Archive...";
    const { prefix, dpi, format, quality, ext } = getExportOptions();

    let warper = null;
    try {
        const zip = new JSZip();
        warper = createWarper(dom.sourceCanvas);

        for (let i = 0; i < cardCount; i++) {
            const blob = await renderCardBlob(warper, i, isRect, format, quality, dpi);
            const padIndex = String(i + 1).padStart(2, '0');
            zip.file(`${prefix}${padIndex}.${ext}`, blob);
        }

        warper.dispose();
        warper = null;

        if (isIniEnabled()) {
            const iniContent = generateCurrentIniFileContent();
            if (iniContent) {
                zip.file(`${state.originalFileName}.ini`, iniContent);
            }
        }

        const content = await zip.generateAsync({ type: "blob" });
        downloadBlob(content, state.originalFileName + "_cards.zip");

    } catch (e) {
        console.error(e);
        await showAlert("Error generating card archive.");
    } finally {
        if (warper) warper.dispose();
        dom.downloadButton.disabled = false;
        updateButtonStates();
    }
}
