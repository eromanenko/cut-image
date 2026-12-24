export const dom = {};

export function initDom() {
    dom.fileInput = document.getElementById("ceFileInput");
    dom.prefixInput = document.getElementById("cePrefixInput");
    dom.drawShapeBtn = document.getElementById("ceDrawShapeBtn");
    dom.undoBtn = document.getElementById("ceUndoBtn");
    dom.redoBtn = document.getElementById("ceRedoBtn");
    dom.processButton = document.getElementById("ceProcessButton");
    dom.downloadButton = document.getElementById("ceDownloadButton");
    dom.saveCoordsButton = document.getElementById("ceSaveCoordsButton");
    dom.viewCoordsButton = document.getElementById("ceViewCoordsButton");
    dom.loadCoordsButton = document.getElementById("ceLoadCoordsButton");
    dom.loadCoordsInput = document.getElementById("ceLoadCoordsInput");
    dom.viewCoordsCount = document.getElementById("ceViewCoordsCount");
    dom.canvas = document.getElementById("ceCanvas");
    dom.ctx = dom.canvas.getContext("2d");

    dom.pdfControls = document.getElementById("cePdfControls");
    dom.prevPageBtn = document.getElementById("cePrevPageBtn");
    dom.nextPageBtn = document.getElementById("ceNextPageBtn");
    dom.pageIndicator = document.getElementById("cePageIndicator");
    dom.exportPdfBtn = document.getElementById("ceExportPdfBtn");

    dom.queueControls = document.getElementById("ceQueueControls");
    dom.prevImageBtn = document.getElementById("cePrevImageBtn");
    dom.nextImageBtn = document.getElementById("ceNextImageBtn");
    dom.queueIndicator = document.getElementById("ceQueueIndicator");
    dom.exportQueueBtn = document.getElementById("ceExportQueueBtn");

    dom.lineColor = document.getElementById("ceLineColor");
    dom.lineOpacity = document.getElementById("ceLineOpacity");
    dom.lineOpacityVal = document.getElementById("ceLineOpacityVal");

    dom.zoomCheckbox = document.getElementById("ceZoomCheckbox");
    dom.zoomAutoContrastCheckbox = document.getElementById("ceZoomAutoContrastCheckbox");
    dom.zoomContainer = document.getElementById("ceZoomContainer");
    dom.zoomCanvas = document.getElementById("ceZoomCanvas");
    dom.zoomCtx = dom.zoomCanvas.getContext("2d", { willReadFrequently: true });
    dom.zoomTitle = document.getElementById("ceZoomTitle");
    dom.zoomResizer = document.getElementById("ceZoomResizer");

    dom.minimapCheckbox = document.getElementById("ceMinimapCheckbox");
dom.dimensionsCheckbox = document.getElementById("ceDimensionsCheckbox");
    dom.minimapContainer = document.getElementById("ceMinimapContainer");
    dom.minimapTitle = document.getElementById("ceMinimapTitle");
    dom.minimapCanvas = document.getElementById("ceMinimapCanvas");
    if (dom.minimapCanvas) {
        dom.minimapCtx = dom.minimapCanvas.getContext("2d");
    }

    dom.sizeListContainer = document.getElementById("ceSizeListContainer");
    dom.addSizeBtn = document.getElementById("ceAddSizeBtn");
    dom.dpiInput = document.getElementById("ceDpiInput");

    dom.sourceCanvas = document.createElement("canvas");
    dom.sourceCtx = dom.sourceCanvas.getContext("2d", { willReadFrequently: true });

    // Mode toggle
    dom.freeformModeBtn = document.getElementById("ceFreeformModeBtn");
    dom.rectModeBtn = document.getElementById("ceRectModeBtn");

    // Rect-mode controls row
    dom.rectControls = document.getElementById("ceRectControls");
    dom.rectWidthPx = document.getElementById("ceRectWidthPx");
    dom.rectHeightPx = document.getElementById("ceRectHeightPx");
    dom.rectSkewPx = document.getElementById("ceRectSkewPx");
    dom.rectMeasureWBtn = document.getElementById("ceRectMeasureWBtn");
    dom.rectMeasureHBtn = document.getElementById("ceRectMeasureHBtn");

    // Freeform-only rows (for show/hide on mode switch)
    dom.freeformDimensionsRow = document.getElementById("ceFreeformDimensionsRow");

    // Mode-specific instruction spans & guide cards
    dom.instrFreeform = document.getElementById("ceInstrFreeform");
    dom.instrRect     = document.getElementById("ceInstrRect");
    dom.guideFreeform = document.getElementById("ceGuideFreeform");
    dom.guideRect     = document.getElementById("ceGuideRect");

    // Calculator
    dom.calcBtnFreeform = document.getElementById("ceFreeformCalcBtn");
    dom.calcBtnRect = document.getElementById("ceRectCalcBtn");
    dom.calcModal = document.getElementById("ceCalcModal");
    dom.calcMmW = document.getElementById("ceCalcMmW");
    dom.calcMmH = document.getElementById("ceCalcMmH");
    dom.calcPxW = document.getElementById("ceCalcPxW");
    dom.calcPxH = document.getElementById("ceCalcPxH");
    dom.calcDpi = document.getElementById("ceCalcDpi");
    dom.calcPreset = document.getElementById("ceCalcPreset");
    dom.calcApplyBtn = document.getElementById("ceCalcApplyBtn");
    dom.calcCancelBtn = document.getElementById("ceCalcCancelBtn");
    dom.calcCancelX = document.getElementById("ceCalcCancelX");
    dom.fileNameDisplay = document.getElementById("ceFileName");

    // INI Stats Modal
    dom.iniStatsModal = document.getElementById("ceIniStatsModal");
    dom.iniStatsList = document.getElementById("ceIniStatsList");
    dom.iniStatsOkBtn = document.getElementById("ceIniStatsOkBtn");
    dom.iniStatsCancelX = document.getElementById("ceIniStatsCancelX");
    dom.iniStatsLoadMoreBtn = document.getElementById("ceIniStatsLoadMoreBtn");
    dom.iniStatsLoadMoreInput = document.getElementById("ceIniStatsLoadMoreInput");
    dom.batchStartNumInput = document.getElementById("ceBatchStartNum");
    dom.autoPairBtn = document.getElementById("ceAutoPairBtn");
    dom.unpairBtn = document.getElementById("ceUnpairBtn");
    dom.pairHeader = document.getElementById("cePairHeader");
    dom.iniStatsExportQueueBtn = document.getElementById("ceIniStatsExportQueueBtn");

    // Batch Export
    dom.batchExportBtn = document.getElementById("ceBatchExportBtn");
    dom.batchExportInput = document.getElementById("ceBatchExportInput");
    dom.batchProgressContainer = document.getElementById("ceBatchProgressContainer");
    dom.batchProgressBar = document.getElementById("ceBatchProgressBar");
    dom.batchProgressLabel = document.getElementById("ceBatchProgressLabel");
    dom.batchSummaryContainer = document.getElementById("ceBatchSummaryContainer");

    // Export Settings (inside Settings Modal)
    dom.exportFormatPng = document.getElementById("ceExportFormatPng");
    dom.exportFormatJpg = document.getElementById("ceExportFormatJpg");
    dom.exportQualityRow = document.getElementById("ceExportQualityRow");
    dom.exportQualitySlider = document.getElementById("ceExportQualitySlider");
    dom.exportQualityVal = document.getElementById("ceExportQualityVal");
    dom.exportOrientationSelect = document.getElementById("ceExportOrientationSelect");
    dom.batchZipSizeInput = document.getElementById("ceBatchZipSizeInput");
    dom.includeIniCheckbox = document.getElementById("ceIncludeIniCheckbox");
    dom.normalizeLightingCheckbox = document.getElementById("ceNormalizeLightingCheckbox");
    dom.autoWhiteBalanceCheckbox = document.getElementById("ceAutoWhiteBalanceCheckbox");

    // Settings Modal
    dom.settingsModal = document.getElementById("ceSettingsModal");
    dom.settingsCancelX = document.getElementById("ceSettingsCancelX");
    dom.settingsOkBtn = document.getElementById("ceSettingsOkBtn");
    dom.settingsSummaryRow = document.getElementById("ceSettingsSummaryRow");
    dom.settingsSummaryText = document.getElementById("ceSettingsSummaryText");
    dom.settingsBtn = document.getElementById("ceSettingsBtn");
    dom.shareDataCheckbox = document.getElementById("ceShareDataCheckbox");
    dom.detectionEngineSelect = document.getElementById("ceDetectionEngineSelect");
    dom.refineCornersCheckbox = document.getElementById("ceRefineCornersCheckbox");
    dom.settingsResetBtn = document.getElementById("ceSettingsResetBtn");

    // Padding inputs (not persisted)
    dom.paddingX = document.getElementById("cePaddingX");
    dom.paddingY = document.getElementById("cePaddingY");

    // Edge Enhance button & modal
    dom.edgeEnhanceBtn = document.getElementById("ceEdgeEnhanceBtn");
    dom.edgeEnhanceModal = document.getElementById("ceEdgeEnhanceModal");
    dom.eePrevCardBtn = document.getElementById("ceEePrevCardBtn");
    dom.eeNextCardBtn = document.getElementById("ceEeNextCardBtn");
    dom.eeCardCounter = document.getElementById("ceEeCardCounter");
    dom.eeCancelX = document.getElementById("ceEeCancelX");
    dom.eeFillEdges = document.getElementById("ceEeFillEdges");
    dom.eeEdgePx = document.getElementById("ceEeEdgePx");
    dom.eeFillCorners = document.getElementById("ceEeFillCorners");
    dom.eeCornerPx = document.getElementById("ceEeCornerPx");
    dom.eeFillMode = document.getElementById("ceEeFillMode");
    dom.eeColorSwatch = document.getElementById("ceEeColorSwatch");
    dom.eeEyedropperHint = document.getElementById("ceEeEyedropperHint");
    dom.eeViewOriginal = document.getElementById("ceEeViewOriginal");
    dom.eeViewResult = document.getElementById("ceEeViewResult");
    dom.eeZoomFit = document.getElementById("ceEeZoomFit");
    dom.eeZoom100 = document.getElementById("ceEeZoom100");
    dom.eeZoom200 = document.getElementById("ceEeZoom200");
    dom.eeZoomLabel = document.getElementById("ceEeZoomLabel");
    dom.eeViewport = document.getElementById("ceEeViewport");
    dom.eeCanvas = document.getElementById("ceEeCanvas");
    dom.eeLoading = document.getElementById("ceEeLoading");
    dom.eeResetBtn = document.getElementById("ceEeResetBtn");
    dom.eeCancelBtn = document.getElementById("ceEeCancelBtn");
    dom.eeApplyBtn = document.getElementById("ceEeApplyBtn");
}

export function getTargetSizes() {
    if (!dom.sizeListContainer) return [];
    const sizes = [];
    const rows = dom.sizeListContainer.querySelectorAll('.ce-size-row');
    rows.forEach(row => {
        const w = parseFloat(row.querySelector('.ceWidthInput').value) || 0;
        const h = parseFloat(row.querySelector('.ceHeightInput').value) || 0;
        if (w > 0 && h > 0) {
            sizes.push({ w, h });
        }
    });
    return sizes;
}
