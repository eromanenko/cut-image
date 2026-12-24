import { dom } from './dom.js';
import { state } from './state.js';
import { hexToRgb, sortDetectedCards, getRenderScale, orderPoints, getPadding } from './utils.js';
import { getRectCardCorners, getRectCardCenter, sortRectCards } from './rect-mode.js';

// ---------------------------------------------------------------------------
// Canvas font constants
// ---------------------------------------------------------------------------

// The fonts are generated dynamically now based on getRenderScale()
// ---------------------------------------------------------------------------

// ---------------------------------------------------------------------------
// Main redraw
// ---------------------------------------------------------------------------

export function redraw() {
    if (!state.isImageLoaded) return;

    const pad = getPadding();

    // Resize canvas to image + padding
    const newW = dom.sourceCanvas.width + pad.x * 2;
    const newH = dom.sourceCanvas.height + pad.y * 2;
    if (dom.canvas.width !== newW || dom.canvas.height !== newH) {
        dom.canvas.width = newW;
        dom.canvas.height = newH;
    }

    // Fill padding area with light checkerboard pattern
    if (pad.x > 0 || pad.y > 0) {
        const patC = document.createElement('canvas');
        patC.width = 20; patC.height = 20;
        const patCtx = patC.getContext('2d');
        patCtx.fillStyle = '#f0f0f0';
        patCtx.fillRect(0, 0, 20, 20);
        patCtx.fillStyle = '#e0e0e0';
        patCtx.fillRect(0, 0, 10, 10);
        patCtx.fillRect(10, 10, 10, 10);
        dom.ctx.fillStyle = dom.ctx.createPattern(patC, 'repeat');
        dom.ctx.fillRect(0, 0, dom.canvas.width, dom.canvas.height);
    }

    // Draw image at padding offset
    dom.ctx.drawImage(dom.sourceCanvas, pad.x, pad.y);

    // All subsequent drawing uses pad offset via ctx.translate
    dom.ctx.save();
    dom.ctx.translate(pad.x, pad.y);

    if (state.editMode === 'rect') {
        redrawRectMode();
    } else {
        redrawFreeformMode();
    }

    dom.ctx.restore();

    updateZoomWindow();
    updateMinimapWindow();
}

// ---------------------------------------------------------------------------
// Freeform mode rendering (unchanged logic)
// ---------------------------------------------------------------------------

function redrawFreeformMode() {
    sortDetectedCards();
    const scale = getRenderScale();

    for (let i = 0; i < state.detectedCards.length; i++) {
        const card = state.detectedCards[i];

        dom.ctx.beginPath();
        dom.ctx.moveTo(card[0].x, card[0].y);
        for (let j = 1; j < card.length; j++) {
            dom.ctx.lineTo(card[j].x, card[j].y);
        }
        dom.ctx.closePath();

        const colorRgb = hexToRgb(dom.lineColor.value);
        const opacity = dom.lineOpacity.value;

        dom.ctx.lineWidth = 1.5 * scale;
        dom.ctx.strokeStyle = `rgba(${colorRgb.r}, ${colorRgb.g}, ${colorRgb.b}, ${opacity})`;
        dom.ctx.stroke();

        dom.ctx.fillStyle = `rgba(${colorRgb.r}, ${colorRgb.g}, ${colorRgb.b}, ${opacity * 0.2})`;
        dom.ctx.fill();

        for (let j = 0; j < card.length; j++) {
            const pt = card[j];
            const radius = 10 * scale;
            const crossSize = 4 * scale;

            let color;
            let lineW;
            if (pt === state.selectedPoint) {
                color = "#007bff";
                lineW = 3 * scale;
            } else if (pt === state.hoveredPoint) {
                color = "orange";
                lineW = 2.5 * scale;
            } else {
                color = "red";
                lineW = 2 * scale;
            }

            dom.ctx.beginPath();
            dom.ctx.arc(pt.x, pt.y, radius, 0, 2 * Math.PI);
            dom.ctx.strokeStyle = color;
            dom.ctx.lineWidth = lineW;
            dom.ctx.stroke();

            dom.ctx.beginPath();
            dom.ctx.moveTo(pt.x - crossSize, pt.y);
            dom.ctx.lineTo(pt.x + crossSize, pt.y);
            dom.ctx.moveTo(pt.x, pt.y - crossSize);
            dom.ctx.lineTo(pt.x, pt.y + crossSize);
            dom.ctx.strokeStyle = color;
            dom.ctx.lineWidth = 1.5 * scale;
            dom.ctx.stroke();
        }

        const numFontSize = Math.max(16, Math.round(30 * scale));
        dom.ctx.font = `bold ${numFontSize}px Arial`;
        dom.ctx.fillStyle = "red";
        dom.ctx.fillText((i + 1).toString(), card[0].x + 20 * scale, card[0].y + 40 * scale);

        if (state.showDimensions && (card.includes(state.selectedPoint) || card.includes(state.hoveredPoint) || card === state.draggedCard || card === state.hoveredCard)) {
            const infoFontSize = Math.max(12, Math.round(14 * scale));
            dom.ctx.font = `bold ${infoFontSize}px Arial`;
            dom.ctx.textAlign = "center";
            dom.ctx.textBaseline = "middle";

            let cx = card.reduce((sum, p) => sum + p.x, 0) / card.length;
            let cy = card.reduce((sum, p) => sum + p.y, 0) / card.length;

            const drawLabel = (ctx, lines, x, y, color = "#007bff") => {
                if (!Array.isArray(lines)) lines = [lines];
                
                let maxWidth = 0;
                for (const line of lines) {
                    const metrics = ctx.measureText(line);
                    if (metrics.width > maxWidth) maxWidth = metrics.width;
                }

                const width = maxWidth + 12 * scale;
                const lineHeight = 16 * scale;
                const height = (lines.length * lineHeight) + 8 * scale;

                ctx.fillStyle = "rgba(255, 255, 255, 0.8)";
                if (ctx.roundRect) {
                    ctx.beginPath();
                    ctx.roundRect(x - width / 2, y - height / 2, width, height, 4 * scale);
                    ctx.fill();
                } else {
                    ctx.fillRect(x - width / 2, y - height / 2, width, height);
                }
                ctx.strokeStyle = "rgba(0, 0, 0, 0.3)";
                ctx.lineWidth = 1 * scale;
                ctx.stroke();

                ctx.fillStyle = color;
                const startY = y - (lines.length - 1) * lineHeight / 2;
                for (let j = 0; j < lines.length; j++) {
                    ctx.fillText(lines[j], x, startY + j * lineHeight);
                }
            };

            for (let k = 0; k < card.length; k++) {
                const pt = card[k];
                const ptNext = card[(k + 1) % card.length];
                const ptPrev = card[(k + card.length - 1) % card.length];

                const dist = Math.round(Math.hypot(ptNext.x - pt.x, ptNext.y - pt.y));
                const mx = (pt.x + ptNext.x) / 2;
                const my = (pt.y + ptNext.y) / 2;
                const dpiNum = parseFloat(dom.dpiInput?.value) || 300;
                const distMm = (dist * 25.4 / dpiNum).toFixed(1);
                drawLabel(dom.ctx, [`${dist} px`, `${distMm} mm`], mx, my);

                const v1x = ptPrev.x - pt.x;
                const v1y = ptPrev.y - pt.y;
                const v2x = ptNext.x - pt.x;
                const v2y = ptNext.y - pt.y;

                const len1 = Math.hypot(v1x, v1y);
                const len2 = Math.hypot(v2x, v2y);

                if (len1 > 0 && len2 > 0) {
                    const dot = (v1x * v2x + v1y * v2y) / (len1 * len2);
                    const angleRad = Math.acos(Math.max(-1, Math.min(1, dot)));
                    const angleDeg = (angleRad * 180 / Math.PI).toFixed(2);

                    const dirX = cx - pt.x;
                    const dirY = cy - pt.y;
                    const lenDir = Math.hypot(dirX, dirY);
                    if (lenDir > 0) {
                        const offsetPx = 40 * scale;
                        const ax = pt.x + (dirX / lenDir) * offsetPx;
                        const ay = pt.y + (dirY / lenDir) * offsetPx;
                        drawLabel(dom.ctx, `${angleDeg}\u00B0`, ax, ay, "#800080");
                    }
                }
            }

            dom.ctx.textAlign = "start";
            dom.ctx.textBaseline = "alphabetic";
        }
    }

    if (state.isDrawingPolygon && state.draftPolygon.length > 0) {
        const colorRgb = hexToRgb(dom.lineColor.value);
        const opacity = dom.lineOpacity.value;

        dom.ctx.beginPath();
        dom.ctx.moveTo(state.draftPolygon[0].x, state.draftPolygon[0].y);
        for (let j = 1; j < state.draftPolygon.length; j++) {
            dom.ctx.lineTo(state.draftPolygon[j].x, state.draftPolygon[j].y);
        }
        
        dom.ctx.lineWidth = 1.5 * scale;
        dom.ctx.strokeStyle = `rgba(${colorRgb.r}, ${colorRgb.g}, ${colorRgb.b}, ${opacity})`;
        dom.ctx.stroke();

        // Line to cursor
        dom.ctx.beginPath();
        dom.ctx.moveTo(state.draftPolygon[state.draftPolygon.length - 1].x, state.draftPolygon[state.draftPolygon.length - 1].y);
        dom.ctx.lineTo(state.currentMousePos.x, state.currentMousePos.y);
        dom.ctx.setLineDash([5 * scale, 5 * scale]);
        dom.ctx.stroke();
        dom.ctx.setLineDash([]); // reset

        // Draw vertices
        for (let j = 0; j < state.draftPolygon.length; j++) {
            const pt = state.draftPolygon[j];
            const radius = 5 * scale;
            
            const isFirst = j === 0;
            dom.ctx.beginPath();
            dom.ctx.arc(pt.x, pt.y, isFirst ? radius * 1.5 : radius, 0, 2 * Math.PI);
            dom.ctx.fillStyle = isFirst ? 'rgba(0, 200, 0, 0.7)' : `rgba(${colorRgb.r}, ${colorRgb.g}, ${colorRgb.b}, 0.7)`;
            dom.ctx.fill();
            dom.ctx.strokeStyle = "white";
            dom.ctx.lineWidth = 1.5 * scale;
            dom.ctx.stroke();
        }
    }
}

// ---------------------------------------------------------------------------
// Rect mode rendering
// ---------------------------------------------------------------------------

function redrawRectMode() {
    sortRectCards();
    const scale = getRenderScale();
    const colorRgb = hexToRgb(dom.lineColor.value);
    const opacity = parseFloat(dom.lineOpacity.value);

    for (let i = 0; i < state.rectCards.length; i++) {
        const card = state.rectCards[i];
        const corners = getRectCardCorners(card);

        const isSelected = i === state.selectedRectCardIndex;
        const isHovered  = i === state.hoveredRectCardIndex;
        const isActive   = isSelected || isHovered;

        // Fill
        dom.ctx.beginPath();
        dom.ctx.moveTo(corners[0].x, corners[0].y);
        for (let j = 1; j < 4; j++) dom.ctx.lineTo(corners[j].x, corners[j].y);
        dom.ctx.closePath();

        let strokeAlpha, fillAlpha, lineWidth;
        if (isSelected) {
            strokeAlpha = Math.min(1, opacity + 0.35);
            fillAlpha   = Math.min(0.45, opacity * 0.32);
            lineWidth   = 3 * scale;
        } else if (isHovered) {
            strokeAlpha = Math.min(1, opacity + 0.2);
            fillAlpha   = Math.min(0.35, opacity * 0.22);
            lineWidth   = 2.2 * scale;
        } else {
            strokeAlpha = opacity;
            fillAlpha   = opacity * 0.12;
            lineWidth   = 1.5 * scale;
        }

        dom.ctx.fillStyle   = `rgba(${colorRgb.r}, ${colorRgb.g}, ${colorRgb.b}, ${fillAlpha})`;
        dom.ctx.fill();
        dom.ctx.strokeStyle = `rgba(${colorRgb.r}, ${colorRgb.g}, ${colorRgb.b}, ${strokeAlpha})`;
        dom.ctx.lineWidth   = lineWidth;
        dom.ctx.stroke();

        // Card number near TL corner
        const numFontSize = Math.max(16, Math.round(28 * scale));
        dom.ctx.font = `bold ${numFontSize}px Arial`;
        dom.ctx.fillStyle = `rgba(${colorRgb.r}, ${colorRgb.g}, ${colorRgb.b}, ${isSelected ? Math.max(0.85, opacity) : Math.max(0.65, opacity)})`;
        dom.ctx.textAlign = 'left';
        dom.ctx.textBaseline = 'top';
        const labelPad = 6 * scale;
        dom.ctx.fillText((i + 1).toString(), corners[0].x + labelPad, corners[0].y + labelPad);

        // Extra info for selected / hovered card
        if (isActive && state.showDimensions) {
            const center = getRectCardCenter(card);
            const infoFontSize = Math.max(12, Math.round(14 * scale));
            dom.ctx.font = `bold ${infoFontSize}px Arial`;
            dom.ctx.textAlign = 'center';
            dom.ctx.textBaseline = 'middle';

            const dpiNum = parseFloat(dom.dpiInput?.value) || 300;
            const wMm = (state.rectWidth * 25.4 / dpiNum).toFixed(1);
            const hMm = (state.rectHeight * 25.4 / dpiNum).toFixed(1);

            const info = [
                `${state.rectWidth} × ${state.rectHeight} px`,
                `(${wMm} × ${hMm} mm)`,
                state.rectSkew !== 0 ? `skew ${state.rectSkew} px` : null,
                card.angle !== 0 ? `${card.angle.toFixed(1)}\u00B0` : null,
            ].filter(Boolean).join('  ·  ');

            // Background pill
            const metrics = dom.ctx.measureText(info);
            const pw = metrics.width + 16 * scale;
            const ph = 22 * scale;
            dom.ctx.fillStyle = 'rgba(255,255,255,0.88)';
            if (dom.ctx.roundRect) {
                dom.ctx.beginPath();
                dom.ctx.roundRect(center.x - pw / 2, center.y - ph / 2, pw, ph, 4 * scale);
                dom.ctx.fill();
            } else {
                dom.ctx.fillRect(center.x - pw / 2, center.y - ph / 2, pw, ph);
            }
            dom.ctx.strokeStyle = 'rgba(0,0,0,0.15)';
            dom.ctx.lineWidth = 1 * scale;
            dom.ctx.stroke();

            dom.ctx.fillStyle = '#333';
            dom.ctx.fillText(info, center.x, center.y);

            dom.ctx.textAlign = 'start';
            dom.ctx.textBaseline = 'alphabetic';
        }
    }

    // Active ruler measurement overlay
    if (state.rectMeasureStart && state.rectMeasureEnd) {
        const s = state.rectMeasureStart;
        const end = state.rectMeasureEnd;
        const dx = end.x - s.x;
        const dy = end.y - s.y;
        const dist = Math.hypot(dx, dy);

        dom.ctx.save();
        // White casing for contrast on any card background
        dom.ctx.beginPath();
        dom.ctx.moveTo(s.x, s.y);
        dom.ctx.lineTo(end.x, end.y);
        dom.ctx.strokeStyle = 'rgba(255, 255, 255, 0.9)';
        dom.ctx.lineWidth = 4 * scale;
        dom.ctx.stroke();

        // Teal measurement line
        dom.ctx.beginPath();
        dom.ctx.moveTo(s.x, s.y);
        dom.ctx.lineTo(end.x, end.y);
        dom.ctx.strokeStyle = '#0D9488';
        dom.ctx.lineWidth = 2 * scale;
        dom.ctx.stroke();

        // Perpendicular end ticks + endpoint dots
        if (dist > 0) {
            const nx = (-dy / dist) * (8 * scale);
            const ny = (dx / dist) * (8 * scale);
            dom.ctx.beginPath();
            dom.ctx.moveTo(s.x - nx, s.y - ny);
            dom.ctx.lineTo(s.x + nx, s.y + ny);
            dom.ctx.moveTo(end.x - nx, end.y - ny);
            dom.ctx.lineTo(end.x + nx, end.y + ny);
            dom.ctx.strokeStyle = '#0D9488';
            dom.ctx.lineWidth = 2 * scale;
            dom.ctx.stroke();
        }
        for (const pt of [s, end]) {
            dom.ctx.beginPath();
            dom.ctx.arc(pt.x, pt.y, 4 * scale, 0, Math.PI * 2);
            dom.ctx.fillStyle = '#0D9488';
            dom.ctx.fill();
            dom.ctx.strokeStyle = '#fff';
            dom.ctx.lineWidth = 1.5 * scale;
            dom.ctx.stroke();
        }

        // Midpoint measurement pill
        const px = Math.round(dist);
        const dpiNum = parseFloat(dom.dpiInput?.value) || 300;
        const mm = (dist * 25.4 / dpiNum).toFixed(1);
        const axisLabel = state.rectMeasureAxis === 'w' ? 'W' : 'H';
        const label = `${axisLabel}: ${px} px (${mm} mm)`;
        const mx = (s.x + end.x) / 2;
        const my = (s.y + end.y) / 2;

        dom.ctx.font = `bold ${Math.max(12, Math.round(14 * scale))}px Arial`;
        dom.ctx.textAlign = 'center';
        dom.ctx.textBaseline = 'middle';
        const pw = dom.ctx.measureText(label).width + 16 * scale;
        const ph = 22 * scale;
        const labelY = my - 18 * scale;

        dom.ctx.fillStyle = 'rgba(255, 255, 255, 0.92)';
        if (dom.ctx.roundRect) {
            dom.ctx.beginPath();
            dom.ctx.roundRect(mx - pw / 2, labelY - ph / 2, pw, ph, 4 * scale);
            dom.ctx.fill();
        } else {
            dom.ctx.fillRect(mx - pw / 2, labelY - ph / 2, pw, ph);
        }
        dom.ctx.strokeStyle = '#0D9488';
        dom.ctx.lineWidth = 1.5 * scale;
        dom.ctx.stroke();
        dom.ctx.fillStyle = '#0F766E';
        dom.ctx.fillText(label, mx, labelY);
        dom.ctx.restore();
    }
}

// ---------------------------------------------------------------------------
// Zoom window
// ---------------------------------------------------------------------------

export function updateZoomWindow() {
    if (!dom.zoomCheckbox.checked || !state.isImageLoaded) {
        dom.zoomContainer.classList.add('is-hidden');
        return;
    }

    if (state.editMode === 'rect') {
        if (state.rectMeasureAxis) {
            updateZoomWindowMeasure();
        } else {
            updateZoomWindowRect();
        }
    } else {
        updateZoomWindowFreeform();
    }
}

function updateZoomWindowMeasure() {
    const focusPt = state.rectMeasureEnd || state.currentMousePos;
    if (!focusPt) {
        dom.zoomContainer.classList.add('is-hidden');
        return;
    }

    dom.zoomContainer.classList.remove('is-hidden');
    const zf = state.rectZoomLevel;
    const ZW = dom.zoomCanvas.width;
    const ZH = dom.zoomCanvas.height;
    const srcW = ZW / zf;
    const srcH = ZH / zf;

    if (dom.zoomTitle) {
        const axisText = state.rectMeasureAxis === 'w' ? 'Measure Width' : 'Measure Height';
        dom.zoomTitle.textContent = `${axisText} [${zf}x]  (+/-)`;
        dom.zoomTitle.classList.remove('is-last-card');
    }

    const imgX = Math.round(focusPt.x - srcW / 2);
    const imgY = Math.round(focusPt.y - srcH / 2);

    const zCtx = dom.zoomCtx;
    zCtx.fillStyle = '#f8f9fa';
    zCtx.fillRect(0, 0, ZW, ZH);
    zCtx.imageSmoothingEnabled = false;
    drawSourceCrop(zCtx, imgX, imgY, srcW, srcH, 0, 0, ZW, ZH);

    const toZx = (x) => (x - imgX) * zf;
    const toZy = (y) => (y - imgY) * zf;
    const autoContrast = state.zoomAutoContrastLines;
    const bgData = autoContrast ? zCtx.getImageData(0, 0, ZW, ZH) : null;

    zCtx.save();
    if (state.rectMeasureStart && state.rectMeasureEnd) {
        const x0 = toZx(state.rectMeasureStart.x);
        const y0 = toZy(state.rectMeasureStart.y);
        const x1 = toZx(state.rectMeasureEnd.x);
        const y1 = toZy(state.rectMeasureEnd.y);
        if (autoContrast) {
            strokeContrastLine(zCtx, bgData, x0, y0, x1, y1, { lineWidth: 1.5, alpha: 0.95 });
        } else {
            zCtx.beginPath();
            zCtx.moveTo(x0, y0);
            zCtx.lineTo(x1, y1);
            zCtx.strokeStyle = '#0D9488';
            zCtx.lineWidth = 1.5;
            zCtx.stroke();
        }
    }

    const cx = toZx(focusPt.x);
    const cy = toZy(focusPt.y);
    if (autoContrast) {
        strokeContrastCircle(zCtx, bgData, cx, cy, 8, { lineWidth: 1.5, alpha: 0.95 });
        strokeContrastLine(zCtx, bgData, cx - 12, cy, cx + 12, cy, { lineWidth: 1, alpha: 0.95 });
        strokeContrastLine(zCtx, bgData, cx, cy - 12, cx, cy + 12, { lineWidth: 1, alpha: 0.95 });
    } else {
        zCtx.beginPath();
        zCtx.arc(cx, cy, 8, 0, Math.PI * 2);
        zCtx.strokeStyle = '#0D9488';
        zCtx.lineWidth = 1.5;
        zCtx.stroke();

        zCtx.beginPath();
        zCtx.moveTo(cx - 12, cy);
        zCtx.lineTo(cx + 12, cy);
        zCtx.moveTo(cx, cy - 12);
        zCtx.lineTo(cx, cy + 12);
        zCtx.strokeStyle = '#0D9488';
        zCtx.lineWidth = 1;
        zCtx.stroke();
    }
    zCtx.restore();
}

// -- Shared zoom helper -----------------------------------------------------

/**
 * Computes a high-contrast RGB color against a background pixel (r, g, b).
 * Uses inverted RGB for light/dark and saturated colors, with a mid-gray
 * safeguard (sRGB luminance threshold 117 yields >= 4.56:1 WCAG contrast).
 */
export function computeContrastColor(r, g, b) {
    const ir = 255 - r;
    const ig = 255 - g;
    const ib = 255 - b;

    const bgLum = 0.299 * r + 0.587 * g + 0.114 * b;
    const lumDiff = Math.abs((255 - bgLum) - bgLum);
    const maxChDiff = Math.max(Math.abs(ir - r), Math.abs(ig - g), Math.abs(ib - b));

    if (lumDiff < 110 && maxChDiff < 140) {
        return bgLum >= 117 ? { r: 0, g: 0, b: 0 } : { r: 255, g: 255, b: 255 };
    }
    return { r: ir, g: ig, b: ib };
}

/**
 * Liang-Barsky line clipping against [xmin, ymin, xmax, ymax].
 * Returns [x0, y0, x1, y1] or null if completely outside.
 */
export function clipLineToRect(x0, y0, x1, y1, xmin, ymin, xmax, ymax) {
    const dx = x1 - x0;
    const dy = y1 - y0;
    let t0 = 0;
    let t1 = 1;
    const p = [-dx, dx, -dy, dy];
    const q = [x0 - xmin, xmax - x0, y0 - ymin, ymax - y0];

    for (let i = 0; i < 4; i++) {
        if (p[i] === 0) {
            if (q[i] < 0) return null;
        } else {
            const t = q[i] / p[i];
            if (p[i] < 0) {
                if (t > t1) return null;
                if (t > t0) t0 = t;
            } else {
                if (t < t0) return null;
                if (t < t1) t1 = t;
            }
        }
    }

    return [
        x0 + t0 * dx,
        y0 + t0 * dy,
        x0 + t1 * dx,
        y0 + t1 * dy,
    ];
}

function sampleBgRgb(imgData, x, y) {
    const w = imgData.width;
    const h = imgData.height;
    const data = imgData.data;
    const cx = Math.max(0, Math.min(w - 1, Math.round(x)));
    const cy = Math.max(0, Math.min(h - 1, Math.round(y)));

    let r = 0, g = 0, b = 0, count = 0;
    for (let dy = -1; dy <= 1; dy++) {
        const py = cy + dy;
        if (py < 0 || py >= h) continue;
        for (let dx = -1; dx <= 1; dx++) {
            const px = cx + dx;
            if (px < 0 || px >= w) continue;
            const idx = (py * w + px) * 4;
            r += data[idx];
            g += data[idx + 1];
            b += data[idx + 2];
            count++;
        }
    }
    return count > 0
        ? { r: r / count, g: g / count, b: b / count }
        : { r: 248, g: 249, b: 250 };
}

function strokeContrastLine(ctx, imgData, x0, y0, x1, y1, opts = {}) {
    const {
        lineWidth = 1,
        alpha = 1,
        clipRect = null,
        stepPx = 4,
    } = opts;
    if (alpha <= 0 || !imgData) return;

    const xmin = clipRect ? clipRect.xmin : 0;
    const ymin = clipRect ? clipRect.ymin : 0;
    const xmax = clipRect ? clipRect.xmax : imgData.width;
    const ymax = clipRect ? clipRect.ymax : imgData.height;

    const clipped = clipLineToRect(x0, y0, x1, y1, xmin, ymin, xmax, ymax);
    if (!clipped) return;

    const [cx0, cy0, cx1, cy1] = clipped;
    const len = Math.hypot(cx1 - cx0, cy1 - cy0);
    if (len < 0.25) return;

    const steps = Math.max(1, Math.ceil(len / stepPx));
    ctx.lineWidth = lineWidth;

    let runKey = null;
    let runColor = null;
    let runStartX = cx0;
    let runStartY = cy0;

    for (let s = 0; s < steps; s++) {
        const tMid = (s + 0.5) / steps;
        const mx = cx0 + (cx1 - cx0) * tMid;
        const my = cy0 + (cy1 - cy0) * tMid;
        const bg = sampleBgRgb(imgData, mx, my);
        const c = computeContrastColor(bg.r, bg.g, bg.b);

        // Quantize slightly to batch consecutive segments over uniform regions
        const qr = c.r & 0xf8;
        const qg = c.g & 0xf8;
        const qb = c.b & 0xf8;
        const key = (qr << 16) | (qg << 8) | qb;

        if (runKey !== null && key !== runKey) {
            const tEnd = s / steps;
            const ex = cx0 + (cx1 - cx0) * tEnd;
            const ey = cy0 + (cy1 - cy0) * tEnd;
            ctx.beginPath();
            ctx.moveTo(runStartX, runStartY);
            ctx.lineTo(ex, ey);
            ctx.strokeStyle = `rgba(${runColor.r}, ${runColor.g}, ${runColor.b}, ${alpha})`;
            ctx.stroke();
            runStartX = ex;
            runStartY = ey;
        }
        if (key !== runKey) {
            runKey = key;
            runColor = { r: Math.round(c.r), g: Math.round(c.g), b: Math.round(c.b) };
        }
    }

    if (runColor) {
        ctx.beginPath();
        ctx.moveTo(runStartX, runStartY);
        ctx.lineTo(cx1, cy1);
        ctx.strokeStyle = `rgba(${runColor.r}, ${runColor.g}, ${runColor.b}, ${alpha})`;
        ctx.stroke();
    }
}

function strokeContrastPolygon(ctx, imgData, pts, opts) {
    if (!pts || pts.length < 2) return;
    for (let j = 0; j < pts.length; j++) {
        const a = pts[j];
        const b = pts[(j + 1) % pts.length];
        strokeContrastLine(ctx, imgData, a.x, a.y, b.x, b.y, opts);
    }
}

function strokeContrastCircle(ctx, imgData, cx, cy, radius, opts = {}) {
    const segments = 16;
    for (let i = 0; i < segments; i++) {
        const a0 = (i / segments) * Math.PI * 2;
        const a1 = ((i + 1) / segments) * Math.PI * 2;
        strokeContrastLine(
            ctx,
            imgData,
            cx + Math.cos(a0) * radius,
            cy + Math.sin(a0) * radius,
            cx + Math.cos(a1) * radius,
            cy + Math.sin(a1) * radius,
            opts
        );
    }
}

/**
 * Draws a cropped region of dom.sourceCanvas into the destination rect of ctx,
 * safely clamping when the requested source rect extends outside the image.
 */
function drawSourceCrop(ctx, imgX, imgY, srcW, srcH, dx, dy, dw, dh) {
    const imgW = dom.sourceCanvas.width;
    const imgH = dom.sourceCanvas.height;
    const clipX0 = Math.max(0, imgX);
    const clipY0 = Math.max(0, imgY);
    const clipX1 = Math.min(imgW, imgX + srcW);
    const clipY1 = Math.min(imgH, imgY + srcH);
    if (clipX1 <= clipX0 || clipY1 <= clipY0) return;

    const scaleX = dw / srcW;
    const scaleY = dh / srcH;
    ctx.drawImage(
        dom.sourceCanvas,
        clipX0, clipY0, clipX1 - clipX0, clipY1 - clipY0,
        dx + (clipX0 - imgX) * scaleX,
        dy + (clipY0 - imgY) * scaleY,
        (clipX1 - clipX0) * scaleX,
        (clipY1 - clipY0) * scaleY
    );
}

// -- Freeform zoom ----------------------------------------------------------

function updateZoomWindowFreeform() {
    if (!state.selectedPoint) {
        dom.zoomContainer.classList.add('is-hidden');
        return;
    }

    dom.zoomContainer.classList.remove('is-hidden');

    const zoomFactor = state.zoomLevel;
    const zoomWidth  = dom.zoomCanvas.width;
    const zoomHeight = dom.zoomCanvas.height;

    const sourceSizeW = zoomWidth  / zoomFactor;
    const sourceSizeH = zoomHeight / zoomFactor;

    let cornerIndex = -1;
    let cardIndex   = -1;
    for (let i = 0; i < state.detectedCards.length; i++) {
        const card = state.detectedCards[i];
        const idx  = card.indexOf(state.selectedPoint);
        if (idx !== -1) { cornerIndex = idx; cardIndex = i; break; }
    }

    if (dom.zoomTitle) {
        let titleText = cardIndex !== -1
            ? `Zoom Preview (${cardIndex + 1}/${state.detectedCards.length})`
            : 'Zoom Preview';
        titleText += ` [${state.zoomLevel}x]`;
        dom.zoomTitle.textContent = titleText;

        if (cardIndex !== -1 && cardIndex === state.detectedCards.length - 1) {
            dom.zoomTitle.classList.add('is-last-card');
        } else {
            dom.zoomTitle.classList.remove('is-last-card');
        }
    }

    let crosshairX = zoomWidth  / 2;
    let crosshairY = zoomHeight / 2;
    const margin = 40;

    if (cornerIndex !== -1 && cardIndex !== -1) {
        const card = state.detectedCards[cardIndex];
        const pt = state.selectedPoint;
        const prev = card[(cornerIndex + card.length - 1) % card.length];
        const next = card[(cornerIndex + 1) % card.length];

        // Average direction of the two edges leaving this corner
        const avgDx = ((next.x - pt.x) + (prev.x - pt.x)) / 2;
        const avgDy = ((next.y - pt.y) + (prev.y - pt.y)) / 2;

        // Place crosshair so edges extend inward into the zoom window
        crosshairX = avgDx >= 0 ? margin : zoomWidth - margin;
        crosshairY = avgDy >= 0 ? margin : zoomHeight - margin;
    }

    const imgX = Math.round(state.selectedPoint.x - (crosshairX / zoomFactor));
    const imgY = Math.round(state.selectedPoint.y - (crosshairY / zoomFactor));

    const zCtx = dom.zoomCtx;
    zCtx.fillStyle = '#f8f9fa';
    zCtx.fillRect(0, 0, zoomWidth, zoomHeight);
    zCtx.imageSmoothingEnabled = false;
    drawSourceCrop(zCtx, imgX, imgY, sourceSizeW, sourceSizeH, 0, 0, zoomWidth, zoomHeight);

    // Draw crisp 1px vector overlays directly in zoom-canvas coordinates
    const colorRgb = hexToRgb(dom.lineColor.value);
    const opacity = parseFloat(dom.lineOpacity.value);
    const autoContrast = state.zoomAutoContrastLines;
    const contrastAlpha = opacity <= 0 ? 0 : Math.min(1, Math.max(0.85, opacity));
    const bgData = autoContrast ? zCtx.getImageData(0, 0, zoomWidth, zoomHeight) : null;
    const toZx = (x) => (x - imgX) * zoomFactor;
    const toZy = (y) => (y - imgY) * zoomFactor;

    zCtx.save();
    for (let i = 0; i < state.detectedCards.length; i++) {
        const card = state.detectedCards[i];
        if (!card.length) continue;

        if (autoContrast) {
            const zPts = card.map(p => ({ x: toZx(p.x), y: toZy(p.y) }));
            strokeContrastPolygon(zCtx, bgData, zPts, { lineWidth: 1, alpha: contrastAlpha });
        } else {
            zCtx.beginPath();
            zCtx.moveTo(toZx(card[0].x), toZy(card[0].y));
            for (let j = 1; j < card.length; j++) {
                zCtx.lineTo(toZx(card[j].x), toZy(card[j].y));
            }
            zCtx.closePath();

            zCtx.fillStyle = `rgba(${colorRgb.r}, ${colorRgb.g}, ${colorRgb.b}, ${opacity * 0.12})`;
            zCtx.fill();
            zCtx.strokeStyle = `rgba(${colorRgb.r}, ${colorRgb.g}, ${colorRgb.b}, ${opacity})`;
            zCtx.lineWidth = 1;
            zCtx.stroke();
        }

        for (let j = 0; j < card.length; j++) {
            const pt = card[j];
            const px = toZx(pt.x);
            const py = toZy(pt.y);
            if (px < -20 || px > zoomWidth + 20 || py < -20 || py > zoomHeight + 20) continue;

            const isSelected = pt === state.selectedPoint;
            const isHovered  = pt === state.hoveredPoint;
            const radius     = isSelected ? 10 : 8;
            const crossSize  = 6;

            if (autoContrast) {
                strokeContrastCircle(zCtx, bgData, px, py, radius, {
                    lineWidth: isSelected ? 1.5 : 1,
                    alpha: contrastAlpha,
                });
                strokeContrastLine(zCtx, bgData, px - crossSize, py, px + crossSize, py, {
                    lineWidth: 1,
                    alpha: contrastAlpha,
                });
                strokeContrastLine(zCtx, bgData, px, py - crossSize, px, py + crossSize, {
                    lineWidth: 1,
                    alpha: contrastAlpha,
                });
            } else {
                const color = isSelected ? '#007bff' : isHovered ? 'orange' : 'red';
                zCtx.beginPath();
                zCtx.arc(px, py, radius, 0, 2 * Math.PI);
                zCtx.strokeStyle = color;
                zCtx.lineWidth = isSelected ? 1.5 : 1;
                zCtx.stroke();

                zCtx.beginPath();
                zCtx.moveTo(px - crossSize, py);
                zCtx.lineTo(px + crossSize, py);
                zCtx.moveTo(px, py - crossSize);
                zCtx.lineTo(px, py + crossSize);
                zCtx.strokeStyle = color;
                zCtx.lineWidth = 1;
                zCtx.stroke();
            }
        }
    }
    // Draw crisp dimension & angle HUD badge in the corner opposite the crosshair
    if (state.showDimensions && cardIndex !== -1 && cornerIndex !== -1) {
        const card = state.detectedCards[cardIndex];
        const pt   = card[cornerIndex];
        const prev = card[(cornerIndex + card.length - 1) % card.length];
        const next = card[(cornerIndex + 1) % card.length];

        const v1x = prev.x - pt.x, v1y = prev.y - pt.y;
        const v2x = next.x - pt.x, v2y = next.y - pt.y;
        const len1 = Math.hypot(v1x, v1y);
        const len2 = Math.hypot(v2x, v2y);

        const dpiNum = parseFloat(dom.dpiInput?.value) || 300;
        const hudLines = [];

        if (len1 > 0 && len2 > 0) {
            const dot = (v1x * v2x + v1y * v2y) / (len1 * len2);
            const angleDeg = (Math.acos(Math.max(-1, Math.min(1, dot))) * 180 / Math.PI).toFixed(2);
            hudLines.push({ text: `${angleDeg}\u00B0`, color: '#800080' });
        }

        // Order the two adjacent edges as horizontal-ish × vertical-ish
        const e1IsHoriz = Math.abs(v1x) >= Math.abs(v1y);
        const wPx = Math.round(e1IsHoriz ? len1 : len2);
        const hPx = Math.round(e1IsHoriz ? len2 : len1);
        const wMm = (wPx * 25.4 / dpiNum).toFixed(1);
        const hMm = (hPx * 25.4 / dpiNum).toFixed(1);
        hudLines.push({ text: `${wPx} \u00D7 ${hPx} px`, color: '#007bff' });
        hudLines.push({ text: `${wMm} \u00D7 ${hMm} mm`, color: '#007bff' });

        zCtx.font = 'bold 11px Arial';
        let maxW = 0;
        for (const item of hudLines) {
            const w = zCtx.measureText(item.text).width;
            if (w > maxW) maxW = w;
        }
        const padX = 7, padY = 5, lineH = 14;
        const boxW = maxW + padX * 2;
        const boxH = hudLines.length * lineH + padY * 2;
        const inset = 6;
        const boxX = crosshairX < zoomWidth / 2 ? zoomWidth - boxW - inset : inset;
        const boxY = crosshairY < zoomHeight / 2 ? zoomHeight - boxH - inset : inset;

        zCtx.fillStyle = 'rgba(255, 255, 255, 0.85)';
        if (zCtx.roundRect) {
            zCtx.beginPath();
            zCtx.roundRect(boxX, boxY, boxW, boxH, 4);
            zCtx.fill();
        } else {
            zCtx.fillRect(boxX, boxY, boxW, boxH);
        }
        zCtx.strokeStyle = 'rgba(0, 0, 0, 0.25)';
        zCtx.lineWidth = 1;
        zCtx.stroke();

        zCtx.textAlign = 'center';
        zCtx.textBaseline = 'middle';
        for (let l = 0; l < hudLines.length; l++) {
            zCtx.fillStyle = hudLines[l].color;
            zCtx.fillText(hudLines[l].text, boxX + boxW / 2, boxY + padY + lineH * (l + 0.5));
        }
    }

    zCtx.restore();
}

// -- Rect-mode zoom: 4-quadrant (one quadrant per corner) -------------------

function updateZoomWindowRect() {
    if (state.selectedRectCardIndex === -1) {
        dom.zoomContainer.classList.add('is-hidden');
        return;
    }

    dom.zoomContainer.classList.remove('is-hidden');

    const card = state.rectCards[state.selectedRectCardIndex];
    const total = state.rectCards.length;
    let corners = getRectCardCorners(card);
    
    // Sort corners visually so the zoom window quadrants match the visual orientation
    corners = orderPoints(corners);

    if (dom.zoomTitle) {
        dom.zoomTitle.textContent =
            `Zoom: card ${state.selectedRectCardIndex + 1}/${total} [${state.rectZoomLevel}x]  (+/-)`;
            
        if (state.selectedRectCardIndex === total - 1 && total > 0) {
            dom.zoomTitle.classList.add('is-last-card');
        } else {
            dom.zoomTitle.classList.remove('is-last-card');
        }
    }

    const ZW = dom.zoomCanvas.width;
    const ZH = dom.zoomCanvas.height;
    const qw = ZW / 2;
    const qh = ZH / 2;

    const zCtx = dom.zoomCtx;
    zCtx.fillStyle = '#f0f0f0';
    zCtx.fillRect(0, 0, ZW, ZH);

    const zf   = state.rectZoomLevel;
    const srcW = qw / zf;
    const srcH = qh / zf;

    // Quadrant offsets on the zoom canvas: [TL, TR, BR, BL]
    //   TL corner -> top-left  quadrant  (0,  0 )
    //   TR corner -> top-right quadrant  (qw, 0 )
    //   BR corner -> bot-right quadrant  (qw, qh)
    //   BL corner -> bot-left  quadrant  (0,  qh)
    const quadOffsets = [
        { dx: 0,  dy: 0  },   // TL
        { dx: qw, dy: 0  },   // TR
        { dx: qw, dy: qh },   // BR
        { dx: 0,  dy: qh },   // BL
    ];

    // Each card corner appears near the OUTER corner of its quadrant -
    // card edges converge inward toward the center dividers.
    //   TL -> (margin, margin)           upper-left  in TL quadrant
    //   TR -> (qw-margin, margin)        upper-right in TR quadrant
    //   BR -> (qw-margin, qh-margin)     lower-right in BR quadrant
    //   BL -> (margin, qh-margin)        lower-left  in BL quadrant
    const margin = 15;
    const crosshairPositions = [
        { cx: margin,        cy: margin        },   // TL
        { cx: qw - margin,   cy: margin        },   // TR
        { cx: qw - margin,   cy: qh - margin   },   // BR
        { cx: margin,        cy: qh - margin   },   // BL
    ];

    const allRectCorners = state.rectCards.map(c => getRectCardCorners(c));
    const colorRgb = hexToRgb(dom.lineColor.value);
    const opacity = parseFloat(dom.lineOpacity.value);
    const autoContrast = state.zoomAutoContrastLines;
    const contrastAlpha = opacity <= 0 ? 0 : Math.min(1, Math.max(0.85, opacity));
    zCtx.imageSmoothingEnabled = false;

    const quadOrigins = [];
    for (let i = 0; i < 4; i++) {
        const pt  = corners[i];
        const off = quadOffsets[i];
        const ch  = crosshairPositions[i];

        const imgX = Math.round(pt.x - ch.cx / zf);
        const imgY = Math.round(pt.y - ch.cy / zf);
        quadOrigins.push({ imgX, imgY });

        drawSourceCrop(zCtx, imgX, imgY, srcW, srcH, off.dx, off.dy, qw, qh);
    }

    const bgData = autoContrast ? zCtx.getImageData(0, 0, ZW, ZH) : null;

    for (let i = 0; i < 4; i++) {
        const off = quadOffsets[i];
        const { imgX, imgY } = quadOrigins[i];
        const quadClip = { xmin: off.dx, ymin: off.dy, xmax: off.dx + qw, ymax: off.dy + qh };

        // Draw crisp 1px card edges clipped to this quadrant
        zCtx.save();
        zCtx.beginPath();
        zCtx.rect(off.dx, off.dy, qw, qh);
        zCtx.clip();

        for (let r = 0; r < allRectCorners.length; r++) {
            const rc = allRectCorners[r];
            const isSel = r === state.selectedRectCardIndex;
            if (autoContrast) {
                const zPts = rc.map(p => ({
                    x: off.dx + (p.x - imgX) * zf,
                    y: off.dy + (p.y - imgY) * zf,
                }));
                strokeContrastPolygon(zCtx, bgData, zPts, {
                    lineWidth: isSel ? 1.5 : 1,
                    alpha: isSel ? contrastAlpha : contrastAlpha * 0.75,
                    clipRect: quadClip,
                });
            } else {
                zCtx.beginPath();
                zCtx.moveTo(off.dx + (rc[0].x - imgX) * zf, off.dy + (rc[0].y - imgY) * zf);
                for (let j = 1; j < 4; j++) {
                    zCtx.lineTo(off.dx + (rc[j].x - imgX) * zf, off.dy + (rc[j].y - imgY) * zf);
                }
                zCtx.closePath();
                zCtx.fillStyle = `rgba(${colorRgb.r}, ${colorRgb.g}, ${colorRgb.b}, ${opacity * (isSel ? 0.18 : 0.08)})`;
                zCtx.fill();
                zCtx.strokeStyle = `rgba(${colorRgb.r}, ${colorRgb.g}, ${colorRgb.b}, ${isSel ? Math.min(1, opacity + 0.25) : opacity * 0.75})`;
                zCtx.lineWidth = isSel ? 1.5 : 1;
                zCtx.stroke();
            }
        }
        zCtx.restore();

        // Corner label near the outer corner of each quadrant
        const labels = ['TL', 'TR', 'BR', 'BL'];
        zCtx.font         = 'bold 12px Arial';
        zCtx.fillStyle    = 'rgba(0,0,180,0.65)';
        zCtx.textAlign    = (i === 1 || i === 2) ? 'right' : 'left';
        zCtx.textBaseline = (i < 2) ? 'top' : 'bottom';
        zCtx.fillText(
            labels[i],
            (i === 1 || i === 2) ? off.dx + qw - 4 : off.dx + 4,
            (i < 2) ? off.dy + 4 : off.dy + qh - 4
        );
    }

    // Reference rectangle: one thin border across the entire zoom canvas,
    // with corners exactly at each quadrant's crosshair position.
    // The user aligns card corners to touch this rectangle.
    if (autoContrast) {
        const refPts = [
            { x: margin, y: margin },
            { x: ZW - margin, y: margin },
            { x: ZW - margin, y: ZH - margin },
            { x: margin, y: ZH - margin },
        ];
        strokeContrastPolygon(zCtx, bgData, refPts, { lineWidth: 1.5, alpha: 0.95 });
    } else {
        dom.zoomCtx.beginPath();
        dom.zoomCtx.strokeStyle = 'rgba(255, 220, 0, 0.9)';
        dom.zoomCtx.lineWidth   = 1.5;
        dom.zoomCtx.strokeRect(margin, margin, ZW - margin * 2, ZH - margin * 2);
    }

    // Divider lines
    dom.zoomCtx.beginPath();
    dom.zoomCtx.strokeStyle = 'rgba(100,100,100,0.5)';
    dom.zoomCtx.lineWidth   = 1;
    dom.zoomCtx.moveTo(qw, 0);
    dom.zoomCtx.lineTo(qw, ZH);
    dom.zoomCtx.moveTo(0, qh);
    dom.zoomCtx.lineTo(ZW, qh);
    dom.zoomCtx.stroke();

    // Compact dimension & angle pill at the center intersection (away from all 4 outer corners)
    if (state.showDimensions) {
        const dpiNum = parseFloat(dom.dpiInput?.value) || 300;
        const wPx = Math.round(state.rectWidth);
        const hPx = Math.round(state.rectHeight);
        const wMm = (state.rectWidth * 25.4 / dpiNum).toFixed(1);
        const hMm = (state.rectHeight * 25.4 / dpiNum).toFixed(1);
        const angleStr = `${(card.angle || 0).toFixed(2)}\u00B0`;
        const hudLines = [
            { text: `${wPx} \u00D7 ${hPx} px (${wMm} \u00D7 ${hMm} mm)`, color: '#007bff' },
            { text: angleStr, color: '#800080' },
        ];

        zCtx.save();
        zCtx.font = 'bold 11px Arial';
        let maxW = 0;
        for (const item of hudLines) {
            const w = zCtx.measureText(item.text).width;
            if (w > maxW) maxW = w;
        }
        const padX = 7, padY = 4, lineH = 14;
        const boxW = maxW + padX * 2;
        const boxH = hudLines.length * lineH + padY * 2;
        const boxX = qw - boxW / 2;
        const boxY = qh - boxH / 2;

        zCtx.fillStyle = 'rgba(255, 255, 255, 0.85)';
        if (zCtx.roundRect) {
            zCtx.beginPath();
            zCtx.roundRect(boxX, boxY, boxW, boxH, 4);
            zCtx.fill();
        } else {
            zCtx.fillRect(boxX, boxY, boxW, boxH);
        }
        zCtx.strokeStyle = 'rgba(0, 0, 0, 0.25)';
        zCtx.lineWidth = 1;
        zCtx.stroke();

        zCtx.textAlign = 'center';
        zCtx.textBaseline = 'middle';
        for (let l = 0; l < hudLines.length; l++) {
            zCtx.fillStyle = hudLines[l].color;
            zCtx.fillText(hudLines[l].text, qw, boxY + padY + lineH * (l + 0.5));
        }
        zCtx.restore();
    }

    dom.zoomCtx.textAlign    = 'start';
    dom.zoomCtx.textBaseline = 'alphabetic';
}

// ---------------------------------------------------------------------------
// Minimap window
// ---------------------------------------------------------------------------

export function updateMinimapWindow() {
    if (!dom.minimapCheckbox || !dom.minimapCheckbox.checked || !state.isImageLoaded) {
        if (dom.minimapContainer) dom.minimapContainer.classList.add('is-hidden');
        return;
    }

    dom.minimapContainer.classList.remove('is-hidden');

    const maxDim = 150;
    const imgW = dom.sourceCanvas.width;
    const imgH = dom.sourceCanvas.height;
    
    let scale = 1;
    if (imgW > imgH) {
        scale = maxDim / imgW;
    } else {
        scale = maxDim / imgH;
    }

    const mapW = imgW * scale;
    const mapH = imgH * scale;

    dom.minimapCanvas.width = mapW;
    dom.minimapCanvas.height = mapH;

    if (state.originalFileName) {
        let titleText = state.originalFileName;
        // ~6.5px per char at 11px font size, subtracting 16px for padding
        const maxLen = Math.max(10, Math.floor((mapW - 16) / 6.5));
        if (titleText.length > maxLen) {
            titleText = '...' + titleText.substring(titleText.length - (maxLen - 3));
        }
        dom.minimapTitle.textContent = titleText;
    } else {
        dom.minimapTitle.textContent = "Overview";
    }

    // Draw background (white background, transparent image)
    dom.minimapCtx.fillStyle = '#ffffff';
    dom.minimapCtx.fillRect(0, 0, mapW, mapH);
    dom.minimapCtx.globalAlpha = 0.5;
    dom.minimapCtx.drawImage(dom.sourceCanvas, 0, 0, mapW, mapH);
    dom.minimapCtx.globalAlpha = 1.0;

    // Get cards
    const isRect = state.editMode === 'rect';
    let cards = [];
    let activeIndex = -1;
    if (isRect) {
        cards = state.rectCards.map(c => getRectCardCorners(c, state.rectWidth, state.rectHeight, state.rectSkew));
        activeIndex = state.selectedRectCardIndex;
    } else {
        cards = state.detectedCards;
        if (state.selectedPoint) {
            activeIndex = cards.findIndex(card => card.includes(state.selectedPoint));
        }
    }

    // Draw cards
    for (let i = 0; i < cards.length; i++) {
        const pts = cards[i];
        if (pts.length < 3) continue;

        dom.minimapCtx.beginPath();
        dom.minimapCtx.moveTo(pts[0].x * scale, pts[0].y * scale);
        for (let j = 1; j < pts.length; j++) {
            dom.minimapCtx.lineTo(pts[j].x * scale, pts[j].y * scale);
        }
        dom.minimapCtx.closePath();

        if (i === activeIndex) {
            dom.minimapCtx.fillStyle = 'rgba(0, 123, 255, 0.6)'; // Blue
            dom.minimapCtx.fill();
            dom.minimapCtx.lineWidth = 1.5;
            dom.minimapCtx.strokeStyle = '#0056b3'; // Darker blue
            dom.minimapCtx.stroke();
        } else {
            dom.minimapCtx.fillStyle = 'rgba(0, 0, 0, 0.6)'; // Dark gray/black for high contrast
            dom.minimapCtx.fill();
            dom.minimapCtx.lineWidth = 1;
            dom.minimapCtx.strokeStyle = 'rgba(0, 0, 0, 0.9)'; // Almost black border
            dom.minimapCtx.stroke();
        }
    }
}

