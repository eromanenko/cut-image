// ============================================================
// Harmonic Membrane Interpolation (Cascadic Multigrid + SOR)
// Ported from PhotoCraft crates/algo/src/poisson.rs (MIT / Apache-2.0)
// ============================================================

const TOL = 2e-5;
const FINE_ITERS = 30;
const FINE_OMEGA = 1.7;

function sor(w, h, unknown, v, maxIter, omega) {
    let nUnknown = 0;
    for (let i = 0; i < unknown.length; i++) {
        if (unknown[i]) nUnknown++;
    }
    if (nUnknown === 0) return;

    const cellsIdx = new Int32Array(nUnknown);
    const cellsMask = new Uint8Array(nUnknown);
    let k = 0;
    for (let y = 0; y < h; y++) {
        const row = y * w;
        for (let x = 0; x < w; x++) {
            const i = row + x;
            if (!unknown[i]) continue;
            cellsIdx[k] = i;
            cellsMask[k] =
                (x > 0 ? 1 : 0) |
                (x + 1 < w ? 2 : 0) |
                (y > 0 ? 4 : 0) |
                (y + 1 < h ? 8 : 0);
            k++;
        }
    }

    for (let iter = 0; iter < maxIter; iter++) {
        let maxD = 0;
        for (let c = 0; c < nUnknown; c++) {
            const i = cellsIdx[c];
            const m = cellsMask[c];
            let s = 0;
            let n = 0;
            if (m === 15) {
                s = v[i - 1] + v[i + 1] + v[i - w] + v[i + w];
                n = 4;
            } else {
                if (m & 1) { s += v[i - 1]; n += 1; }
                if (m & 2) { s += v[i + 1]; n += 1; }
                if (m & 4) { s += v[i - w]; n += 1; }
                if (m & 8) { s += v[i + w]; n += 1; }
                if (n === 0) continue;
            }
            const d = omega * (s / n - v[i]);
            v[i] += d;
            const ad = d < 0 ? -d : d;
            if (ad > maxD) maxD = ad;
        }
        if (maxD < TOL) break;
    }
}

function solveRec(w, h, unknown, v, depth) {
    let nUnknown = 0;
    let knownSum = 0;
    let nKnown = 0;
    const total = w * h;
    for (let i = 0; i < total; i++) {
        if (unknown[i]) {
            nUnknown++;
        } else {
            knownSum += v[i];
            nKnown++;
        }
    }
    if (nUnknown === 0 || nKnown === 0) return;

    if (w >= 8 && h >= 8 && nUnknown > 64 && depth < 16) {
        const cw = (w + 1) >> 1;
        const ch = (h + 1) >> 1;
        const cu = new Uint8Array(cw * ch);
        cu.fill(1);
        const cv = new Float32Array(cw * ch);

        for (let cy = 0; cy < ch; cy++) {
            const y0 = cy * 2;
            const y1 = y0 + 1 < h ? y0 + 1 : -1;
            for (let cx = 0; cx < cw; cx++) {
                const x0 = cx * 2;
                const x1 = x0 + 1 < w ? x0 + 1 : -1;
                let s = 0;
                let n = 0;

                let idx = y0 * w + x0;
                if (!unknown[idx]) { s += v[idx]; n++; }
                if (x1 !== -1) {
                    idx = y0 * w + x1;
                    if (!unknown[idx]) { s += v[idx]; n++; }
                }
                if (y1 !== -1) {
                    idx = y1 * w + x0;
                    if (!unknown[idx]) { s += v[idx]; n++; }
                    if (x1 !== -1) {
                        idx = y1 * w + x1;
                        if (!unknown[idx]) { s += v[idx]; n++; }
                    }
                }
                if (n > 0) {
                    const ci = cy * cw + cx;
                    cu[ci] = 0;
                    cv[ci] = s / n;
                }
            }
        }

        solveRec(cw, ch, cu, cv, depth + 1);

        const maxCy = ch - 1;
        const maxCx = cw - 1;
        for (let y = 0; y < h; y++) {
            let fy = (y + 0.5) * 0.5 - 0.5;
            if (fy < 0) fy = 0;
            else if (fy > maxCy) fy = maxCy;
            const y0 = Math.floor(fy);
            const y1 = y0 + 1 < ch ? y0 + 1 : maxCy;
            const ty = fy - y0;
            const row = y * w;
            const cRow0 = y0 * cw;
            const cRow1 = y1 * cw;

            for (let x = 0; x < w; x++) {
                const idx = row + x;
                if (!unknown[idx]) continue;
                let fx = (x + 0.5) * 0.5 - 0.5;
                if (fx < 0) fx = 0;
                else if (fx > maxCx) fx = maxCx;
                const x0 = Math.floor(fx);
                const x1 = x0 + 1 < cw ? x0 + 1 : maxCx;
                const tx = fx - x0;

                const a = cv[cRow0 + x0] + (cv[cRow0 + x1] - cv[cRow0 + x0]) * tx;
                const b = cv[cRow1 + x0] + (cv[cRow1 + x1] - cv[cRow1 + x0]) * tx;
                v[idx] = a + (b - a) * ty;
            }
        }

        sor(w, h, unknown, v, FINE_ITERS, FINE_OMEGA);
    } else {
        const mean = knownSum / nKnown;
        for (let i = 0; i < total; i++) {
            if (unknown[i]) v[i] = mean;
        }
        sor(w, h, unknown, v, 2000, 1.85);
    }
}

/**
 * Solve Laplace equation Δv = 0 on `unknown` pixels in-place using Dirichlet boundary values.
 * @param {number} w
 * @param {number} h
 * @param {Uint8Array} unknown 0/1 mask of length w * h
 * @param {Float32Array} v plane of length w * h (modified in-place)
 */
export function solveMembrane(w, h, unknown, v) {
    if (unknown.length !== w * h || v.length !== w * h) return;
    solveRec(w, h, unknown, v, 0);
}

/**
 * Smooth harmonic interpolation of `hole` pixels over an interleaved RGB float buffer.
 * @param {number} w
 * @param {number} h
 * @param {Float32Array} imgRgb length w * h * 3
 * @param {Uint8Array} hole 0/1 mask of length w * h
 * @returns {Float32Array}
 */
export function membraneFill(w, h, imgRgb, hole) {
    const n = w * h;
    const out = new Float32Array(n * 3);
    const plane = new Float32Array(n);

    for (let c = 0; c < 3; c++) {
        for (let i = 0; i < n; i++) {
            plane[i] = hole[i] ? 0 : imgRgb[i * 3 + c];
        }
        solveMembrane(w, h, hole, plane);
        for (let i = 0; i < n; i++) {
            out[i * 3 + c] = plane[i];
        }
    }
    return out;
}
