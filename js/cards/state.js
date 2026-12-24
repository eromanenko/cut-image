export const state = {
    isImageLoaded: false,
    originalFileName: "cards_archive",
    detectedCards: [],

    isPdf: false,
    pdfDoc: null,
    currentPreviewPage: 1,
    PDF_SCALE: 4.166666666666667, // 300 DPI (72 * 4.166... = 300)

    isDraggingPoint: false,
    draggedPoint: null,
    selectedPoint: null,
    hoveredPoint: null,
    hoveredCard: null,

    isDraggingCard: false,
    draggedCard: null,
    dragStartX: 0,
    dragStartY: 0,

    isCvReady: window.openCvReady === true,

    zoomLevel: 2,
    rectZoomLevel: 2,       // separate zoom for rect-mode 4-quadrant view
    showDimensions: true,   // side lengths / angles / size labels (toggle with D)
    zoomAutoContrastLines: false, // calculate zoom overlay line colors to contrast with scan pixels underneath

    // -----------------------------------------------------------------------
    // Polygon Drawing Mode (Freeform)
    // -----------------------------------------------------------------------
    isDrawingPolygon: false,
    draftPolygon: [],
    currentMousePos: { x: 0, y: 0 },

    // -----------------------------------------------------------------------
    // Rectangle Mode
    // -----------------------------------------------------------------------
    editMode: 'freeform',          // 'freeform' | 'rect'

    rectCards: [],                  // [{ x, y, angle }]
    selectedRectCardIndex: -1,
    isDraggingRectCard: false,
    draggedRectCardIndex: -1,
    dragRectStartX: 0,
    dragRectStartY: 0,
    hoveredRectCardIndex: -1,

    // Global dimensions for all rect-mode cards (canvas pixels)
    rectWidth: 0,
    rectHeight: 0,
    rectSkew: 0,

    // Ruler measurement tool (rect mode)
    rectMeasureAxis: null,          // null | 'w' | 'h'
    rectMeasureStart: null,         // { x, y } | null
    rectMeasureEnd: null,           // { x, y } | null

    // -----------------------------------------------------------------------
    // Persistent Coordinates
    // -----------------------------------------------------------------------
    coordsDatabase: {}, // { "filename.jpg": { editMode, dpi, freeformCards, rectCards, rectGlobal } }
    currentFileName: "",
    
    hasUnsavedChanges: false,
    userEditedCoords: false,
    
    detectionEngine: 'ai', // 'ai', 'cv', or 'hough'

    expectedCardCount: null, // null means "Auto", otherwise an integer

    // -----------------------------------------------------------------------
    // Undo / Redo History (in-memory only, per mode, cleared on image load)
    // -----------------------------------------------------------------------
    history: {
        freeform: { undo: [], redo: [] },
        rect: { undo: [], redo: [] },
        openStep: null,
    },

    // -----------------------------------------------------------------------
    // Edge Enhance (session-only, preserved across image loads)
    // -----------------------------------------------------------------------
    edgeEnhance: {
        fillEdges: false,
        edgePx: 3,
        fillCorners: false,
        cornerPx: 25,
        fillMode: 'content-aware',
        eyedropperColor: null,
    },

    // -----------------------------------------------------------------------
    // Multi-image queue (in-memory for current batch of selected images)
    // -----------------------------------------------------------------------
    imageQueue: [],
    currentQueueIndex: -1,

    // -----------------------------------------------------------------------
    // Front / Back layout pairing (persisted across image switches in session)
    // -----------------------------------------------------------------------
    layoutPairs: [],
    batchStartNumber: 1,
};

export function resetState() {
    state.detectedCards = [];
    state.isImageLoaded = false;
    state.userEditedCoords = false;
    state.pdfDoc = null;
    state.isPdf = false;

    state.isDraggingPoint = false;
    state.draggedPoint = null;
    state.selectedPoint = null;
    state.hoveredPoint = null;
    state.hoveredCard = null;

    state.isDraggingCard = false;
    state.draggedCard = null;
    state.dragStartX = 0;
    state.dragStartY = 0;

    state.isDrawingPolygon = false;
    state.draftPolygon = [];
    state.currentMousePos = { x: 0, y: 0 };

    // Rect mode — keep editMode & global dims, but clear cards
    state.rectCards = [];
    state.selectedRectCardIndex = -1;
    state.isDraggingRectCard = false;
    state.draggedRectCardIndex = -1;
    state.dragRectStartX = 0;
    state.dragRectStartY = 0;
    state.hoveredRectCardIndex = -1;
    state.rectMeasureAxis = null;
    state.rectMeasureStart = null;
    state.rectMeasureEnd = null;

    state.history = {
        freeform: { undo: [], redo: [] },
        rect: { undo: [], redo: [] },
        openStep: null,
    };
}
