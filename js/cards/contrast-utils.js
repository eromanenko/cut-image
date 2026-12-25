const SRGB_TO_LINEAR = new Float64Array(256);
for (let i = 0; i < 256; i++) {
    const c = i / 255;
    SRGB_TO_LINEAR[i] = c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
}

function toLutIndex(channel) {
    return Math.max(0, Math.min(255, Math.round(channel)));
}

/**
 * Computes WCAG 2.x relative luminance for an sRGB color (0..255 channels).
 * Channels are rounded and clamped before LUT lookup (safe for averaged samples).
 */
export function relativeLuminance(r, g, b) {
    return (
        0.2126 * SRGB_TO_LINEAR[toLutIndex(r)] +
        0.7152 * SRGB_TO_LINEAR[toLutIndex(g)] +
        0.0722 * SRGB_TO_LINEAR[toLutIndex(b)]
    );
}

/**
 * Computes WCAG 2.x contrast ratio between two relative luminances.
 */
export function contrastRatio(l1, l2) {
    const lighter = Math.max(l1, l2);
    const darker = Math.min(l1, l2);
    return (lighter + 0.05) / (darker + 0.05);
}

/**
 * Computes a high-contrast RGB color against a background pixel (r, g, b).
 * Returns the inverted color when it reaches WCAG 4.5:1 against the background,
 * otherwise black/white (max(black, white) is always >= ~4.58:1).
 */
export function computeContrastColor(r, g, b) {
    const bgLum = relativeLuminance(r, g, b);
    const ir = 255 - r;
    const ig = 255 - g;
    const ib = 255 - b;
    const invLum = relativeLuminance(ir, ig, ib);

    if (contrastRatio(invLum, bgLum) >= 4.5) {
        return { r: ir, g: ig, b: ib };
    }

    const whiteRatio = 1.05 / (bgLum + 0.05);
    const blackRatio = (bgLum + 0.05) / 0.05;
    return whiteRatio >= blackRatio
        ? { r: 255, g: 255, b: 255 }
        : { r: 0, g: 0, b: 0 };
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
