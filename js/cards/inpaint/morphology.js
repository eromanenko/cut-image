// ============================================================
// Selection Morphology & Euclidean Distance Transform
// Ported from PhotoCraft (MIT / Apache-2.0):
// - edtBounded: fast exact EDT for small radii (reach <= 6)
// - edt: Felzenszwalb & Huttenlocher (2012) O(W*H) parabola-envelope EDT
// - expandMask / contractMask / growBinaryMask
// ============================================================

export const EMPTY_DISTANCE = 1e10;
const NO_SEED = 0x7fffffff;
const BAND_ROWS = 32;

/**
 * Exact Euclidean distance to nearest nonzero pixel in `seeds`, up to `reach` (<= 6 px).
 * Pixels farther than `reach` receive `EMPTY_DISTANCE`.
 * @param {Uint8Array} seeds 0/1 mask of length w * h
 * @param {number} w
 * @param {number} h
 * @param {number} reach
 * @returns {Float32Array}
 */
export function edtBounded(seeds, w, h, reach) {
    const n = w * h;
    if (w <= 0 || h <= 0 || seeds.length !== n || !(reach >= 0 && reach <= 6)) {
        return new Float32Array(0);
    }

    let anySeed = false;
    let allSeeds = true;
    for (let i = 0; i < n; i++) {
        if (seeds[i]) anySeed = true;
        else allSeeds = false;
    }
    const out = new Float32Array(n);
    if (!anySeed) {
        out.fill(EMPTY_DISTANCE);
        return out;
    }
    if (allSeeds) {
        return out; // all 0
    }

    const radius = Math.ceil(reach);
    const cap = radius + 1;
    const vertical = new Uint8Array(n);
    for (let i = 0; i < n; i++) {
        vertical[i] = seeds[i] ? 0 : cap;
    }

    for (let y = 1; y < h; y++) {
        const row = y * w;
        const prev = row - w;
        for (let x = 0; x < w; x++) {
            const c = vertical[prev + x] + 1;
            if (c < vertical[row + x]) vertical[row + x] = c;
        }
    }
    for (let y = h - 2; y >= 0; y--) {
        const row = y * w;
        const next = row + w;
        for (let x = 0; x < w; x++) {
            const c = vertical[next + x] + 1;
            if (c < vertical[row + x]) vertical[row + x] = c;
        }
    }

    out.fill(EMPTY_DISTANCE);
    const maxBest = (radius + 1) * (radius + 1);

    for (let y = 0; y < h; y++) {
        const row = y * w;
        let allCap = true;
        for (let x = 0; x < w; x++) {
            if (vertical[row + x] !== cap) {
                allCap = false;
                break;
            }
        }
        if (allCap) continue;

        for (let x = 0; x < w; x++) {
            if (vertical[row + x] === 0) {
                out[row + x] = 0;
                continue;
            }
            const left = x > radius ? x - radius : 0;
            const right = x + radius + 1 < w ? x + radius + 1 : w;
            let best = maxBest;
            for (let nx = left; nx < right; nx++) {
                const dx = nx - x;
                const dy = vertical[row + nx];
                const d2 = dx * dx + dy * dy;
                if (d2 < best) {
                    best = d2;
                    if (best === 1) break;
                }
            }
            const dist = Math.sqrt(best);
            if (dist <= reach) {
                out[row + x] = dist;
            }
        }
    }

    return out;
}

function rowDistance(costs, costOffset, out, outOffset, w, sites, starts) {
    let count = 0;
    for (let q = 0; q < w; q++) {
        const d = costs[costOffset + q];
        if (d === NO_SEED) continue;
        const fq = d * d;
        let start = -Infinity;
        while (count > 0) {
            const p = sites[count - 1];
            const dp = costs[costOffset + p];
            start = (fq - dp * dp) / (2 * (q - p)) + (q + p) * 0.5;
            if (start > starts[count - 1]) break;
            count--;
        }
        if (count === 0) start = -Infinity;
        sites[count] = q;
        starts[count] = start;
        count++;
    }

    if (count === 0) {
        out.fill(EMPTY_DISTANCE, outOffset, outOffset + w);
        return;
    }

    let k = 0;
    for (let x = 0; x < w; x++) {
        while (k + 1 < count && starts[k + 1] < x) k++;
        const site = sites[k];
        const vertical = costs[costOffset + site];
        const dx = x - site;
        out[outOffset + x] = Math.sqrt(dx * dx + vertical * vertical);
    }
}

/**
 * Exact binary Euclidean distance transform (Felzenszwalb & Huttenlocher, 2012).
 * @param {Uint8Array} seeds 0/1 mask of length w * h
 * @param {number} w
 * @param {number} h
 * @returns {Float32Array}
 */
export function edt(seeds, w, h) {
    const n = w * h;
    if (w <= 0 || h <= 0 || seeds.length !== n) {
        return new Float32Array(0);
    }

    let anySeed = false;
    let allSeeds = true;
    for (let i = 0; i < n; i++) {
        if (seeds[i]) anySeed = true;
        else allSeeds = false;
    }
    const out = new Float32Array(n);
    if (!anySeed) {
        out.fill(EMPTY_DISTANCE);
        return out;
    }
    if (allSeeds) {
        return out; // all 0
    }

    // Column-major vertical nearest-seed sweep
    const vertical = new Int32Array(n);
    vertical.fill(NO_SEED);
    for (let x = 0; x < w; x++) {
        const colBase = x * h;
        let nearest = -1;
        for (let y = 0; y < h; y++) {
            if (seeds[y * w + x]) nearest = y;
            if (nearest !== -1) vertical[colBase + y] = y - nearest;
        }
        nearest = -1;
        for (let y = h - 1; y >= 0; y--) {
            if (vertical[colBase + y] === 0) nearest = y;
            if (nearest !== -1) {
                const d = nearest - y;
                if (d < vertical[colBase + y]) vertical[colBase + y] = d;
            }
        }
    }

    const sites = new Int32Array(w);
    const starts = new Float64Array(w);
    const costs = new Int32Array(w * Math.min(BAND_ROWS, h));

    for (let y0 = 0; y0 < h; y0 += BAND_ROWS) {
        const rows = Math.min(BAND_ROWS, h - y0);
        for (let x = 0; x < w; x++) {
            const colBase = x * h + y0;
            for (let ry = 0; ry < rows; ry++) {
                costs[ry * w + x] = vertical[colBase + ry];
            }
        }
        for (let ry = 0; ry < rows; ry++) {
            rowDistance(costs, ry * w, out, (y0 + ry) * w, w, sites, starts);
        }
    }

    return out;
}

function nonzeroWindow(mask, w, h, r) {
    let x0 = w;
    let x1 = 0;
    let y0 = h;
    let y1 = 0;
    for (let y = 0; y < h; y++) {
        const row = y * w;
        let first = -1;
        let last = -1;
        for (let x = 0; x < w; x++) {
            if (mask[row + x] !== 0) {
                if (first === -1) first = x;
                last = x;
            }
        }
        if (first !== -1) {
            if (first < x0) x0 = first;
            if (y < y0) y0 = y;
            y1 = y + 1;
            if (last + 1 > x1) x1 = last + 1;
        }
    }
    if (x1 === 0) return null;
    const halo = Math.ceil(r) + 1;
    return {
        x0: Math.max(0, x0 - halo),
        x1: Math.min(w, x1 + halo),
        y0: Math.max(0, y0 - halo),
        y1: Math.min(h, y1 + halo),
    };
}

function modifyMask(mask, w, h, r, contract) {
    if (w <= 0 || h <= 0 || mask.length !== w * h || !Number.isFinite(r) || r < 0) {
        return new Float32Array(0);
    }
    if (r === 0) return new Float32Array(mask);

    const out = new Float32Array(mask.length);
    const b = nonzeroWindow(mask, w, h, r);
    if (!b) return out;

    const cw = b.x1 - b.x0;
    const ch = b.y1 - b.y0;
    const seeds = new Uint8Array(cw * ch);

    for (let yy = 0; yy < ch; yy++) {
        const srcRow = (b.y0 + yy) * w + b.x0;
        const dstRow = yy * cw;
        for (let xx = 0; xx < cw; xx++) {
            const v = mask[srcRow + xx];
            seeds[dstRow + xx] = contract ? (1 - v >= 0.5 ? 1 : 0) : (v >= 0.5 ? 1 : 0);
        }
    }

    const d = r <= 5 ? edtBounded(seeds, cw, ch, r + 1) : edt(seeds, cw, ch);

    for (let yy = 0; yy < ch; yy++) {
        const row = (b.y0 + yy) * w + b.x0;
        const dRow = yy * cw;
        for (let xx = 0; xx < cw; xx++) {
            const v = mask[row + xx];
            let cov = r + 1 - d[dRow + xx];
            if (cov < 0) cov = 0;
            else if (cov > 1) cov = 1;
            out[row + xx] = contract
                ? 1 - Math.max(1 - v, cov)
                : Math.max(v, cov);
        }
    }

    return out;
}

/**
 * Grow a coverage mask (`Float32Array` in [0, 1]) radially by `radius` pixels.
 * @param {Float32Array} mask
 * @param {number} w
 * @param {number} h
 * @param {number} radius
 * @returns {Float32Array}
 */
export function expandMask(mask, w, h, radius) {
    return modifyMask(mask, w, h, radius, false);
}

/**
 * Shrink a coverage mask (`Float32Array` in [0, 1]) radially by `radius` pixels.
 * @param {Float32Array} mask
 * @param {number} w
 * @param {number} h
 * @param {number} radius
 * @returns {Float32Array}
 */
export function contractMask(mask, w, h, radius) {
    return modifyMask(mask, w, h, radius, true);
}

/**
 * Grow (`by > 0`) or shrink (`by < 0`) a binary 0/1 mask by `|by|` pixels (Euclidean).
 * @param {Uint8Array} mask
 * @param {number} w
 * @param {number} h
 * @param {number} by
 * @returns {Uint8Array}
 */
export function growBinaryMask(mask, w, h, by) {
    if (by === 0 || w <= 0 || h <= 0 || mask.length !== w * h) {
        return new Uint8Array(mask);
    }
    const r = Math.abs(by);
    const out = new Uint8Array(w * h);
    if (by > 0) {
        const d = r <= 5 ? edtBounded(mask, w, h, r) : edt(mask, w, h);
        for (let i = 0; i < out.length; i++) {
            out[i] = d[i] <= r ? 1 : 0;
        }
    } else {
        const outside = new Uint8Array(w * h);
        for (let i = 0; i < outside.length; i++) outside[i] = mask[i] ? 0 : 1;
        const d = r <= 5 ? edtBounded(outside, w, h, r) : edt(outside, w, h);
        for (let i = 0; i < out.length; i++) {
            out[i] = d[i] > r ? 1 : 0;
        }
    }
    return out;
}
