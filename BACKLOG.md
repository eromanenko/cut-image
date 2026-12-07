# Backlog

Items are sorted **from easiest to hardest to implement** (effort + risk). Reviewed and re-sorted on 2026-12-04.

| # | Item | Difficulty | Touches |
|---|---|---|---|
| 1 | ✅ Bicubic warp + one warper per image in batch export | XS | `warp.js`, `batch-export.js` |
| 2 | ✅ Toggle dimension labels with `D` | S | `keyboard-handlers.js`, `renderer.js`, `ui.js`, `index.html` |
| 3 | ✅ Normalize corner order (fix mirrored exports) | S | `utils.js`, `export-utils.js`, `mouse-handlers.js`, `keyboard-handlers.js`, exports |
| 4 | Faster manual quad drawing + snap to edges | S–M | `mouse-handlers.js`, `keyboard-handlers.js`, `renderer.js` |
| 5 | ✅ Card right-click context menu (save / set target size / delete) | S–M | `mouse-handlers.js`, `export.js`, `ui.js`, `css/`, `index.html` |
| 6 | Optional inner edge trim (crop margin) | M | `warp.js`, exports, settings, `renderer.js` |
| 7 | Optional fixed physical output size (mm @ DPI) | M | exports, settings, `renderer.js` |
| 8 | Optional lighting normalization for photos | M | new `lighting.js`, exports, settings |
| 9 | ✅ Use target card sizes in AI detection | M–L | `ml-detector.js`, `edge-refine.js`, `hough-detector.js` |
| 10 | ✅ Undo / Redo for user edits | L | state, all edit handlers, toolbar |
| 11 | Clean up inline styles in HTML & JS | L (big but simple) | `index.html`, `css/`, most of `js/` |
| 12 | Better edge detection on varied backgrounds | XL (research) | `edge-refine.js`, `cv-detector.js` |
| 13 | ✅ Crisp thin overlay lines in the zoom window | S | `renderer.js` |

### Shared notes for items that touch export or settings
- **Export size and warp preparation** is shared via `prepareCardExport(pts, opts) → { pts, outW, outH }` in `js/cards/export-utils.js`, used by both `js/cards/export.js` and `js/cards/batch-export.js` (extracted in item 3). Items 6, 7 and 8 should extend it in one place.
- **New persisted settings** must be added to `DEFAULT_SETTINGS`, `saveSettingsToStorage` (including the `isDefault` comparison, `js/cards/ui.js` L123–161), `resetSettingsToDefault`, and the settings summary row (`updateSettingsSummary`).
- **New shortcuts or behaviour** must be added to the instructions text in `index.html` (`#ceInstrFreeform` / `#ceInstrRect`, ~L513–534).

---

## 1. Bicubic interpolation for perspective warp + one warper per image in batch export

**Difficulty:** XS (two small, local changes)
**Status:** implemented 2026-12-07 (`cv.INTER_CUBIC` in `warp.js`, single warper per source image in `batch-export.js`; syntax-checked, browser check pending).
**Reference code:** `C:\Projects\CardCrop\Card-crop\card_crop.py` (L579: `cv2.warpPerspective(..., flags=cv2.INTER_CUBIC)`)

### Context
- `js/cards/warp.js` (L187) calls `cv.warpPerspective` with `cv.INTER_LINEAR`. When cards are rotated or straightened for PnP printing, bicubic (`cv.INTER_CUBIC`) keeps small text and thin lines sharper.
- **Found in review:** `batch-export.js` `cutCardToBlob` (L75–84) calls `createWarper(srcCanvas)` **for every card**, and that runs `cv.imread` on the whole scan each time (an A4 @ 600 DPI is ≈ 140 MB RGBA per copy). Single export (`export.js` L38) already creates one warper per image.

### Tasks
1. Switch `cv.INTER_LINEAR` → `cv.INTER_CUBIC` in `createWarper` (`warp.js` L187). Keep the pure-JS fallback `warpCanvasJS` bilinear (it's only used when OpenCV fails to load), and fix the file header comment to match.
2. In `batch-export.js`, create one warper per source image, pass it to `cutCardToBlob`, and `dispose()` it once that image's cards are done.

### UX
- No new setting: sharper output by default. Batch export of multi-card scans gets faster and uses less memory (fewer tab crashes on big scans).

### Verification
- Export the same card before and after and compare small text at 200–400 % zoom.
- Time a batch export of ~10 scans × 9 cards before and after.

---

## 2. Toggle dimension labels (sizes + angles) with the `D` key

**Difficulty:** S
**Status:** implemented 2026-12-05 (`D` / `В` key, "Show dimensions" checkbox, persisted setting, toast, instructions; syntax-checked, browser check pending).

### Context
- In Freeform mode `js/cards/renderer.js` (L130–210) draws side lengths (`px` + `mm`) and corner angles (`°`) for the selected / hovered / dragged card. In Rect mode (L317–344) it draws `W × H px (mm)` and the card angle.
- These labels help when aligning precisely, but they cover the edges and corners you're trying to see.

### Tasks
1. Add `showDimensions` (default `true`, so nothing changes for current users) to the persisted settings (see shared notes), mirrored in `state.showDimensions`.
2. In `handleGlobalKeyDown` (`js/cards/keyboard-handlers.js`, "Global shortcuts" block ~L267), toggle it on `key === 'd' || key === 'в' || code === 'KeyD'` (no Ctrl/Meta/Alt, ignored while typing in inputs; `в` covers the Ukrainian/Russian layout), then `saveSettingsToStorage()` and `redraw()`.
3. In `renderer.js`, skip the side-length / angle labels (Freeform) and the size / angle info (Rect) when `showDimensions` is `false`. Card numbers and corner markers stay visible.

### UX
- Short toast "Dimensions: on" / "Dimensions: off", like the existing card-count toast.
- Also add a **"Show dimensions"** checkbox in Settings next to *Zoom Window* / *Minimap*, kept in sync with the key, so mouse users can find the option.
- Add `D` to the instructions text next to `Z` (zoom) and `M` (minimap).

### Verification
- `D` and `В` both toggle labels in Freeform and Rect modes, the checkbox follows, and the setting survives a reload. Typing "d" in a text input does not toggle it.

---

## 3. Normalize corner order of manually drawn / edited quads (fix mirrored exports)

**Difficulty:** S (likely a real bug)
**Status:** implemented 2026-12-07 (robust centroid-angle `orderPoints` + `orderPointsInPlace` in `utils.js`, shared `prepareCardExport` in `export-utils.js`, normalized on manual draw close, corner drag mouse-up, and arrow-key moves; syntax-checked and Node unit-tested, browser check pending).
**Reference code:** `C:\Projects\CardCrop\Card-crop\card_crop.py` (L42–51 `order_points`; re-applied after the 4th click L531 and after every corner drag on mouse-up L462–467)

### Context
- Freeform export (`export.js` L41–58, `batch-export.js` L319–337) passes `state.detectedCards[i]` to `warper.warp` **as-is**, assuming TL, TR, BR, BL order.
- Detectors already call `orderPoints` (`ml-detector.js`, `cv-detector.js`, `hough-detector.js`), but manual paths do not:
  - "Draw shape" polygon (`mouse-handlers.js` L59, `keyboard-handlers.js` L252) stores points in **click order** ⇒ a 4-point quad drawn counter-clockwise or starting from another corner exports **mirrored / rotated**.
  - Dragging a corner past its neighbour leaves the array in a now-wrong order ⇒ flipped output.
- `utils.js` `orderPoints` (L69–87) sorts by Y then X, which is ambiguous for cards rotated ≈45°. It also contains dead code (an angle sort around the centroid whose result is thrown away).

### Tasks
1. Make `orderPoints` robust: sort by angle around the centroid (clockwise in screen coordinates), then rotate the array so index 0 is the corner with the smallest `x + y` (TL). Remove the dead code. Only apply it to 4-point cards; N-gons keep their order.
2. Re-order **in place** (keep the same point objects so `state.selectedPoint` / `hoveredPoint` references stay valid): when a drawn polygon is closed with exactly 4 points, and in `handleGlobalMouseUp` after `isDraggingPoint`, and after arrow-key moves.
3. As a safety net, order 4-point quads right before warping (in the shared export helper, see shared notes).

### UX
- Users never get mirrored cards. The card number label (drawn at `card[0]`) always appears in the top-left corner of the card instead of wherever the first click was.

### Verification
- Draw a quad counter-clockwise starting at BR ⇒ export is upright and not mirrored.
- Drag TL corner to the right of TR ⇒ export still upright.
- ML-detected card rotated ~45° ⇒ export orientation is consistent.

---

## 4. Faster manual quad drawing (4-click auto-close, undo last point, snap to edges)

**Difficulty:** S–M (depends on item 3)
**Status:** planned (not started)
**Reference code:** `C:\Projects\CardCrop\Card-crop\card_crop.py` (L527–534 auto-complete on 4th click; L494–500 RMB undo last point; L385–389 rubber-band preview incl. closing edge to the first point after 3 clicks)

### Context
- In our "Draw shape" mode a polygon is finished only by clicking near the first point (<20 px) or pressing Enter. A misplaced point can only be fixed by cancelling the whole drawing (Esc).
- The preview (`renderer.js` L213–240) draws only the edge from the last point to the mouse, not the closing edge.
- For cards (the main use case) 4 points are always enough. CardCrop's flow: click 4 corners ⇒ card done, right-click ⇒ remove last point.

### Tasks
1. **Undo last point:** right-click (`contextmenu` + `preventDefault`), `Backspace` and `Ctrl+Z` remove the last draft point. With an empty draft they do nothing (they never delete cards).
2. **Auto-close on the 4th click (default).** Holding `Shift` while placing the 4th point continues drawing an N-gon (finish with Enter or by clicking the first point, as today). Then order the corners (item 3).
3. **Full preview:** after 3 points, also draw the edge from the mouse to the first point (dashed), so the whole quad is visible before the 4th click.
4. **Snap to edges (proposal):** after auto-close, if *Refine corners* is enabled, run `refineCardCorners(dom.sourceCanvas, quad, { band })` (`edge-refine.js` L356, same as `ml-detector.js` L164) on the drawn quad. The user clicks roughly near the corners and the card snaps to the real edges. If refinement fails, its sanity checks return the clicked corners unchanged.

### UX
- Show a small "2/4" point counter next to the cursor while drawing.
- Update the *Draw Shape* instructions text (4 clicks, Shift for more points, right-click / Backspace to undo a point).

### Verification
- 4 clicks ⇒ card is created, upright, and snapped to the edges when refinement is on.
- Right-click after the 2nd point ⇒ only that point disappears. Right-click with an empty draft ⇒ nothing happens.
- Shift + 4th click ⇒ can keep adding points.

---

## 5. Card right-click context menu (save single card / set target size / delete)

**Difficulty:** S–M
**Status:** implemented 2026-12-05 (`js/cards/context-menu.js`; syntax-checked, browser check pending). Right-click while drawing a polygon is swallowed and does nothing until item 4 adds undo-last-point.

### Context
- Exporting currently always packs every card on the scan into a `.zip` archive (`js/cards/export.js`), even when the user only wants to re-export or grab one card.
- Grabbing a card's dimensions as the target size for auto-detect currently requires opening the Settings modal and clicking the "Get from card" button (`js/cards/events.js` L226–246).
- Deleting a card requires selecting it first and pressing `Delete` / `Backspace` or clicking the toolbar button.
- There is currently no `contextmenu` handler on the canvas.

### Tasks
1. **Hit-test & selection on right-click.** Listen to `contextmenu` on `dom.canvas`.
   - If `state.isDrawingPolygon` is active, defer to item 4's undo-last-point behaviour instead of opening the menu.
   - Otherwise, check whether the cursor is over a card (`findCardContaining` in Freeform, `pointInRectCard` in Rect). If not on a card, close any open menu and do nothing.
   - If on a card, call `e.preventDefault()`, select that card (so the user sees which card is targeted), and open the custom menu at `(e.clientX, e.clientY)` clamped within the viewport.
2. **Custom menu UI.** Lightweight floating menu styled with CSS classes/variables (no inline styles except `left`/`top`). Dismiss on outside click, `Esc`, window resize/blur, or canvas scroll.
3. **Save single card (no ZIP).** Extract single-card warp + PNG/JPG encoding (with DPI injection, current format/quality, and filename `${prefix}${padIndex}.${ext}`) from `export.js` into a reusable `exportSingleCard(cardIndex)` helper, and trigger a direct file download.
4. **Use size as main target size.** Compute the card's `mmW × mmH` using the same logic as `events.js` L226–245 (average opposite sides → `min`/`max` → convert with current DPI to mm, or `state.rectWidth`/`state.rectHeight` in Rect mode; hide/disable for N-gons with ≠ 4 corners). Write the values into the **first** `.ce-size-row` (`.ceWidthInput` / `.ceHeightInput`) in `dom.sizeListContainer`, call `updateSettingsSummary()`, and show a confirmation toast (e.g. `Target size set: 63.0 × 88.0 mm`). Extract the shared measurement helper so `events.js` and the context menu don't duplicate it.
5. **Delete card.** Reuse `deleteSelectedCard()` / `deleteSelectedRectCard()` (since right-clicking already selects the card) so DB saving, UI updates, and future Undo (item 10) stay consistent.

### UX
- Show contextual details right in the menu items (e.g. **Save card #3 (PNG)**, **Set as main target size (63.0 × 88.0 mm)**, **Delete card #3**), with subtle danger styling on Delete.
- Works in both Freeform and Rect modes (N-gons omit or disable the target-size item).
- Mention right-click on a card in the instructions text (`index.html`).

### Verification
- Right-click on card #2 in Freeform or Rect mode ⇒ card #2 highlights, menu opens inside viewport bounds.
- Click "Save card #2" ⇒ downloads `${prefix}02.png` (or `.jpg`) directly without a `.zip`, respecting DPI and quality settings.
- Click "Set as main target size" ⇒ first target size row in Settings updates to the card's `mm` dimensions, settings summary updates, toast appears.
- Click "Delete card #2" ⇒ removes card #2, updates card count and saved DB.
- Right-click empty canvas or while drawing a polygon ⇒ context menu does not appear.
- Press `Esc` or click elsewhere ⇒ menu closes.

---

## 6. Optional inner edge trim (crop margin) during warp

**Difficulty:** M
**Status:** planned (not started)
**Reference code:** `C:\Projects\CardCrop\Card-crop\card_crop.py` (L29 `CROP_MARGIN = 3`; L232–241 `get_output_size_and_dst` expanding `target_dst` to `(-CROP_MARGIN, -CROP_MARGIN)` .. `(w_px - 1 + CROP_MARGIN, h_px - 1 + CROP_MARGIN)`)

### Context
- `warp.js` maps the 4 card corners exactly to `(0, 0)` .. `(outW - 1, outH - 1)` (L97–102 in `warpCanvasJS`, L177–182 in the OpenCV path).
- Moving the destination quad outward by a small margin trims 1–3 px on every side in the same warp pass (no second resampling). This removes leftover slivers of scanner background or small corner misalignment.

### Tasks
1. Add `opts.cropMargin` (px, default `0`) to `warper.warp(pts, outW, outH, opts)` in both the OpenCV and pure-JS paths.
2. Add a **"Trim edges (px)"** setting (number 0–10, default 0) to the Card Extraction settings (see shared notes) and pass it from the shared export helper. Applies to both Freeform and Rect mode.

### UX
- **Output size stays the same.** The card content is scaled up very slightly, so a 63 × 88 mm card is still 63 × 88 mm (matters for item 7).
- When the trim is > 0, draw a thin dashed inner outline on the selected card on canvas, so the user sees what will be cut off.
- Show it in the settings summary row (e.g. "trim 2px").

### Verification
- Trim 0 ⇒ output identical to before. Trim 3 ⇒ same output size, 3 px of border gone on each side.

---

## 7. Optional fixed physical output size (`W × H mm @ DPI`) in Freeform export

**Difficulty:** M
**Status:** planned (not started)
**Reference code:** `C:\Projects\CardCrop\Card-crop\card_crop.py` (L22–27 `CARD_WIDTH_MM`/`OUT_WIDTH`/`OUT_HEIGHT`; L232–241 `get_output_size_and_dst`; L189–217 inline editable W/H mm panel)

### Context
- In Freeform mode `export.js` (L49–56) and `batch-export.js` (L327–333) always compute `outW`/`outH` from the pixel edge lengths of the source quad (`max(widthA, widthB)` × `max(heightA, heightB)`), even when Target Sizes (mm) + DPI are set.
- For cards photographed at an angle this gives inconsistent or squashed sizes instead of uniform PnP-ready cards.

### Tasks
1. Add an export option **"Resize to target size"** (default off), available when Target Sizes are set.
2. For each card pick the target size that matches best: compare the measured long/short sides with each target (orientation-independent). Landscape cards get `W` and `H` swapped. Then `outW = round(wMm / 25.4 * dpi)`, `outH = round(hMm / 25.4 * dpi)`.
3. If no target is within ±10 %, export that card at its measured size (don't squash it to a wrong size).

### UX
- After export, a toast like "9 cards resized to 63×88 mm, 1 card kept at measured size (no matching target)".
- When the option is on and dimensions are shown (item 2), add the matched target to the selected card's label, e.g. "→ 63 × 88 mm", so the user knows before exporting.
- Show it in the settings summary row.

### Verification
- Photo with perspective ⇒ all cards exported at exactly the target pixel size.
- Card that matches no target ⇒ kept at measured size and reported in the toast.

---

## 8. Optional lighting normalization for photographed cards (LAB + CLAHE)

**Difficulty:** M (OpenCV.js port + memory handling + tuning)
**Status:** planned (not started)
**Reference code:** `C:\Projects\CardCrop\Card-crop\card_crop.py` (L60–79 `flatten_full_image_lighting`, L54–58 `normalize_lighting`, used at L574–581)

### Context
- Cards photographed on a phone often have uneven lighting, shadows or vignetting.
- The newer CardCrop version does it in **two stages**:
  1. `flatten_full_image_lighting(img)`: once per source image, **before** warping. LAB → take `L`, downscale it to 256 px wide, Gaussian blur (`sigma=55`) on the small copy (milliseconds instead of a huge blur on the full scan), upscale the light map back with `INTER_CUBIC`, then `L_corr = L / illum * percentile(illum_small, 85)`. The 85th percentile (instead of the mean) aims at the well-lit area, so shadows are brightened rather than highlights dimmed. `a/b` are untouched.
  2. `normalize_lighting(warped)`: per exported card, **after** warping. Gentle CLAHE on `L` only (`clipLimit=1.2, tileGridSize=(8, 8)`).
- Flattening the full image (not each card) gives a smoother, more consistent light estimate across all cards of one photo, and the background around the cards helps the estimate.

### Tasks
1. New module `js/cards/lighting.js` with an OpenCV.js port of both stages (RGBA ↔ RGB ↔ LAB, free every intermediate `cv.Mat`). If OpenCV isn't loaded, skip with a toast instead of failing the export.
2. Compute the flattened source **once per image** per export run (single and batch) and build the warper from it (depends on item 1's one-warper-per-image change).
3. Add a **"Normalize lighting (for photos)"** export setting, **off by default** so flatbed scans are untouched.
4. Later, separately: test the flattening step as pre-processing before Canny in `cv-detector.js` on shadowed photos.

### UX
- Apply only to exported cards. The canvas, detection and telemetry keep using the original image.
- Proposal: a small before/after preview of the selected card next to the setting, so users can judge whether it helps their photo before exporting.

### Verification
- Photo with a strong shadow ⇒ evenly lit cards, colors unchanged. Flatbed scan with the option off ⇒ byte-identical output to before.
- Batch of 10 photos ⇒ no growth in memory between images (all Mats freed).

---

## 9. Use target card sizes in AI (YOLOv8) detection

**Difficulty:** M–L (filter is easy; refinement fallback needs geometry work and tests)
**Status:** implemented 2026-12-05 (tasks 1–5 + toasts; synthetic Node test passes). Browser check on real scans still pending. Optional "faint dashed ignored detections" not done.

### Context
- Target sizes (mm, "Target Sizes for Auto-Detect" + DPI) are read with `getTargetSizes()` in `js/cards/dom.js`.
- Currently used only by:
  - Classic OpenCV detector `js/cards/cv-detector.js` (~L27–40): converts mm → px with DPI, filters contours by area, aspect ratio, min/max side.
  - Manual card creation by click: `mouse-handlers.js` `createFreeformCardAt` (~L30–34).
- **Not** used by:
  - AI detector `ml-detector.js`.
  - Corner refinement `edge-refine.js` (`refineQuadOnGray` / `refineCardCorners`).
  - Hough detector `hough-detector.js` (imports `getTargetSizes` on L1 but never calls it).
- Conversion: `px = mm * dpi / 25.4`. A wrong DPI gives wrong pixel sizes, so every size check must be tolerant and switch itself off when sizes aren't set.

### Tasks
1. **Quick win (do any time):** Hough: remove the unused `getTargetSizes` import, or use it for filtering like OpenCV.
2. **Filter AI false positives by size.** In `ml-detector.js`, after NMS and conversion to source coordinates, if target sizes are set: compute each detection's long/short side (OBB w/h ÷ scale) and drop detections whose sides or aspect ratio differ from every target by more than a tolerance (e.g. ±15 % sides, ±10 % aspect). Never drop everything: if all would be dropped, keep the original list (DPI is probably wrong).
3. **Fallback for failed sides in corner refinement.** In `refineQuadOnGray`, accept an optional `opts.expectedSize = { w, h }` (px). When exactly one side fails to fit but its opposite side succeeded, rebuild the failed side as a line parallel to the opposite one at the expected distance, instead of falling back to the raw AI side.
4. **Check the refined result against the expected size.** If the refined quad's average width/height (orientation-matched) differ from `expectedSize` by more than ~2 %, treat refinement as failed and use the raw AI corners (or the fallback from task 3).
5. Pass `expectedSize` from `ml-detector.js` (the target closest to the raw detection when several are set).

### UX
- Toast when detections are filtered: "Ignored 2 detections that don't match the target sizes".
- Toast when everything would be filtered: "No detection matches the target sizes. Check the DPI setting", and keep all detections.
- Optional later: draw the ignored detections as faint dashed outlines that the user can click to accept.

### Verification
- Extend the synthetic Node test (`edge-refine-test.mjs` in the conversation scratch dir; copy `edge-refine.js` to an `.mjs` file before importing because `package.json` is CommonJS): (a) one side with no contrast + `expectedSize` ⇒ corners still within 1 px; (b) wrong `expectedSize` ⇒ raw corners returned.
- Browser check on real scans: AI detect with sizes set vs not set, with refinement on and off.

### Related notes
- Corner refinement (done): profiles perpendicular to each AI side within ±band (≈ ±6 model px, `band = clamp(round(6/scale), 10, 60)`), outermost gradient peak with sub-pixel parabola, robust TLS line fit (inlier threshold capped at 3 px, final MAD ≤ 1 px), corners = intersections. Sanity checks: shift ≤ 1.5·band, angles 60–120°, convex. Setting `ceRefineCornersCheckbox` (default on).
- Why the model alone isn't pixel-accurate: input downscaled to 1024 px (≈3.4 source px per model px on A4 @ 300 DPI), OBB = rotated rectangle (can't express skew/perspective), smallest model (`yolov8n-obb`). More training scans give little gain on corner accuracy (v0.1 512 imgs vs v0.3 1216 imgs: mAP50-95 0.982 vs 0.981).

---

## 10. Undo / Redo for user edits

**Difficulty:** L (touches every edit path; the "merge moves" rule needs care)
**Status:** implemented 2026-12-07 (`js/cards/history.js`, toolbar Undo/Redo buttons, `Ctrl+Z` / `Ctrl+Y` / `Ctrl+Shift+Z`, polygon draft undo, per-mode stacks, move merging, telemetry flag restore; syntax-checked and Node unit-tested, browser check pending). Requirements agreed on 2026-12-04.

### Agreed requirements
1. **Lifetime:** history lives only while the current image stays open. Loading another image (or reloading the page) clears it. Not persisted.
2. **Scope:** only card geometry edits. **Settings are not in history** (DPI, target sizes, rect W/H/skew inputs, colors, export options, etc.).
3. **Mode switch** (Freeform ↔ Rect) is **not** a history step and does not clear history. Each mode keeps its own history (agreed).
4. **Batch processing** (multi-image auto-detect) is **out of scope**.
5. **Corner moving = one step until the user switches to another corner.** All moves of the same corner (any mix of mouse drags and arrow-key nudges) merge into one undo step. The step closes when the user selects another corner or card (click, Tab, Enter), or makes any other edit.
6. **Card moving = one step until the user switches to another card.** Same rule for moving a whole card (Freeform drag / Ctrl+arrows, Rect-mode move / rotate).

### Approach: snapshot history
- There's already a single choke point: `saveCurrentToDatabase()` (`js/cards/ini-handler.js` L15) deep-copies the current card geometry after each finished user edit. Every place that calls it (`mouse-handlers.js` on mouse-up, `keyboard-handlers.js`, `card-operations.js`) is a natural "commit" point.
- `state.history = { freeform: { undo: [], redo: [] }, rect: { undo: [], redo: [] }, openStep: null }`. Snapshot = `detectedCards` (Freeform) or `rectCards` (Rect). Cap at ~50 steps per mode. Reset in `resetState()` / on image load.
- Before a new step starts, push the current snapshot to `undo` and clear `redo`.
- Merging rule (requirements 5 and 6): `openStep = { kind: 'corner' | 'card', cardIdx, cornerIdx }`. On a move, if `openStep` matches the same corner / same card, don't push a new snapshot (the one saved before the first move is still the "before" state). Otherwise push and set a new `openStep`. Any other action (add, delete, auto-detect, selecting a different target, undo / redo) sets `openStep = null`.
- Snapshots instead of a command pattern: card data is tiny (a few dozen points), so cloning is cheap, and no inverse logic is needed for each operation.

### What counts as one undo step
| Action | Undo step |
|---|---|
| Auto-detect (ML / CV / Hough), replacing all cards | 1 step (very important: one key brings back manual work that auto-detect overwrote) |
| Add card (click / draw shape) | 1 |
| Delete card | 1 |
| Moving one corner (drags + arrow nudges) | 1 for the whole series, until another corner or card is selected |
| Moving one card (drags + arrow nudges; Rect move / rotate) | 1 for the whole series, until another card is selected |
| Clear all cards / load coordinates from INI | 1 |
| **Not** in history | zoom, pan, selection itself, minimap, all settings (incl. rect W/H/skew inputs), colors, mode switch |

### Keys and UI
- `Ctrl+Z` = undo, `Ctrl+Shift+Z` / `Ctrl+Y` = redo. Match on `e.code` (`KeyZ`, `KeyY`) so it works on Cyrillic layouts. Plain `Z` still toggles zoom (the global shortcuts block skips Ctrl).
- Undo / Redo toolbar buttons with tooltips naming the action ("Undo: move corner"), disabled when the stack is empty.
- Short toast after each undo / redo ("Undo: delete card").
- After undo, select the card that changed and scroll it into view if it's off-screen (the user sees what was undone).
- While drawing a polygon, `Ctrl+Z` removes the last draft point instead (item 4).
- Add the shortcuts to the instructions text.

### Implementation notes
- After restoring a snapshot, clear `hoveredPoint` / `draggedCard` and reselect by card index + corner index (they point at objects from the old arrays).
- Restoring must call `saveCurrentToDatabase(..., isUserAction)` without pushing to history (needs a flag), plus `updateButtonStates()` and `redraw()`.
- Telemetry: an undo that brings back the exact AI output should reset `userEditedCoords`, so unchanged AI results aren't uploaded as "corrections".

### Verification
- Drag the same corner 3 times and nudge it with arrows, then `Ctrl+Z` ⇒ the corner goes back to where it was before the first drag, in one step.
- Move corner A, then corner B, then `Ctrl+Z` twice ⇒ B is restored first, then A.
- Auto-detect over manual cards, then `Ctrl+Z` ⇒ manual cards come back. `Ctrl+Y` ⇒ detection result again.
- Change DPI / target sizes ⇒ nothing is added to history.
- Switch to Rect and back ⇒ Freeform history is still there.
- Load another image ⇒ Undo / Redo buttons are disabled.

---

## 11. Clean up inline styles in HTML & JS

**Difficulty:** L by volume (≈215 places), low complexity, no user-visible change
**Status:** planned (not started)

### Context
- 76 inline `style="..."` attributes in `index.html` and 139 `.style.` / `style=` uses in `js/` (counted 2026-12-04).
- The project intentionally has **zero build step** (static HTML + ~33 KB modular CSS in `css/` + native ES modules, deployed directly on Netlify).
- **Why not Tailwind now:** Tailwind CLI/PostCSS adds a build pipeline; the Play CDN isn't meant for production (heavy runtime JS + flash of unstyled content). Reconsider only if the project moves to a bundler (e.g. Vite).

### Tasks
1. Expand `css/utilities.css` (currently 199 B) and the component stylesheets (`modals.css`, `controls.css`) with reusable classes (`.flex-row`, `.gap-sm`, `.checkbox-row`, `.label-inline`, `.is-hidden`, etc.) using the existing CSS variables.
2. Replace the inline `style="..."` attributes in `index.html` with these classes.
3. In `js/`, toggle classes (`classList.toggle('is-hidden', …)`) instead of setting `.style.display`. Keep `.style` only for truly dynamic values (progress bar width, zoom/minimap positions, dynamic colors).

### Approach
- Do it **gradually, one area per PR** (settings modal, toolbar, PDF extract, descreen, grid), and visually check each area, instead of one big change. New items (2, 4, 5, 6, 7, 8, 10) should use classes from the start so the count doesn't grow.

---

## 12. Improve edge detection across varied backgrounds (white, black, colored)

**Difficulty:** XL (research: needs real failure cases and step-by-step trials)
**Status:** planned (not started)

### Context
- The app is used by different people on varied scan backgrounds: white scanner bed (most common), black, red and other colored sheets.
- `edge-refine.js` and `cv-detector.js` work on grayscale luminance only.
- Before adding background estimation or UI controls, test the current refinement on real scans and apply simple, no-UI wins first.

### Prioritized steps
1. **Collect real-scan failure cases.** Test `edge-refine.js` on real scans (white, black, colored backgrounds; cards with and without borders) and note where corners still miss. **Proposal:** use telemetry. Today `telemetry.js` uploads only the final (user-corrected) corners. Also sending the original AI/refined corners would let us sort uploads by how far the user moved them and find the worst failures automatically.
2. **Color gradient instead of grayscale (cheap win).** In `edge-refine.js`, compute the edge gradient across RGB channels (e.g. max of ΔR, ΔG, ΔB) instead of grayscale. Fixes colored backgrounds with the same brightness as the card edge, with no background estimation or UI.
3. **White-on-white shadow handling.** On a white scanner bed with white-bordered cards, only a thin shadow line along the edge separates card from background (two close, opposite gradients). Detect this narrow dark dip and take the correct side of the shadow as the card edge.
4. **Automatic background color estimation (if steps 2–3 aren't enough).** Estimate the local background color and spread from an outer ring around each AI quad (or a border strip of the whole image for the `cv-detector.js` foreground mask), with a fallback when the background is too uneven.
5. **Eyedropper tool (only if needed).** Manual background picker (e.g. 7×7 median patch + "Reset to Auto"), only if real scans show cases where the automatic handling fails.

---

## 13. Crisp thin overlay lines in the zoom window

**Difficulty:** S (localized to `js/cards/renderer.js`)
**Status:** done

### Context
- Both `updateZoomWindowFreeform` (`renderer.js` L434) and `updateZoomWindowRect` (`renderer.js` L516) copy pixels from `dom.canvas`, which already has the main-canvas overlays baked in.
- Main-canvas overlays are scaled by `getRenderScale()` (`canvas.width / canvas.clientWidth`, often 3–6× on high-DPI scans) so they stay readable when zoomed out. When `zoomCanvas` copies that region — even at `1x`, and worse at `2x`–`4x` — the card edge lines (`1.5 * scale`), corner rings (`3 * scale`), card numbers and angle badges (`90.16°`) appear huge and obscure the actual card corner.

### Tasks
1. **Draw the clean image in the zoom window.** In `updateZoomWindowFreeform` and `updateZoomWindowRect`, draw the cropped area from `dom.sourceCanvas` instead of `dom.canvas` (adjusting `sx`/`sy` for canvas padding `pad.x`/`pad.y` and handling crops that extend outside image bounds cleanly).
2. **Render crisp 1px vector overlays on `dom.zoomCtx`.** Transform the relevant card corners/edges into zoom-canvas coordinates (`(x - srcOriginX) * zoomFactor`, `(y - srcOriginY) * zoomFactor`) and draw:
   - Card edges with a thin fixed `lineWidth` (e.g. `1px`), using the user's selected line color and opacity (or rect-mode stroke color).
   - Corner marker as a thin `1px` crosshair (and optional thin/subtle ring) that leaves the exact corner pixel visible.
   - Omit oversized card numbers and dimension/angle labels from the zoom window so they don't cover the corner.
3. **Rect mode:** clip each quadrant before drawing its card edges so lines from one quadrant don't bleed into neighboring quadrants.

### UX
- No new setting needed: the zoom window always shows sharp 1px guide lines and an unobstructed view of the card edge at every zoom level (`1x`, `2x`, `4x`, etc.).

### Verification
- Open a high-DPI scan (e.g. 600 DPI) in both Freeform and Rect modes and inspect the zoom window at `1x`, `2x`, and `4x`.
- Confirm the card border and corner crosshair stay 1px thin, align exactly with the main canvas coordinates (including with non-zero canvas padding and near image edges), and no blown-up labels obscure the corner.
