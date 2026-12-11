export const dom = {};

export function initDom() {
    dom.fileInput = document.getElementById("fileInput");
    dom.prefixInput = document.getElementById("prefixInput");
    dom.canvas = document.getElementById("canvas");
    dom.ctx = dom.canvas.getContext("2d");
    dom.downloadButton = document.getElementById("downloadButton");
    dom.resetButton = document.getElementById("resetButton");
    dom.skipEdgesCheckbox = document.getElementById("skipEdgesCheckbox");
    dom.autoDetectButton = document.getElementById("autoDetectButton");
    dom.minSizeInput = document.getElementById("minSizeInput");
    dom.dpiInput = document.getElementById("dpiInput");

    dom.pdfControls = document.getElementById("pdfControls");
    dom.prevPageBtn = document.getElementById("prevPageBtn");
    dom.nextPageBtn = document.getElementById("nextPageBtn");
    dom.pageIndicator = document.getElementById("pageIndicator");
    dom.allPagesCheckbox = document.getElementById("allPagesCheckbox");
    dom.allPagesCheckContainer = document.getElementById("allPagesCheckContainer");
    dom.pairingModeSelect = document.getElementById("pairingModeSelect");
    dom.pairingModeContainer = document.getElementById("pairingModeContainer");
    dom.fileNameDisplay = document.getElementById("gridFileName");

    dom.sourceCanvas = document.createElement("canvas");
    dom.sourceCtx = dom.sourceCanvas.getContext("2d");

    // Grid mode toggle
    dom.gridFreeMode = document.getElementById("gridFreeMode");
    dom.gridGridMode = document.getElementById("gridGridMode");
    dom.gridFreeControls = document.getElementById("gridFreeControls");
    dom.gridGridControls = document.getElementById("gridGridControls");
    dom.gridGuideFree = document.getElementById("gridGuideFree");
    dom.gridGuideGrid = document.getElementById("gridGuideGrid");
    dom.gridInstrFree = document.getElementById("gridInstrFree");
    dom.gridInstrGrid = document.getElementById("gridInstrGrid");

    // Grid mode inputs
    dom.gridCardW = document.getElementById("gridCardW");
    dom.gridCardH = document.getElementById("gridCardH");
    dom.gridCardsX = document.getElementById("gridCardsX");
    dom.gridCardsY = document.getElementById("gridCardsY");
    dom.gridGapX = document.getElementById("gridGapX");
    dom.gridGapY = document.getElementById("gridGapY");
    dom.gridMarginL = document.getElementById("gridMarginL");
    dom.gridMarginT = document.getElementById("gridMarginT");
    dom.gridDpiInput = document.getElementById("gridDpiInput");

    dom.exportFormatPng = document.getElementById("ceExportFormatPng");
    dom.exportFormatJpg = document.getElementById("ceExportFormatJpg");
    dom.exportQualitySlider = document.getElementById("ceExportQualitySlider");
}
