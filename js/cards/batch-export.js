import { state } from './state.js';
import { dom } from './dom.js';
import { injectPngDpi, injectJpegDpi } from '../grid/png-modifier.js';
import { extractTiffDpi, extractImageDpi } from '../grid/dpi.js';
import { createWarper } from './warp.js';
import { prepareCardExport, applyCanvasOrientation } from './export-utils.js';
import { prepareExportSource } from './lighting.js';
import { isEdgeEnhanceActive, applyEdgeEnhance } from './edge-enhance.js';
import { showToast } from '../dialogs.js';
import { buildPairedExportPlan, formatPairedCardName, getRecordCardCount } from './layout-pairing.js';
import { sendTelemetryForCanvas } from './telemetry.js';

// ---------------------------------------------------------------------------
// Geometry helpers (standalone, no state dependency)
// ---------------------------------------------------------------------------

/**
 * Compute the 4 corners of a rect-mode card given explicit dimensions.
 * Mirror of getRectCardCorners() from rect-mode.js but without state dependency.
 */
function getRectCornersFromRecord(card, rectWidth, rectHeight, rectSkew) {
    const W = rectWidth;
    const H = rectHeight;
    const S = rectSkew;

    const unrotated = [
        { x: card.x,     y: card.y         },
        { x: card.x + W, y: card.y + S     },
        { x: card.x + W, y: card.y + S + H },
        { x: card.x,     y: card.y + H     },
    ];

    if (!card.angle || card.angle === 0) return unrotated;

    const cx = card.x + W / 2;
    const cy = card.y + S / 2 + H / 2;
    const rad = (card.angle * Math.PI) / 180;
    const cos = Math.cos(rad);
    const sin = Math.sin(rad);

    return unrotated.map(pt => {
        const dx = pt.x - cx;
        const dy = pt.y - cy;
        return {
            x: cx + dx * cos - dy * sin,
            y: cy + dx * sin + dy * cos,
        };
    });
}

// ---------------------------------------------------------------------------
// Image loading
// ---------------------------------------------------------------------------

/**
 * Load a File into an ImageBitmap, respecting EXIF orientation via canvas trick.
 */
function loadImageFile(file) {
    return new Promise((resolve, reject) => {
        const url = URL.createObjectURL(file);
        const img = new Image();
        img.onload = () => {
            URL.revokeObjectURL(url);
            resolve(img);
        };
        img.onerror = () => {
            URL.revokeObjectURL(url);
            reject(new Error(`Failed to load image: ${file.name}`));
        };
        img.src = url;
    });
}

// ---------------------------------------------------------------------------
// Single-card cutting (mirrors export.js logic)
// ---------------------------------------------------------------------------

/**
 * Cut one card (defined by pts array) from srcCanvas using a shared warper.
 * Returns a Blob (PNG or JPG).
 */
async function cutCardToBlob(srcCanvas, warper, pts, outW, outH, dpi, format = 'png', quality = 90, applyPostCard = null, edgeEnhance = null, orientation = 'auto') {
    let tempCanvas;

    if (pts.length === 4) {
        tempCanvas = warper.warp(pts, outW, outH);
        if (applyPostCard) await applyPostCard(tempCanvas);
        if (edgeEnhance && isEdgeEnhanceActive(edgeEnhance)) {
            await applyEdgeEnhance(tempCanvas, edgeEnhance);
        }
    } else {
        tempCanvas = document.createElement('canvas');
        // Polygon clip (N-sided)
        let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
        for (const p of pts) {
            if (p.x < minX) minX = p.x;
            if (p.y < minY) minY = p.y;
            if (p.x > maxX) maxX = p.x;
            if (p.y > maxY) maxY = p.y;
        }
        minX = Math.max(0, Math.floor(minX));
        minY = Math.max(0, Math.floor(minY));
        maxX = Math.min(srcCanvas.width, Math.ceil(maxX));
        maxY = Math.min(srcCanvas.height, Math.ceil(maxY));

        const w = maxX - minX;
        const h = maxY - minY;
        tempCanvas.width = w;
        tempCanvas.height = h;
        const tCtx = tempCanvas.getContext('2d');

        tCtx.beginPath();
        tCtx.moveTo(pts[0].x - minX, pts[0].y - minY);
        for (let j = 1; j < pts.length; j++) {
            tCtx.lineTo(pts[j].x - minX, pts[j].y - minY);
        }
        tCtx.closePath();
        tCtx.clip();
        tCtx.drawImage(srcCanvas, minX, minY, w, h, 0, 0, w, h);
        tempCanvas = applyCanvasOrientation(tempCanvas, orientation);
    }

    let blob;
    if (format === 'jpg') {
        // For JPEG: fill transparent areas white (JPEG has no alpha)
        const flatCanvas = document.createElement('canvas');
        flatCanvas.width = tempCanvas.width;
        flatCanvas.height = tempCanvas.height;
        const flatCtx = flatCanvas.getContext('2d');
        flatCtx.fillStyle = '#ffffff';
        flatCtx.fillRect(0, 0, flatCanvas.width, flatCanvas.height);
        flatCtx.drawImage(tempCanvas, 0, 0);
        blob = await new Promise(resolve => flatCanvas.toBlob(resolve, 'image/jpeg', quality / 100));
        blob = await injectJpegDpi(blob, dpi);
    } else {
        blob = await new Promise(resolve => tempCanvas.toBlob(resolve, 'image/png'));
        blob = await injectPngDpi(blob, dpi);
    }
    return blob;
}

// ---------------------------------------------------------------------------
// Progress UI helpers
// ---------------------------------------------------------------------------

function showProgress(label, percent) {
    if (dom.batchProgressContainer) dom.batchProgressContainer.classList.remove('is-hidden');
    if (dom.batchProgressLabel) dom.batchProgressLabel.textContent = label;
    if (dom.batchProgressBar) dom.batchProgressBar.style.width = `${Math.round(percent)}%`;
}

function hideProgress() {
    if (dom.batchProgressContainer) dom.batchProgressContainer.classList.add('is-hidden');
    if (dom.batchProgressBar) dom.batchProgressBar.style.width = '0%';
}

function showSummary(processedCount, totalCards, notFound) {
    if (!dom.batchSummaryContainer) return;

    const notFoundHtml = notFound.length > 0
        ? `<div class="ce-batch-summary-warn">
               <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                   <path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/>
               </svg>
               <span>No coords found for: ${notFound.map(n => `<em>${n}</em>`).join(', ')}</span>
           </div>`
        : '';

    const loadErrorsHtml = (window._loadErrors || []).length > 0
        ? `<div class="ce-batch-summary-warn">
               <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                   <path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/>
               </svg>
               <span>Failed to load image: ${(window._loadErrors || []).map(n => `<em>${n}</em>`).join(', ')}</span>
           </div>`
        : '';

    dom.batchSummaryContainer.innerHTML = `
        <div class="ce-batch-summary-ok">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5">
                <polyline points="20 6 9 17 4 12"/>
            </svg>
            <span>Done! <strong>${totalCards}</strong> card${totalCards !== 1 ? 's' : ''} from <strong>${processedCount}</strong> file${processedCount !== 1 ? 's' : ''} saved to ZIP.</span>
        </div>
        ${notFoundHtml}
        ${loadErrorsHtml}
    `;
    dom.batchSummaryContainer.classList.remove('is-hidden');
    dom.batchSummaryContainer.addEventListener('click', clearSummary, { once: true });
}

export function clearSummary() {
    if (dom.batchSummaryContainer) {
        dom.batchSummaryContainer.innerHTML = '';
        dom.batchSummaryContainer.classList.add('is-hidden');
    }
}

// ---------------------------------------------------------------------------
// Main batch export function
// ---------------------------------------------------------------------------

/**
 * @param {File[]} files - image files to process
 * @param {{ format: 'png'|'jpg', quality: number }} [settings] - export settings
 */
export async function runBatchExport(files, settings = {}) {
    if (!files || files.length === 0) return;

    const db = state.coordsDatabase;
    if (!db || Object.keys(db).length === 0) return;

    clearSummary();

    const format = settings.format || 'png';
    const quality = settings.quality != null ? settings.quality : 90;
    const ext = format === 'jpg' ? 'jpg' : 'png';
    const orientation = settings.orientation ?? (dom.exportOrientationSelect ? dom.exportOrientationSelect.value : 'auto');
    const normalizeLighting = !!settings.normalizeLighting;
    const autoWhiteBalance = !!settings.autoWhiteBalance;
    const edgeEnhance = settings.edgeEnhance || state.edgeEnhance;
    let warnedOpenCv = false;
    let warnedWb = false;

    // Disable the export buttons during processing
    const prevExportQueueLabel = dom.iniStatsExportQueueBtn
        ? dom.iniStatsExportQueueBtn.textContent
        : 'Export Queue';
    if (dom.batchExportBtn) {
        dom.batchExportBtn.disabled = true;
        dom.batchExportBtn.textContent = 'Processing…';
    }
    if (dom.iniStatsExportQueueBtn) {
        dom.iniStatsExportQueueBtn.disabled = true;
        dom.iniStatsExportQueueBtn.textContent = 'Processing…';
    }

    let zip = new JSZip();
    let zipPart = 1;
    let currentZipSize = 0;
    const maxMb = parseFloat(dom.batchZipSizeInput?.value) || 1000;
    const MAX_ZIP_SIZE = maxMb * 1024 * 1024;

    let totalCards = 0;
    let processedFiles = 0;
    let notFound = [];
    const loadErrors = [];
    const openedPdfDocs = [];
    window._loadErrors = loadErrors; // Hack to pass it to showSummary without changing its signature

    const downloadZip = async (currentZip, part) => {
        showProgress(`Generating archive part ${part}…`, 99);
        await new Promise(r => setTimeout(r, 0));
        const content = await currentZip.generateAsync({ type: 'blob' });
        const date = new Date().toISOString().slice(0, 10);
        const a = document.createElement('a');
        a.href = URL.createObjectURL(content);
        a.download = `cards_batch_${date}_part${part}.zip`;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        URL.revokeObjectURL(a.href);
    };


    try {
        const expandedFiles = [];
        const extraNotFound = [];
        for (const item of files) {
            const isPdf = !item.isPdfPage && (
                item.type === 'application/pdf' ||
                (item.name && item.name.toLowerCase().endsWith('.pdf'))
            );
            if (!isPdf) {
                expandedFiles.push(item);
                continue;
            }
            try {
                const pdfjsLib = window['pdfjs-dist/build/pdf'];
                if (!pdfjsLib) throw new Error('PDF.js is not loaded.');
                const data = await item.arrayBuffer();
                const doc = await pdfjsLib.getDocument({ data }).promise;
                openedPdfDocs.push(doc);

                let matchedAnyPage = false;
                for (let p = 1; p <= doc.numPages; p++) {
                    const pageKey = `${item.name}#page_${p}`;
                    if (getRecordCardCount(db[pageKey]) > 0) {
                        expandedFiles.push({
                            name: pageKey,
                            pdfDoc: doc,
                            pageNumber: p,
                            isPdfPage: true,
                        });
                        matchedAnyPage = true;
                    }
                }
                if (!matchedAnyPage) {
                    extraNotFound.push(item.name);
                }
            } catch (e) {
                console.warn(`Batch export: could not load ${item.name}`, e);
                loadErrors.push(item.name);
            }
        }

        const plan = buildPairedExportPlan({
            files: expandedFiles,
            db,
            pairs: settings.layoutPairs ?? state.layoutPairs,
            startNumber: settings.startNumber ?? state.batchStartNumber ?? 1,
            rawPrefix: settings.rawPrefix ?? ((dom.prefixInput && dom.prefixInput.dataset.autoFilled === 'false') ? dom.prefixInput.value : ''),
            ext,
        });

        notFound = [...extraNotFound, ...plan.notFound];
        const tasks = plan.tasks;

        for (let ti = 0; ti < tasks.length; ti++) {
            const task = tasks[ti];
            const { file, record, side, startCardNum, padWidth, cleanPrefix } = task;
            const fileName = file.name;

            // Update progress before processing each file
            const progressPercent = (ti / tasks.length) * 100;
            showProgress(`Processing ${ti + 1} / ${tasks.length}: ${fileName}`, progressPercent);

            // Yield to browser so the UI can repaint
            await new Promise(r => setTimeout(r, 0));

            const cardList = record.editMode === 'freeform' ? (record.cards || []) : (record.rectCards || []);
            if (cardList.length === 0) {
                notFound.push(fileName);
                continue;
            }

            const srcCanvas = document.createElement('canvas');
            const srcCtx = srcCanvas.getContext('2d', { willReadFrequently: true });
            
            let detectedDpi = null;
            try {
                if (file.isPdfPage && file.pdfDoc) {
                    const page = await file.pdfDoc.getPage(file.pageNumber);
                    const pageDpi = record.dpi || 300;
                    const viewport = page.getViewport({ scale: pageDpi / 72 });
                    srcCanvas.width = viewport.width;
                    srcCanvas.height = viewport.height;
                    srcCtx.clearRect(0, 0, srcCanvas.width, srcCanvas.height);
                    await page.render({ canvasContext: srcCtx, viewport }).promise;
                    if (typeof page.cleanup === 'function') page.cleanup();
                } else {
                    const isTiff = file.type.includes('tiff') || file.name.toLowerCase().endsWith('.tif') || file.name.toLowerCase().endsWith('.tiff');
                    if (isTiff && typeof UTIF !== 'undefined') {
                        const fileBuffer = await file.arrayBuffer();
                        const ifds = UTIF.decode(fileBuffer);
                        if (ifds.length === 0) throw new Error("Could not decode TIFF file.");
                        detectedDpi = extractTiffDpi(ifds[0]);
                        UTIF.decodeImage(fileBuffer, ifds[0]);
                        const rgba = UTIF.toRGBA8(ifds[0]);
                        const w = ifds[0].width;
                        const h = ifds[0].height;
                        
                        srcCanvas.width = w;
                        srcCanvas.height = h;
                        const imgData = srcCtx.createImageData(w, h);
                        imgData.data.set(new Uint8Array(rgba));
                        srcCtx.putImageData(imgData, 0, 0);
                    } else {
                        const headerBuffer = await file.slice(0, 65536).arrayBuffer();
                        detectedDpi = extractImageDpi(new Uint8Array(headerBuffer), file.type);
                        const img = await loadImageFile(file);
                        srcCanvas.width = img.naturalWidth;
                        srcCanvas.height = img.naturalHeight;
                        srcCtx.drawImage(img, 0, 0);
                    }
                }
            } catch (e) {
                console.warn(`Batch export: could not load ${fileName}`, e);
                loadErrors.push(fileName);
                continue;
            }

            const dpi = detectedDpi || record.dpi || 300;
            const isRect = record.editMode === 'rect';
            const allPolys = isRect
                ? cardList.map(c => getRectCornersFromRecord(c, record.rectWidth, record.rectHeight, record.rectSkew || 0))
                : cardList;
            if (record.userEditedCoords && !record.telemetrySent) {
                if (sendTelemetryForCanvas(srcCanvas, allPolys, record.editMode || 'freeform', { userEdited: true })) {
                    record.telemetrySent = true;
                }
            }
            const prepared = prepareExportSource(srcCanvas, allPolys, {
                normalizeLighting,
                autoWhiteBalance,
                onWarn: (msg, code) => {
                    if (code === 'no-opencv' && warnedOpenCv) return;
                    if (code === 'wb-skipped' && warnedWb) return;
                    if (code === 'no-opencv') warnedOpenCv = true;
                    if (code === 'wb-skipped') warnedWb = true;
                    showToast(msg);
                },
            });
            const exportCanvas = prepared.canvas;
            const hasQuad = isRect || cardList.some(pts => pts.length === 4);
            const warper = hasQuad ? createWarper(exportCanvas) : null;

            try {
                for (let i = 0; i < cardList.length; i++) {
                    const rawPts = allPolys[i];
                    const { pts, outW, outH } = prepareCardExport(rawPts, {
                        isRect,
                        rectWidth: record.rectWidth,
                        rectHeight: record.rectHeight,
                        orientation,
                    });

                    const blob = await cutCardToBlob(
                        exportCanvas, warper, pts, outW, outH, dpi, format, quality, prepared.applyPostCard, edgeEnhance, orientation
                    );
                    const entryName = formatPairedCardName({
                        cardNum: startCardNum + i,
                        padWidth,
                        side,
                        prefix: cleanPrefix,
                        ext,
                    });
                    zip.file(entryName, blob);
                    currentZipSize += blob.size;
                    totalCards++;

                    if (currentZipSize >= MAX_ZIP_SIZE) {
                        await downloadZip(zip, zipPart);
                        zipPart++;
                        zip = new JSZip();
                        currentZipSize = 0;
                        // Small delay to allow GC
                        await new Promise(r => setTimeout(r, 500));
                    }
                }
            } finally {
                if (warper) warper.dispose();
            }

            processedFiles++;

            // Update progress bar to reflect completion of this file
            showProgress(`Processing ${ti + 1} / ${tasks.length}…`, ((ti + 1) / tasks.length) * 100);
            await new Promise(r => setTimeout(r, 0));
        }

        if (totalCards === 0) {
            hideProgress();
            showSummary(0, 0, notFound);
            return;
        }

        if (currentZipSize > 0 || zipPart === 1 && totalCards > 0) {
            if (zipPart === 1) {
                showProgress('Generating archive…', 99);
                await new Promise(r => setTimeout(r, 0));
                const content = await zip.generateAsync({ type: 'blob' });
                const date = new Date().toISOString().slice(0, 10);
                const a = document.createElement('a');
                a.href = URL.createObjectURL(content);
                a.download = `cards_batch_${date}.zip`;
                document.body.appendChild(a);
                a.click();
                document.body.removeChild(a);
                URL.revokeObjectURL(a.href);
            } else {
                if (Object.keys(zip.files).length > 0) {
                    await downloadZip(zip, zipPart);
                }
            }
        }


    } catch (e) {
        console.error('Batch export error:', e);
    } finally {
        for (const doc of openedPdfDocs) {
            try {
                if (doc && typeof doc.destroy === 'function') doc.destroy();
            } catch (_) {
                // ignore cleanup errors
            }
        }
        hideProgress();
        showSummary(processedFiles, totalCards, notFound);

        if (dom.batchExportBtn) {
            dom.batchExportBtn.disabled = false;
            dom.batchExportBtn.textContent = 'Batch Export…';
        }
        if (dom.iniStatsExportQueueBtn) {
            dom.iniStatsExportQueueBtn.disabled = false;
            dom.iniStatsExportQueueBtn.textContent = prevExportQueueLabel;
        }
    }
}
