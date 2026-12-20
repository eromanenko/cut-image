import { dom } from './dom.js';
import { state, resetState } from './state.js';
import { redraw } from './renderer.js';
import { updateButtonStates, cancelRectMeasure } from './ui.js';
import { matchFileToDbKey } from './layout-pairing.js';
import { extractTiffDpi, extractImageDpi } from '../grid/dpi.js';
import { saveCurrentToDatabase, loadCurrentFromDatabase, getCurrentFileKey } from './ini-handler.js';
import { showAlert, showToast } from '../dialogs.js';
import { clearHistory } from './history.js';

let activeLoadToken = 0;

function isPdfFile(file) {
    return file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf');
}

export function sortFilesNaturally(files) {
    return Array.from(files).sort((a, b) =>
        a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' })
    );
}

export function updateQueueControls() {
    if (!dom.queueControls) return;
    const inQueue = state.imageQueue.length >= 2 && state.currentQueueIndex >= 0;
    dom.queueControls.classList.toggle('is-hidden', !inQueue);
    if (!inQueue) return;

    const file = state.imageQueue[state.currentQueueIndex];
    if (dom.queueIndicator) {
        dom.queueIndicator.textContent = `Image ${state.currentQueueIndex + 1} / ${state.imageQueue.length} (${file.name})`;
        dom.queueIndicator.title = file.name;
    }
    if (dom.prevImageBtn) dom.prevImageBtn.disabled = state.currentQueueIndex <= 0;
    if (dom.nextImageBtn) dom.nextImageBtn.disabled = state.currentQueueIndex >= state.imageQueue.length - 1;
}

export function saveCurrentLayoutBeforeSwitch() {
    if (!state.isImageLoaded || !state.currentFileName) return;
    const key = getCurrentFileKey();
    if (!key) return;
    const hasExactEntry = Object.prototype.hasOwnProperty.call(state.coordsDatabase, key);
    if (hasExactEntry) {
        saveCurrentToDatabase(false, false);
        return;
    }
    const hasCards = state.editMode === 'rect' ? state.rectCards.length > 0 : state.detectedCards.length > 0;
    if (!hasCards) return;
    const matchedKey = matchFileToDbKey(key, state.coordsDatabase);
    if (matchedKey && matchedKey !== key && !state.userEditedCoords) {
        return;
    }
    saveCurrentToDatabase(false, false);
}

export async function renderPdfPageForPreview(pageNumber) {
    if (!state.pdfDoc) return;
    cancelRectMeasure();
    try {
        const page = await state.pdfDoc.getPage(pageNumber);
        const viewport = page.getViewport({ scale: state.PDF_SCALE });

        dom.sourceCanvas.width = viewport.width;
        dom.sourceCanvas.height = viewport.height;

        dom.sourceCtx.clearRect(0, 0, dom.sourceCanvas.width, dom.sourceCanvas.height);
        await page.render({
            canvasContext: dom.sourceCtx,
            viewport: viewport
        }).promise;

        dom.canvas.width = dom.sourceCanvas.width;
        dom.canvas.height = dom.sourceCanvas.height;

        dom.pageIndicator.textContent = `Page ${pageNumber} / ${state.pdfDoc.numPages}`;
        dom.prevPageBtn.disabled = pageNumber <= 1;
        dom.nextPageBtn.disabled = pageNumber >= state.pdfDoc.numPages;
        if (dom.exportPdfBtn) {
            dom.exportPdfBtn.classList.toggle('is-hidden', state.pdfDoc.numPages < 2);
        }

        const pdfDpi = Math.round(72 * state.PDF_SCALE);
        if (dom.dpiInput) dom.dpiInput.value = pdfDpi;

        state.isImageLoaded = true;
        dom.canvas.parentElement.classList.remove('is-hidden');
        state.detectedCards = []; // clear previous detections on new page
        state.rectCards = [];
        state.selectedPoint = null;
        state.selectedRectCardIndex = -1;
        clearHistory();

        loadCurrentFromDatabase();

        redraw();
        updateButtonStates();
    } catch (err) {
        console.error("Error rendering PDF page:", err);
    }
}

async function loadPdfFile(file) {
    const token = ++activeLoadToken;
    resetState();
    state.currentFileName = file.name;
    state.originalFileName = file.name.substring(0, file.name.lastIndexOf('.')) || file.name;
    dom.prefixInput.value = state.originalFileName + "-";
    dom.prefixInput.dataset.autoFilled = 'true';
    if (dom.fileNameDisplay) dom.fileNameDisplay.textContent = file.name;

    state.isPdf = true;
    const requestedDpi = parseInt(dom.dpiInput.value) || 300;
    state.PDF_SCALE = requestedDpi / 72;
    dom.pdfControls.classList.remove('is-hidden');
    updateQueueControls();

    try {
        const arrayBuffer = await file.arrayBuffer();
        if (token !== activeLoadToken) return;
        const pdfjsLib = window['pdfjs-dist/build/pdf'];
        const doc = await pdfjsLib.getDocument({ data: arrayBuffer }).promise;
        if (token !== activeLoadToken) return;
        state.pdfDoc = doc;
        state.currentPreviewPage = 1;
        await renderPdfPageForPreview(state.currentPreviewPage);
    } catch (err) {
        if (token !== activeLoadToken) return;
        console.error("PDF load error:", err);
        await showAlert("Error loading PDF document.");
    }
}

async function loadSingleImageFile(file, { preserveCustomPrefix = false } = {}) {
    const token = ++activeLoadToken;
    resetState();
    state.currentFileName = file.name;
    state.originalFileName = file.name.substring(0, file.name.lastIndexOf('.')) || file.name;
    if (!preserveCustomPrefix || dom.prefixInput.dataset.autoFilled !== 'false') {
        dom.prefixInput.value = state.originalFileName + "-";
        dom.prefixInput.dataset.autoFilled = 'true';
    }
    if (dom.fileNameDisplay) dom.fileNameDisplay.textContent = file.name;

    state.isPdf = false;
    dom.pdfControls.classList.add('is-hidden');
    updateQueueControls();

    const fileBuffer = await file.arrayBuffer();
    if (token !== activeLoadToken) return;

    const isTiff = file.type === 'image/tiff' || file.type === 'image/tif'
        || file.name.toLowerCase().endsWith('.tif')
        || file.name.toLowerCase().endsWith('.tiff');

    if (isTiff && typeof UTIF !== 'undefined') {
        try {
            const ifds = UTIF.decode(fileBuffer);
            if (ifds.length === 0) {
                await showAlert("Could not decode TIFF file.");
                return;
            }
            UTIF.decodeImage(fileBuffer, ifds[0]);
            const rgba = UTIF.toRGBA8(ifds[0]);
            const w = ifds[0].width;
            const h = ifds[0].height;
            const tiffDpi = extractTiffDpi(ifds[0]);

            if (token !== activeLoadToken) return;

            dom.sourceCanvas.width = w;
            dom.sourceCanvas.height = h;
            const imgData = dom.sourceCtx.createImageData(w, h);
            imgData.data.set(new Uint8Array(rgba));
            dom.sourceCtx.putImageData(imgData, 0, 0);

            dom.canvas.width = w;
            dom.canvas.height = h;
            state.isImageLoaded = true;
            dom.canvas.parentElement.classList.remove('is-hidden');

            loadCurrentFromDatabase();

            // Re-apply detected DPI after loadCurrentFromDatabase() to prevent
            // the stored record from overwriting the actual scan resolution.
            if (tiffDpi && dom.dpiInput) {
                dom.dpiInput.value = tiffDpi;
            }

            redraw();
            updateButtonStates();
            updateQueueControls();
        } catch (err) {
            if (token !== activeLoadToken) return;
            console.error("TIFF decode error:", err);
            await showAlert("Error decoding TIFF file: " + err.message);
        }
        return;
    }

    const detectedDpi = extractImageDpi(new Uint8Array(fileBuffer), file.type);
    const objectUrl = URL.createObjectURL(file);
    await new Promise((resolve) => {
        const image = new Image();
        image.onload = () => {
            URL.revokeObjectURL(objectUrl);
            if (token !== activeLoadToken) {
                resolve();
                return;
            }
            dom.sourceCanvas.width = image.width;
            dom.sourceCanvas.height = image.height;
            dom.sourceCtx.drawImage(image, 0, 0);

            dom.canvas.width = image.width;
            dom.canvas.height = image.height;
            state.isImageLoaded = true;
            dom.canvas.parentElement.classList.remove('is-hidden');

            loadCurrentFromDatabase();

            // Re-apply detected DPI after loadCurrentFromDatabase() to prevent
            // the stored record from overwriting the actual scan resolution.
            if (detectedDpi && dom.dpiInput) {
                dom.dpiInput.value = detectedDpi;
            }

            redraw();
            updateButtonStates();
            updateQueueControls();
            resolve();
        };
        image.onerror = async () => {
            URL.revokeObjectURL(objectUrl);
            if (token === activeLoadToken) {
                await showAlert(`Failed to load image: ${file.name}`);
            }
            resolve();
        };
        image.src = objectUrl;
    });
}

export async function handleFileUpload(event) {
    const files = Array.from(event.target.files || []);
    event.target.value = '';
    if (files.length === 0) return;

    saveCurrentLayoutBeforeSwitch();

    if (files.length === 1) {
        state.imageQueue = [];
        state.currentQueueIndex = -1;
        updateQueueControls();
        if (isPdfFile(files[0])) {
            await loadPdfFile(files[0]);
        } else {
            await loadSingleImageFile(files[0]);
        }
        return;
    }

    const imageFiles = files.filter(f => !isPdfFile(f));
    const skippedPdfs = files.length - imageFiles.length;

    if (imageFiles.length === 0) {
        state.imageQueue = [];
        state.currentQueueIndex = -1;
        updateQueueControls();
        showToast('Multi-image queue supports images only — opened first PDF.');
        await loadPdfFile(files[0]);
        return;
    }

    if (imageFiles.length === 1) {
        state.imageQueue = [];
        state.currentQueueIndex = -1;
        updateQueueControls();
        if (skippedPdfs > 0) {
            showToast(`Skipped ${skippedPdfs} PDF file${skippedPdfs === 1 ? '' : 's'} in multi-image queue.`);
        }
        await loadSingleImageFile(imageFiles[0]);
        return;
    }

    state.imageQueue = sortFilesNaturally(imageFiles);
    state.currentQueueIndex = 0;
    if (skippedPdfs > 0) {
        showToast(`Skipped ${skippedPdfs} PDF file${skippedPdfs === 1 ? '' : 's'} in multi-image queue.`);
    }
    await loadSingleImageFile(state.imageQueue[0]);
}

export async function stepImageQueue(delta) {
    if (state.imageQueue.length < 2) return;
    const nextIdx = state.currentQueueIndex + delta;
    if (nextIdx < 0 || nextIdx >= state.imageQueue.length) return;

    saveCurrentLayoutBeforeSwitch();
    state.currentQueueIndex = nextIdx;
    await loadSingleImageFile(state.imageQueue[nextIdx], { preserveCustomPrefix: true });
}
