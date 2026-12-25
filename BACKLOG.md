# Backlog

Items are sorted **from easiest to hardest to implement** (effort + risk). Reviewed and re-sorted on 2026-12-07.

| # | Item | Difficulty | Touches |
|---|---|---|---|
| 1 | ✅ Bicubic warp + one warper per image in batch export | XS | `warp.js`, `batch-export.js` |
| 2 | ✅ Redesign OG preview image (`og-preview.png`) | XS | `og-preview.png`, `index.html` |
| 3 | ✅ Toggle dimension labels with `D` | S | `keyboard-handlers.js`, `renderer.js`, `ui.js`, `index.html` |
| 4 | ✅ Normalize corner order (fix mirrored exports) | S | `utils.js`, `export-utils.js`, `mouse-handlers.js`, `keyboard-handlers.js`, exports |
| 5 | ✅ Crisp thin overlay lines in the zoom window | S | `renderer.js` |
| 6 | ✅ Add instructions below the canvas (Card Extractor & Grid Slicing) | S | `index.html`, `css/`, `js/cards/ui.js`, `js/grid/ui.js` |
| 7 | ✅ Auto-contrast overlay lines in the zoom window | S | `renderer.js`, `ui.js`, `state.js`, `dom.js`, `index.html` |
| 8 | ✅ Card right-click context menu (save / set target size / delete) | S–M | `mouse-handlers.js`, `export.js`, `ui.js`, `css/`, `index.html` |
| 9 | Faster manual quad drawing + snap to edges | S–M | `mouse-handlers.js`, `keyboard-handlers.js`, `renderer.js` |
| 10 | ✅ Edge Enhance modal (fill edges & rounded corners: Content-Aware / color / eyedropper) | M–L | new `inpaint/`, `edge-enhance.js`, `edge-enhance-modal.js`, exports, settings, `index.html`, `css/` |
| 11 | Optional fixed physical output size (mm @ DPI) | M | `export-utils.js`, exports, settings, `renderer.js` |
| 12 | ✅ Optional lighting normalization & white balance for photos | M | new `lighting.js`, exports, settings |
| 13 | ✅ Multi-image queue (load multiple images & step Prev/Next) | M | `file-loader.js`, `events.js`, `state.js`, `index.html` |
| 14 | ✅ Use target card sizes in AI detection | M–L | `ml-detector.js`, `edge-refine.js`, `hough-detector.js` |
| 15 | ✅ Undo / Redo for user edits | L | `history.js`, state, all edit handlers, toolbar |
| 16 | ✅ Clean up inline styles in HTML & JS | L (big but simple) | `index.html`, `css/`, most of `js/` |
| 17 | UI localization (EN default, UK, RU) | L (big but simple) | new `js/i18n.js`, `index.html`, most of `js/` |
| 18 | Better edge detection on varied backgrounds | XL (research) | `edge-refine.js`, `cv-detector.js` |

### Shared notes for items that touch export or settings
- **Export size and warp preparation** is shared via `prepareCardExport(pts, opts) → { pts, outW, outH }` in `js/cards/export-utils.js`, used by both `js/cards/export.js` and `js/cards/batch-export.js` (extracted in item 4). Items 10, 11 and 12 should extend export preparation/post-processing in one place.
- **New persisted settings** must be added to `DEFAULT_SETTINGS`, `saveSettingsToStorage` (including the `isDefault` comparison, `js/cards/ui.js`), `resetSettingsToDefault`, and the settings summary row (`updateSettingsSummary`).
- **New shortcuts or behaviour** must be added to the instructions text in `index.html` (`#ceInstrFreeform` / `#ceInstrRect`, and the below-canvas instructions once item 6 is implemented).

---

## 1. Bicubic interpolation for perspective warp + one warper per image in batch export

**Difficulty:** XS (two small, local changes)
**Status:** implemented 2026-12-07 (`cv.INTER_CUBIC` in `warp.js`, single warper per source image in `batch-export.js`; syntax-checked, browser check pending).
**Reference code:** `C:\Projects\CardCrop\card_crop_layout_py\card_crop.py` (L1233: `cv2.warpPerspective(..., flags=cv2.INTER_CUBIC)`)

### Context
- `js/cards/warp.js` previously called `cv.warpPerspective` with `cv.INTER_LINEAR`. When cards are rotated or straightened for PnP printing, bicubic (`cv.INTER_CUBIC`) keeps small text and thin lines sharper.
- `batch-export.js` previously called `createWarper(srcCanvas)` for every card, running `cv.imread` on the whole scan each time (an A4 @ 600 DPI is ≈ 140 MB RGBA per copy).

### Tasks
1. Switch `cv.INTER_LINEAR` → `cv.INTER_CUBIC` in `createWarper` (`warp.js`). Keep the pure-JS fallback `warpCanvasJS` bilinear and update comments to match.
2. In `batch-export.js`, create one warper per source image, pass it to `cutCardToBlob`, and `dispose()` it once that image's cards are done.

### UX
- No new setting: sharper output by default. Batch export of multi-card scans gets faster and uses less memory.

### Verification
- Export the same card before and after and compare small text at 200–400 % zoom.
- Time a batch export of ~10 scans × 9 cards before and after.

---

## 2. Redesign OG preview image (`og-preview.png`)

**Difficulty:** XS (asset replacement + optional meta tag dimension update)
**Status:** implemented 2026-12-07 (1200×630 PNG depicting scanned tabletop card sheet with precision crop frames and extracted cards; updated `og:image` dimensions in `index.html`).

### Context
- The current `og-preview.png` (referenced by `og:image` and `twitter:image` in `index.html` L16–26) depicts a nature photo being cut by scissors, which gives the wrong association for a board-game / PnP card scan cutter and PDF sheet slicer.
- Link previews in Telegram, Discord, Facebook, LinkedIn, and X should immediately convey cutting a **scanned sheet of tabletop/board-game cards** (not a nature photograph).

### Tasks
1. Design/generate a new `og-preview.png` showing a **scanned card sheet** (e.g. a grid of illustrated board-game/playing cards on a scan sheet) with clean crop frames / cut guide lines and extracted straightened cards — matching the app's clean teal accent palette (`#0D9488`).
2. Consider using the standard `1200×630` Open Graph aspect ratio (since `twitter:card` is `summary_large_image`), and update `og:image:width` / `og:image:height` in `index.html` (L17–18) to match the new image's actual dimensions.

### Verification
- Inspect `og-preview.png` at thumbnail size (e.g. Telegram/Discord card width) to confirm the scan-sheet + card-cutting concept reads clearly at a glance.
- Verify `og:image:width` and `og:image:height` in `index.html` match the actual pixel dimensions of `og-preview.png`.

---

## 3. Toggle dimension labels (sizes + angles) with the `D` key

**Difficulty:** S
**Status:** implemented 2026-12-05 (`D` / `В` key, "Show dimensions" checkbox, persisted setting, toast, instructions; syntax-checked, browser check pending).

### Context
- In Freeform mode `js/cards/renderer.js` draws side lengths (`px` + `mm`) and corner angles (`°`) for the selected / hovered / dragged card. In Rect mode it draws `W × H px (mm)` and the card angle.
- These labels help when aligning precisely, but they can cover the edges and corners you're trying to see.

### Tasks
1. Add `showDimensions` (default `true`) to persisted settings, mirrored in `state.showDimensions`.
2. In `handleGlobalKeyDown` (`js/cards/keyboard-handlers.js`), toggle on `D` / `В` / `KeyD` (no Ctrl/Meta/Alt, ignored while typing in inputs), then `saveSettingsToStorage()` and `redraw()`.
3. In `renderer.js`, skip dimension/angle labels when `showDimensions` is `false`.

### UX
- Short toast "Dimensions: on" / "Dimensions: off".
- **"Show dimensions"** checkbox in Settings next to *Zoom Window* / *Minimap*, kept in sync with the key.
- Document `D` in the instructions text.

---

## 4. Normalize corner order of manually drawn / edited quads (fix mirrored exports)

**Difficulty:** S (likely a real bug)
**Status:** implemented 2026-12-07 (robust centroid-angle `orderPoints` + `orderPointsInPlace` in `utils.js`, shared `prepareCardExport` in `export-utils.js`, normalized on manual draw close, corner drag mouse-up, and arrow-key moves; syntax-checked and Node unit-tested, browser check pending).
**Reference code:** `C:\Projects\CardCrop\card_crop_layout_py\card_crop.py` (L72–81 `order_points`; re-applied after 4th click L1168 and after corner drag release L1065)

### Context
- Freeform export previously passed `state.detectedCards[i]` to `warper.warp` as-is, assuming TL, TR, BR, BL order.
- Manually drawn quads or corners dragged past a neighbour could export mirrored or rotated.
- `utils.js` `orderPoints` had dead code and sorted by Y then X (ambiguous near 45°).

### Tasks
1. Make `orderPoints` robust: sort clockwise around centroid, rotate so index 0 has smallest `x + y` (TL). Only apply to 4-point cards; N-gons keep their order.
2. Re-order **in place** (`orderPointsInPlace`) on polygon close (4 points), `handleGlobalMouseUp` after `isDraggingPoint`, and arrow-key moves.
3. Safety net: order 4-point Freeform quads right before warping in shared `export-utils.js`.

---

## 5. Crisp thin overlay lines in the zoom window

**Difficulty:** S (localized to `js/cards/renderer.js`)
**Status:** done (plus crisp HUD dimension/angle badges restored in zoom window 2026-12-07; default zoom set to `2x`).

### Context
- `updateZoomWindowFreeform` and `updateZoomWindowRect` previously copied pixels from `dom.canvas`, blowing up main-canvas overlays at `2x`–`4x` zoom.

### Tasks
1. Draw cropped pixels from clean `dom.sourceCanvas` instead of `dom.canvas`.
2. Render crisp `1px` vector edges and corner crosshairs directly on `dom.zoomCtx`.
3. Clip each Rect-mode quadrant before drawing card edges.
4. Show compact, fixed-size dimension & angle HUD badges (away from corners, toggled with `D`).

---

## 6. Add instructions below the canvas (Card Extractor & Grid Slicing)

**Difficulty:** S
**Status:** implemented 2026-12-07 (below-canvas guide panels added for Card Extractor `#ceGuidePanel`, Grid Slicing `#gridGuidePanel`, and Descreen `#dsGuidePanel` with active-mode highlighting and zero inline styles; syntax-checked, browser check pending).

### Context
- Currently instructions for **Card Extraction** (`#tab-cards`) and **Grid Slicing** (`#tab-grid`) are hidden inside the small hover `i` tooltip (`.info-tooltip`).
- Before a user uploads a file (when `#ceCanvasContainer` / `#gridCanvasContainer` is hidden), the workspace below the toolbar is completely empty, and while working users have to hover the `i` icon to check shortcuts.

### Tasks
1. Add a clean, styled instructions / quick-reference section below `#ceCanvasContainer` in `#tab-cards` and below `#gridCanvasContainer` in `#tab-grid`, using CSS classes (no inline styles) matching the existing surface/border/typography design tokens.
2. In Card Extraction, sync the mode-specific guide (Freeform vs Rectangular) in `applyModeUI()` (`js/cards/ui.js`) so the user sees the relevant controls and shortcuts for the active mode.
3. Keep the content concise and well-structured (quick start steps + key shortcuts), and avoid duplicating stale prose between the `i` tooltip and the below-canvas panel (either make the `i` tooltip compact/summary or keep one clear structure ready for item 17 localization).

### UX
- Visible immediately on landing (helpful empty-state onboarding) and remains reachable right below the canvas once an image is loaded.
- Clean responsive layout that doesn't crowd the canvas or interfere with scrolling/zoom windows.

### Verification
- Open both Card Extractor (Freeform and Rect modes) and Grid Slicing before and after loading an image ⇒ instructions render cleanly below the canvas with no layout overflow.

---

## 7. Auto-contrast overlay lines in the zoom window

**Difficulty:** S (builds on item 5; localized to zoom rendering + one persisted setting)
**Status:** implemented 2026-12-24 (`zoomAutoContrastLines` persisted setting & `#ceZoomAutoContrastCheckbox` in Settings; pure helpers in `js/cards/contrast-utils.js` using WCAG 2.x relative luminance to return the inverted color when ≥ 4.5:1 else black/white; Liang–Barsky clipping + 3×3 neighborhood sampling in `renderer.js` across Freeform, Rect, and Measure zoom windows; keeps user card fill and state-colored corner markers with a contrast halo; respects `lineOpacity`, with measure/reference frame fixed at 0.95; unit tests in `tests/contrast-utils.test.mjs` via `npm test`; browser check pending).

### Context
- In the zoom window (`updateZoomWindowFreeform`, `updateZoomWindowRect`, and `updateZoomWindowMeasure` in `js/cards/renderer.js`), card edge lines are drawn using a single fixed `lineColor` (and fixed colors for crosshairs / Rect reference frame).
- Because a single card edge often runs over varying scan backgrounds (white paper, black card borders, colored artwork, mid-gray areas), any fixed line color can blend into parts of the scan right where precise corner alignment matters most.
- No fixed preset color should be forced: when enabled, the line color should be calculated dynamically so it contrasts with the actual scan pixels underneath the line.

### Tasks
1. Add a persisted setting **`zoomAutoContrastLines`** (default `false` or opt-in checkbox in Settings next to *Line Color* / *Zoom Window*), wired into `DEFAULT_SETTINGS`, `saveSettingsToStorage`, `resetSettingsToDefault`, `updateSettingsSummary`, and `state`.
2. In `js/cards/renderer.js`, after `drawSourceCrop(...)` renders the scan pixels onto `dom.zoomCanvas`, read the small zoom canvas `ImageData` once (`zCtx.getImageData(0, 0, ZW, ZH)`) and draw overlay lines using a contrast-calculating helper:
   - Compute a high-contrast color from the local background pixel/neighborhood directly underneath each segment (or per pixel along the line) — e.g. complementary/inverted RGB with a mid-gray safeguard (when local luminance/channels are near mid-gray where plain inversion yields low contrast, push to a high-contrast extreme like pure white/black or high-contrast accent so contrast stays high everywhere).
   - Compare/evaluate per-pixel/short-segment sampling vs. Canvas `globalCompositeOperation = 'difference'` (note: plain `difference` fades on mid-gray `#808080`, so pixel/segment sampling with luminance contrast handling is preferred).
3. Apply the auto-contrast option consistently across Freeform zoom (`updateZoomWindowFreeform`), Rect zoom (`updateZoomWindowRect`, including the card edges and reference frame), and Rect Measure zoom (`updateZoomWindowMeasure`), respecting `lineOpacity` (measure overlay and reference frame keep fixed `0.95` alpha).

### UX
- Checkbox **"Auto-contrast zoom lines"** in Settings (kept in sync with `localStorage` and shown in the settings summary row when enabled).
- When off, zoom window lines keep using the user's chosen `lineColor` exactly as today.
- When on, every section of a line remains clearly legible whether it passes over white scanner bed, black borders, mid-gray shadows, or saturated card art.

### Verification
- Test on scans with white borders, black borders, mid-gray artwork, and vivid colored backgrounds in both Freeform and Rect zoom windows ⇒ lines stay clearly visible along their entire length.
- Verify zoom window stays responsive while dragging corners or panning/resizing the zoom window (no perceptible lag).

---

## 8. Card right-click context menu (save single card / set target size / delete)

**Difficulty:** S–M
**Status:** implemented 2026-12-05 (`js/cards/context-menu.js`; syntax-checked, browser check pending). Right-click while drawing a polygon is swallowed until item 9 adds undo-last-point.

### Context
- Exporting always packed every card into a `.zip`, grabbing target size required opening Settings, and deleting required selecting first.

### Tasks
1. Hit-test & select card on canvas `contextmenu`; ignore while drawing a polygon (deferred to item 9).
2. Lightweight floating menu styled with CSS classes, clamped to viewport, dismissed on outside click / `Esc` / resize / scroll.
3. Direct single-card download (`exportSingleCard`, no ZIP).
4. "Set as main target size" using shared `measureQuadMm` helper.
5. "Delete card" reusing `deleteSelectedCard()` / `deleteSelectedRectCard()`.

---

## 9. Faster manual quad drawing (4-click auto-close, undo last point, snap to edges)

**Difficulty:** S–M (depends on item 4, which is now done)
**Status:** planned (not started)
**Reference code:** `C:\Projects\CardCrop\card_crop_layout_py\card_crop.py` (L1164–1171 auto-complete on 4th click; L1106–1111 RMB undo last point; L953–957 rubber-band preview incl. closing edge to first point after 3 clicks)

### Context
- In "Draw shape" mode a polygon is finished only by clicking near the first point (<20 px) or pressing Enter. A misplaced point can be undone with `Ctrl+Z` (added in item 15), but not with right-click or `Backspace`.
- The preview (`renderer.js`) draws only the edge from the last point to the mouse, not the closing edge.
- For cards (the main use case) 4 points are always enough. CardCrop's flow: click 4 corners ⇒ card done, right-click ⇒ remove last point.

### Tasks
1. **Undo last point:** right-click (`contextmenu` + `preventDefault`) and `Backspace` (in addition to existing `Ctrl+Z`) remove the last draft point. With an empty draft they do nothing (they never delete cards).
2. **Auto-close on the 4th click (default).** Holding `Shift` while placing the 4th point continues drawing an N-gon (finish with Enter or by clicking the first point, as today). Order corners in place (item 4).
3. **Full preview:** after 3 points, also draw the edge from the mouse to the first point (dashed), so the whole quad is visible before the 4th click.
4. **Snap to edges (proposal):** after auto-close, if *Refine corners* is enabled, run `refineCardCorners(dom.sourceCanvas, quad, { band })` (`edge-refine.js`) on the drawn quad. The user clicks roughly near the corners and the card snaps to the real edges.

### UX
- Show a small "2/4" point counter next to the cursor while drawing.
- Update the *Draw Shape* instructions text (4 clicks, Shift for more points, right-click / Backspace / Ctrl+Z to undo a point).

### Verification
- 4 clicks ⇒ card is created, upright, and snapped to the edges when refinement is on.
- Right-click after the 2nd point ⇒ only that point disappears. Right-click with an empty draft ⇒ nothing happens.
- Shift + 4th click ⇒ can keep adding points.

---

## 10. Edge Enhance — fill edges & rounded corners (with interactive preview modal)

**Difficulty:** M–L (merges previous items 9, 10, and 11: Content-Aware Fill Web Worker port + color/accent fill + interactive preview modal + export pipeline integration)
**Status:** implemented 2026-12-09 (ported `morphology.js`, `poisson.js`, `contentAwareFill.js` + `inpaint-worker.js` into `js/cards/inpaint/`; `edge-enhance.js` + `edge-enhance-modal.js` with card switcher, `Fit | 100% | 200%` + wheel/pan zoom, Original/Result toggle, live boundary overlay, Eyedropper, per-card Accent color, debounced CAF preview, and single/ZIP/batch export integration; syntax-checked and Node unit-tested, browser check pending).
**Reference code:**
- Content-Aware Fill (upstream): `https://github.com/storytold/photocraft` (MIT / Apache-2.0)
- Sibling pure-JS ES module port: `C:\Projects\print-layout\js\localizer\algo\contentAwareFill.js`, `poisson.js`, `morphology.js`, and `C:\Projects\print-layout\js\localizer\inpaintWorker.js`
- Dominant / accent border color sampling & rounded-corner arc math: `C:\Projects\CardCrop\card_crop_layout_py\card_crop.py` (L510–580 `get_dominant_color` & `fill_rounded_corners`)

### Context
- Scanned or photographed cards often have two edge artefacts after perspective warp:
  1. **Outer edge slivers (1–10 px):** tiny corner misalignments or scanner/table background strips along the 4 edges.
  2. **Rounded corners:** physical cards have rounded corners, leaving small triangular slivers of background in the 4 sharp corners of the warped rectangle.
- Instead of scattering obscure numeric inputs in Settings, both capabilities are unified into a single **Edge Enhance** tool with a large interactive card preview modal.

### Agreed Requirements
1. **Entry point & toolbar state:** A new **"Set edge enhance"** button on the main Card Extractor toolbar (for both Freeform and Rectangular modes).
   - Visually indicates active state when at least one checkbox (`Fill edges` or `Fill corners`) is enabled, and reflects active status in the settings summary row.
   - Disabled when no card is currently selected.
2. **Interactive preview modal:**
   - Large popup displaying the currently selected card (warped) as a live preview.
   - **Card switcher arrows (`←` / `→`)** in the modal header/bar to inspect any card on the current scan (`Card i / N`).
3. **Top controls:**
   - Checkbox **"Fill edges"** (*Залити края*) + numeric input in `px` (default **`3 px`**).
   - Checkbox **"Fill corners"** (*Залити кути*) + numeric input in `px` for classic quarter-circle arc radius `r` (default **`25 px`**).
   - **One shared fill mode dropdown** applying to both edges and corners:
     - `Content-aware` *(default)* — when both edges and corners are enabled, combine into one unified mask pass so there is no seam at the junction.
     - `Black`
     - `White`
     - `Accent color` — sampled automatically **per card** from a narrow inner border/corner band of that card (dominant color).
     - `Eyedropper` (*Пипетка*) — stays active while selected; every click on the preview card samples the original card pixel color and immediately updates the fill (with a color swatch preview).
   - **Original / Result** toggle switch (*перемикач оригінал/результат*).
   - Modal footer actions: **Reset** (turn off), **Cancel** (discard changes), **Apply** (commit to session state).
   - Zoom & pan inside the preview viewport (`Fit | 100% | 200%`, mouse wheel zoom around cursor, left-drag pan).
4. **Live preview & boundary overlay:**
   - Draw the fill boundary (inner edge strip and/or quarter-circle corner arcs) on the preview card when adjusting pixel counts (visible in `Original` mode and while adjusting; hidden in clean `Result` view).
   - Instant recompute for solid/accent/eyedropper fills; **debounced auto-recompute (~350 ms)** with loading indicator and stale-result cancellation for `Content-aware` in the Web Worker.
5. **Session-only persistence:**
   - Settings live in memory for the current session only (not saved to `localStorage`; kept across scans until page reload, reset via Reset button or reload).
6. **Content-Aware Fill engine (Web Worker) & Export integration:**
   - Port `contentAwareFill.js`, `poisson.js`, `morphology.js`, and module `inpaint-worker.js` from `C:\Projects\print-layout` into `js/cards/inpaint/`.
   - Fill-only (1:1 artwork scale; old `scale-to-trim` approach dropped).
   - Apply post-warp (after lighting normalization, if enabled) for 4-corner cards in `export.js` (single & ZIP) and `batch-export.js` (N-gons skipped), reusing a single worker instance.

---

## 11. Optional fixed physical output size (`W × H mm @ DPI`) in Freeform export

**Difficulty:** M
**Status:** planned (not started)
**Reference code:** `C:\Projects\CardCrop\card_crop_layout_py\card_crop.py` (L54–56 `CARD_WIDTH_MM`/`CARD_HEIGHT_MM`; L775–785 `get_output_size_and_dst`; L424–476 inline editable W/H mm panel)

### Context
- In Freeform mode `export-utils.js` always computes `outW`/`outH` from the pixel edge lengths of the source quad (`max(widthA, widthB)` × `max(heightA, heightB)`), even when Target Sizes (mm) + DPI are set.
- For cards photographed at an angle this gives inconsistent or squashed sizes instead of uniform PnP-ready cards.

### Tasks
1. Add an export option **"Resize to target size"** (default off), available when Target Sizes are set.
2. In `export-utils.js`, for each card pick the target size that matches best: compare the measured long/short sides with each target (orientation-independent). Landscape cards get `W` and `H` swapped. Then `outW = round(wMm / 25.4 * dpi)`, `outH = round(hMm / 25.4 * dpi)`.
3. If no target is within ±10 %, export that card at its measured size (don't squash it to a wrong size).

### UX
- After export, a toast like "9 cards resized to 63×88 mm, 1 card kept at measured size (no matching target)".
- When the option is on and dimensions are shown (item 3), add the matched target to the selected card's label, e.g. "→ 63 × 88 mm", so the user knows before exporting.
- Show it in the settings summary row.

### Verification
- Photo with perspective ⇒ all cards exported at exactly the target pixel size.
- Card that matches no target ⇒ kept at measured size and reported in the toast.

---

## 12. Optional lighting normalization & white balance for photos (LAB + CLAHE + white-paper WB)

**Difficulty:** M (OpenCV.js port + memory handling + tuning)
**Status:** implemented 2026-12-08 (`js/cards/lighting.js` with pure-JS white-paper Von Kries WB + OpenCV.js LAB full-image flattening & per-card CLAHE, two off-by-default Settings checkboxes, persisted & shown in summary row, wired into single/ZIP/batch exports; syntax-checked and Node unit-tested, browser check on real photos pending; optional before/after preview & CV pre-processing still pending).
**Reference code:** `C:\Projects\CardCrop\card_crop_layout_py\card_crop.py` (L90–109 `flatten_full_image_lighting`, L84–88 `normalize_lighting`, used at L1229–1234)

### Context
- Cards photographed on a phone often have uneven lighting, shadows or vignetting, as well as warm/cool color casts from indoor bulbs.
- **Lighting normalization** (from CardCrop) works in **two stages**:
  1. `flatten_full_image_lighting(img)`: once per source image, **before** warping. LAB → take `L`, downscale it to 256 px wide, Gaussian blur (`sigma=55`) on the small copy (milliseconds instead of a huge blur on the full scan), upscale the light map back with `INTER_CUBIC`, then `L_corr = L / illum * percentile(illum_small, 85)`. The 85th percentile (instead of the mean) aims at the well-lit area, so shadows are brightened rather than highlights dimmed. `a/b` are untouched.
  2. `normalize_lighting(warped)`: per exported card, **after** warping. Gentle CLAHE on `L` only (`clipLimit=1.2, tileGridSize=(8, 8)`).
- Flattening the full image (not each card) gives a smoother, more consistent light estimate across all cards of one photo, and the background around the cards helps the estimate.
- **White balance (white paper background):**
  - Because all card polygons are already known, we can exclude all cards and sample background pixels in a ring around them (e.g. 10–40 px outside each card) so we measure the white paper right next to the cards rather than the table edges or card art.
  - Filter sampled pixels to the ~50–90th luminance percentile (dropping dark shadows/table and specular lamp glare) and take the median paper color `(Rw, Gw, Bw)`.
  - Apply physical Von Kries RGB gain scaling (`gainC = L_ref / Cw`, clamped to a safe range) instead of shifting `a/b` in LAB, so black card borders remain neutral black.
  - Include a saturation sanity check: if the sampled background is clearly colored (user forgot to uncheck on a colored mat), skip WB and warn with a toast rather than tinting the export.
- **Pipeline order** when both are enabled: **White Balance first → `flatten_full_image_lighting` → warp → `normalize_lighting` (CLAHE)**.

### Tasks
1. New module `js/cards/lighting.js` containing:
   - Pure-JS white-paper auto white balance on `ImageData` (works even without OpenCV).
   - OpenCV.js port of both lighting stages (RGBA ↔ RGB ↔ LAB, free every intermediate `cv.Mat`); if OpenCV isn't loaded, skip lighting normalization with a toast instead of failing the export.
2. Compute the color-balanced / flattened source **once per image** per export run (single and batch) and build the warper from it (builds on item 1's one-warper-per-image change).
3. Add two independent checkboxes in the photo-correction section of Settings (both **off by default** so flatbed scans are untouched; see shared notes for persistence and summary row `Lighting`, `WB`):
   - **"Normalize lighting (for photos)"**
   - **"Auto white balance (white paper background)"**
4. Later, separately: test the flattening step as pre-processing before Canny in `cv-detector.js` on shadowed photos.

### UX
- Apply only to exported cards. The canvas, detection and telemetry keep using the original image.
- Proposal: a small before/after preview of the selected card next to the two checkboxes, so users can judge whether lighting normalization / white balance helps their photo before exporting.

### Verification
- Photo with a strong shadow ⇒ evenly lit cards, colors unchanged. Flatbed scan with both options off ⇒ byte-identical output to before.
- Photo taken under warm/cool lighting on white paper with WB on ⇒ paper & card whites turn neutral while black borders stay black (no color cast).
- Photo on a colored mat with WB accidentally enabled ⇒ detected as non-white background, skipped safely with a toast.
- Batch of 10 photos ⇒ no growth in memory between images (all Mats freed).

---

## 13. Multi-image queue (load multiple images & step Prev/Next)

**Difficulty:** M
**Status:** implemented 2026-12-11 (`multiple` file input, natural sorting, `← Prev` / `Next →` / `Export Queue` nav bar `#ceQueueControls`, `PageUp`/`PageDown` & `[`/`]` shortcuts, auto-save/restore per filename via `coordsDatabase`, Undo history reset on switch, plus 2-column Front (`a`) / Back (`b`) pairing in `#ceIniStatsModal` with drag-and-drop handles, `Auto-pair`/`Unpair`, `Start` card number, adaptive zero-padding, `Prefix` suffix, left-to-right Back ordering, count-mismatch red highlight, confirmation-first `Export Queue` flow, and updated instructions; syntax-checked and Node unit-tested, browser check pending).
**Reference code:** `C:\Projects\CardCrop\card_crop_layout_py\card_crop.py` (L662–762 folder image queue, L1220 `Enter`/`N` next image)

### Context
- Currently `#ceFileInput` only loads a single file at a time. When scanning or photographing a deck across 10–30 images, the user has to click Upload and pick each file manually one by one.
- Because layouts are already auto-saved per filename in `state.coordsDatabase` (`ini-handler.js`), adding a multi-file queue lets users load all scans at once, auto-detect / tweak each image, and step through them seamlessly — then use *Batch Export* (or download per image) at the end.

### Tasks
1. Add `multiple` attribute to `#ceFileInput` (and support multi-file drop if drag-and-drop is used).
2. Store `state.imageQueue = []` and `state.currentQueueIndex = -1`. When 2+ non-PDF images are selected, sort them naturally by filename and load index `0`.
3. Add a compact navigation bar (reusing the `#cePdfControls` layout/style): `← Prev`, `Image 2 / 12 (scan_02.jpg)`, `Next →`, hidden when only 1 file is loaded.
4. Before switching to the prev/next image, call `saveCurrentToDatabase(false)` (if modified) and clear per-image Undo history (item 15), then load the next file and restore any existing `coordsDatabase` entry automatically.
5. Optional shortcut: `PageUp` / `PageDown` (or `[` / `]`) to step between queued images.

### UX
- Single-file upload behaves identically to today (no extra UI shown).
- Multi-file upload shows the `Prev / Next` bar and lets the user quickly review/fix auto-detected layouts across an entire deck of scans before batch exporting.

### Verification
- Select 5 scans ⇒ navigation bar shows `1 / 5`, edits on scan 1 are preserved when stepping to scan 2 and back to scan 1, and Undo history resets cleanly on each image switch.

---

## 14. Use target card sizes in AI (YOLOv8) detection

**Difficulty:** M–L (filter is easy; refinement fallback needs geometry work and tests)
**Status:** implemented 2026-12-05 (tasks 1–5 + toasts; synthetic Node test passes). Browser check on real scans still pending. Optional "faint dashed ignored detections" not done.

### Context
- Target sizes (mm, "Target Sizes for Auto-Detect" + DPI) are read with `getTargetSizes()` in `js/cards/dom.js`.
- Previously used only by `cv-detector.js` and manual click creation, not by `ml-detector.js` or `edge-refine.js`.

### Tasks
1. Hough: remove unused `getTargetSizes` import or use it for filtering.
2. Filter AI false positives by target size (±15 % sides, ±10 % aspect; never drop everything).
3. Fallback for a single failed side in `refineQuadOnGray` using `expectedSize`.
4. Sanity-check refined quad against `expectedSize` (~2 % tolerance).
5. Pass closest target as `expectedSize` from `ml-detector.js`.

---

## 15. Undo / Redo for user edits

**Difficulty:** L (touches every edit path; the "merge moves" rule needs care)
**Status:** implemented 2026-12-07 (`js/cards/history.js`, toolbar Undo/Redo buttons, `Ctrl+Z` / `Ctrl+Y` / `Ctrl+Shift+Z`, polygon draft undo, per-mode stacks, move merging, telemetry flag restore; syntax-checked and Node unit-tested, browser check pending). Requirements agreed on 2026-12-04.

### Agreed requirements
1. **Lifetime:** in-memory only while the current image/page stays open.
2. **Scope:** card geometry edits only (settings excluded).
3. **Mode switch:** not a history step, does not clear history; separate stacks per mode.
4. **Batch processing:** out of scope.
5. **Corner / card move merging:** consecutive drags & arrow nudges on the same corner/card (and Rect rotation) merge into one undo step until another target is selected or another edit happens.

---

## 16. Clean up inline styles in HTML & JS

**Difficulty:** L by volume (≈215 places), low complexity, no user-visible change
**Status:** implemented 2026-12-10 (removed all inline `style="..."` attributes in `index.html`, replaced static inline styles & `.style.display` toggles across `js/` with `.is-hidden` and CSS classes in `css/utilities.css`, `css/controls.css`, and `css/modals.css`; syntax-checked and audited, browser check pending).

### Context
- 76 inline `style="..."` attributes in `index.html` and 139 `.style.` / `style=` uses in `js/` (counted 2026-12-04).
- The project intentionally has **zero build step** (static HTML + ~33 KB modular CSS in `css/` + native ES modules, deployed directly on Netlify).
- **Why not Tailwind now:** Tailwind CLI/PostCSS adds a build pipeline; the Play CDN isn't meant for production (heavy runtime JS + flash of unstyled content). Reconsider only if the project moves to a bundler (e.g. Vite).

### Tasks
1. Expand `css/utilities.css` (currently 199 B) and the component stylesheets (`modals.css`, `controls.css`) with reusable classes (`.flex-row`, `.gap-sm`, `.checkbox-row`, `.label-inline`, `.is-hidden`, etc.) using the existing CSS variables.
2. Replace the inline `style="..."` attributes in `index.html` with these classes.
3. In `js/`, toggle classes (`classList.toggle('is-hidden', …)`) instead of setting `.style.display`. Keep `.style` only for truly dynamic values (progress bar width, zoom/minimap positions, dynamic colors).

### Approach
- Do it **gradually, one area per PR** (settings modal, toolbar, PDF extract, descreen, grid), and visually check each area, instead of one big change. New items should use classes from the start so the count doesn't grow.

---

## 17. UI localization (EN default, UK, RU)

**Difficulty:** L by volume (many strings across HTML and JS), low complexity
**Status:** planned (not started)

### Context
- All UI labels, tooltips, instructions, modals, alerts/confirmations, toasts, and context-menu items across the 4 tabs (Grid, Card Extraction, Descreen, PDF Extract) are currently hardcoded in English in `index.html` and `js/`.
- The project has **zero build step**, so localization should be a lightweight native ES module with no external library required.

### Tasks
1. Create `js/i18n.js` with `en` (default), `uk` (Ukrainian), and `ru` (Russian) translation dictionaries, a `t(key, vars)` helper (with simple `{name}` interpolation and fallback to `en`), and `applyTranslations(root)` for static DOM elements (`data-i18n`, `data-i18n-title`, `data-i18n-placeholder`, `data-i18n-html` for formatted instructions).
2. Add a compact language selector (`EN` / `UK` / `RU`) in the top bar or header, persisted in `localStorage` (default `'en'`, updating `<html lang="...">`).
3. Annotate static text, button tooltips, modal labels, and instructions in `index.html` with `data-i18n*` attributes.
4. Replace hardcoded user-facing strings in JS (toasts, `showAlert` / `showConfirm`, dynamic button labels like `Download N cards`, context menu items, Undo/Redo labels, settings summary) with `t(...)`.

### Approach
- Roll out **one tab at a time** (header/shared dialogs → Card Extraction → Grid → Descreen → PDF Extract) so each PR is easy to review and verify visually.

### Verification
- Default load shows English (`en`).
- Switching `EN` ↔ `UK` ↔ `RU` immediately updates all visible labels, tooltips, instructions, modals, and subsequent toasts/dialogs without reload, and persists across page reloads.

---

## 18. Better edge detection across varied backgrounds (white, black, colored)

**Difficulty:** XL (research: needs real failure cases and step-by-step trials)
**Status:** planned (not started)
**Reference code:** `C:\Projects\CardCrop\card_crop_layout_py\card_crop.py` (L219–282 `split_box_by_gaps`, L285–421 `auto_detect_cards`: multi-channel RGB+LAB Canny, border flood-fill foreground mask, 2-pass faint-card detection)

### Context
- The app is used by different people on varied scan backgrounds: white scanner bed (most common), black, red and other colored sheets.
- `edge-refine.js` and `cv-detector.js` work on grayscale luminance only.
- Before adding background estimation or UI controls, test the current refinement on real scans and apply simple, no-UI wins first.

### Prioritized steps
1. **Collect real-scan failure cases.** Test `edge-refine.js` on real scans (white, black, colored backgrounds; cards with and without borders) and note where corners still miss. **Proposal:** use telemetry — also sending the original AI/refined corners alongside user-corrected corners would let us sort uploads by how far the user moved them and find the worst failures automatically.
2. **Color gradient instead of grayscale (cheap win).** In `edge-refine.js`, compute the edge gradient across RGB channels (e.g. max of ΔR, ΔG, ΔB) instead of grayscale. In `cv-detector.js`, combine Canny across RGB + normalized LAB `a`/`b` channels (as in CardCrop `auto_detect_cards` L293–309). Fixes colored backgrounds with the same brightness as the card edge, with no UI.
3. **Border flood-fill & 2-pass faint-card detection (for `cv-detector.js`).** CardCrop's `auto_detect_cards` (L311–421) closes edges with a small `5×5` kernel and flood-fills the exterior background from image borders (avoiding merging neighbouring cards), then runs a 2nd pass on remaining free space using connected-component-filtered edges + bright-over-median-background pixels to catch pale/white cards without triggering on table glare.
4. **Split merged adjacent cards (`split_box_by_gaps`).** When two close cards merge into one contour, warp the box's background-difference map and look for columns/rows that are >65 % background to split the merged box into individual cards (CardCrop L219–282).
5. **White-on-white shadow handling.** On a white scanner bed with white-bordered cards, only a thin shadow line along the edge separates card from background (two close, opposite gradients). Detect this narrow dark dip and take the correct side of the shadow as the card edge.
6. **Automatic background color estimation (if steps 2–5 aren't enough).** Estimate the local background color and spread from an outer ring around each AI quad (or a border strip of the whole image for the `cv-detector.js` foreground mask), with a fallback when the background is too uneven.
7. **Eyedropper tool (only if needed).** Manual background picker (e.g. 7×7 median patch + "Reset to Auto"), only if real scans show cases where the automatic handling fails.
