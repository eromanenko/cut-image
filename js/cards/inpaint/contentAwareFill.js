// ============================================================
// Content-Aware Fill — ported from PhotoCraft (MIT / Apache-2.0)
// Multi-scale Wexler-Shechtman-Irani EM pyramid + PatchMatch +
// Image Melding color adaptation + Onion-peel & Poisson fallback.
// Specialized for 3-channel normalized RGB Float32Array buffers.
// ============================================================

import { edt } from './morphology.js';
import { membraneFill } from './poisson.js';

export const PX_VOID = 0;
export const PX_KNOWN = 1;
export const PX_SOURCE = 2;
export const PX_HOLE = 3;

const THIN_RATIO = 4;
const PEEL_BUDGET = 1 << 23;
const SOURCE_MOMENTS_MAX = 1 << 18;
const FLAT = 0.02;
const FLAT_SQ = FLAT * FLAT;
const BAND_ROWS = 16;

/**
 * Color adaptation presets matching PhotoCraft / Photoshop.
 * @param {'none'|'default'|'high'|'veryHigh'} level
 */
export function colorLevel(level) {
    switch (level) {
        case 'none':
            return { gainLo: 1, gainHi: 1, bias: 0, isNone: true };
        case 'high':
            return { gainLo: 0.8, gainHi: 1.25, bias: 0.08, isNone: false };
        case 'veryHigh':
            return { gainLo: 0.67, gainHi: 1.5, bias: 0.14, isNone: false };
        default:
            return { gainLo: 0.9, gainHi: 1.1, bias: 0.04, isNone: false };
    }
}

function createRng(seed) {
    let a = (seed >>> 0) || 1;
    return function next() {
        a = (a + 0x6D2B79F5) | 0;
        let t = Math.imul(a ^ (a >>> 15), 1 | a);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return (t ^ (t >>> 14)) >>> 0;
    };
}

function holeBounds(w, h, px) {
    let x0 = w, y0 = h, x1 = 0, y1 = 0;
    for (let y = 0; y < h; y++) {
        const row = y * w;
        let first = -1;
        let last = -1;
        for (let x = 0; x < w; x++) {
            if (px[row + x] === PX_HOLE) {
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
    return { x0, y0, x1, y1 };
}

function growBounds(b, r, w, h) {
    return {
        x0: b.x0 > r ? b.x0 - r : 0,
        y0: b.y0 > r ? b.y0 - r : 0,
        x1: b.x1 + r < w ? b.x1 + r : w,
        y1: b.y1 + r < h ? b.y1 + r : h,
    };
}

function halfBounds(b) {
    return {
        x0: b.x0 >> 1,
        y0: b.y0 >> 1,
        x1: (b.x1 + 1) >> 1,
        y1: (b.y1 + 1) >> 1,
    };
}

function holeThickness(w, hb, px) {
    const bw = hb.x1 - hb.x0;
    const bh = hb.y1 - hb.y0;
    const gw = bw + 2;
    const gh = bh + 2;
    const outside = new Uint8Array(gw * gh);
    for (let gy = 0; gy < gh; gy++) {
        const gRow = gy * gw;
        if (gy === 0 || gy > bh) {
            outside.fill(1, gRow, gRow + gw);
            continue;
        }
        const pRow = (hb.y0 + gy - 1) * w + hb.x0 - 1;
        for (let gx = 0; gx < gw; gx++) {
            if (gx === 0 || gx > bw || px[pRow + gx] !== PX_HOLE) {
                outside[gRow + gx] = 1;
            }
        }
    }
    const dist = edt(outside, gw, gh);
    let deepest = 0;
    for (let i = 0; i < dist.length; i++) {
        if (dist[i] > deepest) deepest = dist[i];
    }
    return Math.ceil(2 * deepest);
}

function downsample(l) {
    const lw = l.w, lh = l.h;
    const limg = l.img, lpx = l.px;
    const w = (lw + 1) >> 1;
    const h = (lh + 1) >> 1;
    const img = new Float32Array(w * h * 3);
    const px = new Uint8Array(w * h);

    for (let y = 0; y < h; y++) {
        const sy0 = y * 2;
        const sy1 = sy0 + 1 < lh ? sy0 + 1 : -1;
        const dstPxRow = y * w;
        for (let x = 0; x < w; x++) {
            const sx0 = x * 2;
            const sx1 = sx0 + 1 < lw ? sx0 + 1 : -1;
            let hole = false;
            let allSource = true;
            let any = false;
            let r = 0, g = 0, b = 0, n = 0;

            const coords = [
                sy0 * lw + sx0,
                sx1 !== -1 ? sy0 * lw + sx1 : -1,
                sy1 !== -1 ? sy1 * lw + sx0 : -1,
                sy1 !== -1 && sx1 !== -1 ? sy1 * lw + sx1 : -1,
            ];
            for (let q = 0; q < 4; q++) {
                const si = coords[q];
                if (si === -1) continue;
                const k = lpx[si];
                if (k === PX_HOLE) {
                    hole = true;
                } else if (k === PX_VOID) {
                    allSource = false;
                } else {
                    any = true;
                    if (k !== PX_SOURCE) allSource = false;
                    const s3 = si * 3;
                    r += limg[s3];
                    g += limg[s3 + 1];
                    b += limg[s3 + 2];
                    n += 1;
                }
            }
            const di = dstPxRow + x;
            if (n > 0) {
                const d3 = di * 3;
                const inv = 1 / n;
                img[d3] = r * inv;
                img[d3 + 1] = g * inv;
                img[d3 + 2] = b * inv;
            }
            px[di] = hole ? PX_HOLE : !any ? PX_VOID : allSource ? PX_SOURCE : PX_KNOWN;
        }
    }
    return { w, h, img, px };
}

function buildPyramid(w, h, img, px, hb0, psz) {
    const thickness = holeThickness(w, hb0, px);
    const levels = [{ w, h, img, px }];
    const boxes = [hb0];
    let ext = Math.max(hb0.x1 - hb0.x0, hb0.y1 - hb0.y0);
    const thin = thickness * THIN_RATIO <= ext;
    if (thin) ext = thickness;
    const exts = [ext];

    while (true) {
        const l = levels[levels.length - 1];
        if (ext <= (thin ? 2 * psz : 4 * psz) || (l.w >> 1) < 3 * psz || (l.h >> 1) < 3 * psz) {
            break;
        }
        levels.push(downsample(l));
        boxes.push(halfBounds(boxes[boxes.length - 1]));
        ext = (ext + 1) >> 1;
        exts.push(ext);
    }

    return { levels, boxes, exts, thin };
}

function validSources(w, h, r, px) {
    const side = 2 * r + 1;
    const valid = new Uint8Array(w * h);
    if (w < side || h < side) {
        return { valid, sx: new Int32Array(0), sy: new Int32Array(0), count: 0 };
    }

    const run = new Uint8Array(w * h);
    for (let y = 0; y < h; y++) {
        const row = y * w;
        let count = 0;
        for (let x = 0; x < side; x++) {
            if (px[row + x] === PX_SOURCE) count++;
        }
        run[row + r] = count === side ? 1 : 0;
        for (let x = r + 1; x < w - r; x++) {
            if (px[row + x + r] === PX_SOURCE) count++;
            if (px[row + x - r - 1] === PX_SOURCE) count--;
            run[row + x] = count === side ? 1 : 0;
        }
    }

    const stack = new Int32Array(w);
    let total = 0;
    for (let y = 0; y < h; y++) {
        const row = y * w;
        const dstRow = (y - r) * w;
        for (let x = r; x < w - r; x++) {
            const s = run[row + x] ? stack[x] + 1 : 0;
            stack[x] = s;
            if (y >= 2 * r && s >= side) {
                valid[dstRow + x] = 1;
                total++;
            }
        }
    }

    const sx = new Int32Array(total);
    const sy = new Int32Array(total);
    let k = 0;
    for (let y = r; y < h - r; y++) {
        const row = y * w;
        for (let x = r; x < w - r; x++) {
            if (valid[row + x]) {
                sx[k] = x;
                sy[k] = y;
                k++;
            }
        }
    }

    return { valid, sx, sy, count: total };
}

function targetsAround(w, r, px, hb, tb) {
    const bw = hb.x1 - hb.x0;
    const bh = hb.y1 - hb.y0;
    const bw1 = bw + 1;
    const sat = new Uint32Array(bw1 * (bh + 1));

    for (let y = 0; y < bh; y++) {
        let rowSum = 0;
        const pRow = (hb.y0 + y) * w + hb.x0;
        const sRow = (y + 1) * bw1;
        const prevRow = y * bw1;
        for (let x = 0; x < bw; x++) {
            if (px[pRow + x] === PX_HOLE) rowSum++;
            sat[sRow + x + 1] = sat[prevRow + x + 1] + rowSum;
        }
    }

    const tw = tb.x1 - tb.x0;
    const th = tb.y1 - tb.y0;
    const targets = new Uint8Array(tw * th);
    const ox = hb.x0;
    const oy = hb.y0;

    for (let y = tb.y0; y < tb.y1; y++) {
        const wy0 = y - r - oy;
        const wy1 = y + r + 1 - oy;
        const cy0 = wy0 < 0 ? 0 : wy0 > bh ? bh : wy0;
        const cy1 = wy1 < 0 ? 0 : wy1 > bh ? bh : wy1;
        if (cy1 <= cy0) continue;
        const tRow = (y - tb.y0) * tw;
        for (let x = tb.x0; x < tb.x1; x++) {
            const wx0 = x - r - ox;
            const wx1 = x + r + 1 - ox;
            const cx0 = wx0 < 0 ? 0 : wx0 > bw ? bw : wx0;
            const cx1 = wx1 < 0 ? 0 : wx1 > bw ? bw : wx1;
            if (cx1 > cx0) {
                const cnt = sat[cy1 * bw1 + cx1] + sat[cy0 * bw1 + cx0] - sat[cy0 * bw1 + cx1] - sat[cy1 * bw1 + cx0];
                if (cnt > 0) targets[tRow + (x - tb.x0)] = 1;
            }
        }
    }
    return targets;
}

function countHoles(w, px, hb) {
    let n = 0;
    for (let y = hb.y0; y < hb.y1; y++) {
        const row = y * w;
        for (let x = hb.x0; x < hb.x1; x++) {
            if (px[row + x] === PX_HOLE) n++;
        }
    }
    return n;
}

function fillHoleWithMembrane(img, px, w, h, r, thin) {
    const total = w * h;
    let unknown;
    if (thin) {
        const hole = new Uint8Array(total);
        for (let i = 0; i < total; i++) hole[i] = px[i] === PX_HOLE ? 1 : 0;
        const dist = edt(hole, w, h);
        unknown = new Uint8Array(total);
        for (let i = 0; i < total; i++) {
            unknown[i] = (px[i] === PX_HOLE || px[i] === PX_VOID || dist[i] <= r) ? 1 : 0;
        }
    } else {
        unknown = new Uint8Array(total);
        for (let i = 0; i < total; i++) {
            unknown[i] = (px[i] === PX_HOLE || px[i] === PX_VOID) ? 1 : 0;
        }
    }
    const m = membraneFill(w, h, img, unknown);
    for (let i = 0; i < total; i++) {
        if (px[i] === PX_HOLE) {
            const p = i * 3;
            img[p] = m[p];
            img[p + 1] = m[p + 1];
            img[p + 2] = m[p + 2];
        }
    }
}

function onionPeel(w, h, r, img, px, hb, sourcesX, sourcesY, nSources) {
    const total = w * h;
    const known = new Uint8Array(total);
    for (let i = 0; i < total; i++) {
        known[i] = (px[i] === PX_KNOWN || px[i] === PX_SOURCE) ? 1 : 0;
    }

    const srcIdx = new Int32Array(total);
    srcIdx.fill(-1);
    for (let j = 0; j < nSources; j++) {
        srcIdx[sourcesY[j] * w + sourcesX[j]] = j;
    }

    const took = new Int32Array(total);
    took.fill(-1);

    const side = 2 * r + 1;
    const maxPatch = side * side;
    const offs = new Int32Array(maxPatch);
    const tv = new Float32Array(maxPatch * 3);

    const hbArea = (hb.x1 - hb.x0) * (hb.y1 - hb.y0);
    const front = new Int32Array(hbArea);
    const valsRgb = new Float32Array(hbArea * 3);
    const valsJ = new Int32Array(hbArea);

    const nbDx = [-1, 0, 1, -1, 1, -1, 0, 1];
    const nbDy = [-1, -1, -1, 0, 0, 1, 1, 1];

    while (true) {
        let frontLen = 0;
        for (let y = hb.y0; y < hb.y1; y++) {
            const row = y * w;
            for (let x = hb.x0; x < hb.x1; x++) {
                const i = row + x;
                if (known[i] || px[i] !== PX_HOLE) continue;
                let edge = false;
                for (let n = 0; n < 8; n++) {
                    const nx = x + nbDx[n];
                    const ny = y + nbDy[n];
                    if (nx >= 0 && ny >= 0 && nx < w && ny < h && known[ny * w + nx]) {
                        edge = true;
                        break;
                    }
                }
                if (edge) front[frontLen++] = i;
            }
        }
        if (frontLen === 0) break;

        for (let fi = 0; fi < frontLen; fi++) {
            const i = front[fi];
            const x = i % w;
            const y = (i - x) / w;

            let nOffs = 0;
            for (let dy = -r; dy <= r; dy++) {
                const ty = y + dy;
                if (ty < 0 || ty >= h) continue;
                const tRow = ty * w;
                const dOff = dy * w;
                for (let dx = -r; dx <= r; dx++) {
                    const tx = x + dx;
                    if (tx < 0 || tx >= w || !known[tRow + tx]) continue;
                    offs[nOffs] = dOff + dx;
                    const ti = (tRow + tx) * 3;
                    const t3 = nOffs * 3;
                    tv[t3] = img[ti];
                    tv[t3 + 1] = img[ti + 1];
                    tv[t3 + 2] = img[ti + 2];
                    nOffs++;
                }
            }

            let bestV = Infinity;
            let bestJ = -1;
            let limit = Infinity;

            if (nOffs > 0) {
                const invN = 1 / nOffs;
                const evalCandidate = (j) => {
                    const base = sourcesY[j] * w + sourcesX[j];
                    let e = 0;
                    for (let k = 0; k < nOffs; k++) {
                        const si = (base + offs[k]) * 3;
                        const k3 = k * 3;
                        const d0 = tv[k3] - img[si];
                        const d1 = tv[k3 + 1] - img[si + 1];
                        const d2 = tv[k3 + 2] - img[si + 2];
                        e += d0 * d0 + d1 * d1 + d2 * d2;
                        if (e > limit) return;
                    }
                    const v = e * invN;
                    if (v < bestV || (v === bestV && j < bestJ)) {
                        bestV = v;
                        bestJ = j;
                        limit = v * nOffs * 1.000001 + 1e-12;
                    }
                };

                // Try neighbor-propagated source centers first
                for (let n = 0; n < 8; n++) {
                    const qx = x + nbDx[n];
                    const qy = y + nbDy[n];
                    if (qx < 0 || qy < 0 || qx >= w || qy >= h) continue;
                    const tj = took[qy * w + qx];
                    if (tj === -1) continue;
                    const cx = sourcesX[tj] - nbDx[n];
                    const cy = sourcesY[tj] - nbDy[n];
                    if (cx >= 0 && cy >= 0 && cx < w && cy < h) {
                        const sj = srcIdx[cy * w + cx];
                        if (sj !== -1) evalCandidate(sj);
                    }
                }
                if (bestJ === -1) {
                    for (let j = 0; j < nSources; j += 16) {
                        evalCandidate(j);
                    }
                }
                for (let j = 0; j < nSources; j++) {
                    evalCandidate(j);
                }
            }

            const f3 = fi * 3;
            if (bestJ !== -1) {
                const si = (sourcesY[bestJ] * w + sourcesX[bestJ]) * 3;
                valsRgb[f3] = img[si];
                valsRgb[f3 + 1] = img[si + 1];
                valsRgb[f3 + 2] = img[si + 2];
                valsJ[fi] = bestJ;
            } else {
                valsRgb[f3] = img[0];
                valsRgb[f3 + 1] = img[1];
                valsRgb[f3 + 2] = img[2];
                valsJ[fi] = -1;
            }
        }

        for (let fi = 0; fi < frontLen; fi++) {
            const i = front[fi];
            const i3 = i * 3;
            const f3 = fi * 3;
            img[i3] = valsRgb[f3];
            img[i3 + 1] = valsRgb[f3 + 1];
            img[i3 + 2] = valsRgb[f3 + 2];
            known[i] = 1;
            took[i] = valsJ[fi];
        }
    }
}

function fitChannel(gainLo, gainHi, bias, n, st, stt, ss, sss, outGB, outIdx) {
    const invN = 1 / n;
    const mt = st * invN;
    const ms = ss * invN;
    const vt = Math.max(0, stt * invN - mt * mt);
    const vs = Math.max(0, sss * invN - ms * ms);
    let g = vs > 1e-10 ? Math.sqrt(vt / vs) : 1.0;
    let lo = gainLo;
    let hi = gainHi;
    if ((vt > vs ? vt : vs) < FLAT_SQ && Math.abs(mt - ms) <= bias && ms > 1e-6) {
        const glo = (mt - bias) / ms;
        const ghi = (mt + bias) / ms;
        const mlo = glo > lo ? glo : lo;
        const mhi = ghi < hi ? ghi : hi;
        if (mlo <= mhi) {
            lo = mlo;
            hi = mhi;
        }
    }
    if (g < lo) g = lo;
    else if (g > hi) g = hi;
    let b = mt - g * ms;
    if (b < -bias) b = -bias;
    else if (b > bias) b = bias;
    outGB[outIdx] = g;
    outGB[outIdx + 1] = b;
}

function adaptedChannelErr(gainLo, gainHi, bias, n, st, stt, ss, sss, sts) {
    const invN = 1 / n;
    const mt = st * invN;
    const ms = ss * invN;
    const vt = Math.max(0, stt * invN - mt * mt);
    const vs = Math.max(0, sss * invN - ms * ms);
    let g = vs > 1e-10 ? Math.sqrt(vt / vs) : 1.0;
    let lo = gainLo;
    let hi = gainHi;
    if ((vt > vs ? vt : vs) < FLAT_SQ && Math.abs(mt - ms) <= bias && ms > 1e-6) {
        const glo = (mt - bias) / ms;
        const ghi = (mt + bias) / ms;
        const mlo = glo > lo ? glo : lo;
        const mhi = ghi < hi ? ghi : hi;
        if (mlo <= mhi) {
            lo = mlo;
            hi = mhi;
        }
    }
    if (g < lo) g = lo;
    else if (g > hi) g = hi;
    let b = mt - g * ms;
    if (b < -bias) b = -bias;
    else if (b > bias) b = bias;
    return stt + g * g * sss + n * b * b - 2 * g * sts - 2 * b * st + 2 * g * b * ss;
}

class Solver {
    constructor(w, h, r, img, px, valid, targets, holeBox, tbox, adapt) {
        this.w = w;
        this.h = h;
        this.r = r;
        this.img = img;
        this.px = px;
        this.valid = valid;
        this.targets = targets;
        this.holeBox = holeBox;
        this.tbox = tbox;
        this.adapt = adapt;

        this.tw = tbox.x1 - tbox.x0;
        this.th = tbox.y1 - tbox.y0;
        this.tbArea = this.tw * this.th;
        this.side = 2 * r + 1;
        this.fullArea = this.side * this.side;
        this.fullSamples = this.fullArea * 3;

        this.full = new Uint8Array(this.tbArea);
        this.tmom = null;
        this.smom = null;

        // Scratch buffers to avoid per-call allocations
        this._moments = new Float32Array(15);
        this._gb = new Float32Array(6);
    }

    isValid(x, y) {
        return x >= 0 && y >= 0 && x < this.w && y < this.h && this.valid[y * this.w + x] !== 0;
    }

    prepare(keepSourceMoments) {
        const { w, h, r, tbox, tw, th, side, px, valid, img } = this;
        for (let ty = 0; ty < th; ty++) {
            const y = tbox.y0 + ty;
            if (y < r || y + r >= h) continue;
            const fRow = ty * tw;
            for (let tx = 0; tx < tw; tx++) {
                const x = tbox.x0 + tx;
                if (x < r || x + r >= w) continue;
                let ok = 1;
                for (let yy = y - r; yy <= y + r; yy++) {
                    const pRow = yy * w + x - r;
                    for (let xx = 0; xx < side; xx++) {
                        if (px[pRow + xx] === PX_VOID) {
                            ok = 0;
                            break;
                        }
                    }
                    if (!ok) break;
                }
                this.full[fRow + tx] = ok;
            }
        }

        if (this.adapt.isNone) return;
        this.tmom = new Float32Array(this.tbArea * 6);
        if (!keepSourceMoments) return;

        const smom = new Float32Array(w * h * 6);
        for (let y = r; y < h - r; y++) {
            const row = y * w;
            for (let x = r; x < w - r; x++) {
                const idx = row + x;
                if (!valid[idx]) continue;
                let s0 = 0, ss0 = 0, s1 = 0, ss1 = 0, s2 = 0, ss2 = 0;
                for (let py = y - r; py <= y + r; py++) {
                    let p3 = (py * w + x - r) * 3;
                    for (let xx = 0; xx < side; xx++, p3 += 3) {
                        const c0 = img[p3], c1 = img[p3 + 1], c2 = img[p3 + 2];
                        s0 += c0; ss0 += c0 * c0;
                        s1 += c1; ss1 += c1 * c1;
                        s2 += c2; ss2 += c2 * c2;
                    }
                }
                const o = idx * 6;
                smom[o] = s0; smom[o + 1] = ss0;
                smom[o + 2] = s1; smom[o + 3] = ss1;
                smom[o + 4] = s2; smom[o + 5] = ss2;
            }
        }
        this.smom = smom;
    }

    dist(tx, ty, k, sx, sy, cutoff) {
        const isFull = this.full[k] !== 0;
        if (!this.adapt.isNone) {
            return isFull
                ? this.distAdaptedFull(k, tx, ty, sx, sy)
                : this.distAdapted(tx, ty, sx, sy);
        }
        return isFull
            ? this.distFull(tx, ty, sx, sy, cutoff)
            : this.distClipped(tx, ty, sx, sy, cutoff);
    }

    distFull(tx, ty, sx, sy, cutoff) {
        const { w, r, side, img, fullSamples } = this;
        const limit = cutoff * fullSamples;
        let sum = 0;
        const tCol = tx - r;
        const sCol = sx - r;
        for (let dy = -r; dy <= r; dy++) {
            let ti = ((ty + dy) * w + tCol) * 3;
            let si = ((sy + dy) * w + sCol) * 3;
            for (let xx = 0; xx < side; xx++, ti += 3, si += 3) {
                const d0 = img[ti] - img[si];
                const d1 = img[ti + 1] - img[si + 1];
                const d2 = img[ti + 2] - img[si + 2];
                sum += d0 * d0 + d1 * d1 + d2 * d2;
                if (sum > limit) return Infinity;
            }
        }
        return sum / fullSamples;
    }

    distClipped(tx, ty, sx, sy, cutoff) {
        const { w, h, r, px, img, fullSamples } = this;
        const limit = cutoff * fullSamples;
        let sum = 0;
        let n = 0;
        for (let dy = -r; dy <= r; dy++) {
            const py = ty + dy;
            if (py < 0 || py >= h) continue;
            const qy = sy + dy;
            const pRow = py * w;
            const qRow = qy * w;
            for (let dx = -r; dx <= r; dx++) {
                const pxX = tx + dx;
                if (pxX < 0 || pxX >= w || px[pRow + pxX] === PX_VOID) continue;
                const ti = (pRow + pxX) * 3;
                const si = (qRow + sx + dx) * 3;
                const d0 = img[ti] - img[si];
                const d1 = img[ti + 1] - img[si + 1];
                const d2 = img[ti + 2] - img[si + 2];
                sum += d0 * d0 + d1 * d1 + d2 * d2;
                n += 3;
            }
            if (sum > limit) return Infinity;
        }
        return n === 0 ? Infinity : sum / n;
    }

    moments(tx, ty, sx, sy) {
        const { w, h, r, px, img, _moments: m } = this;
        m.fill(0);
        let n = 0;
        for (let dy = -r; dy <= r; dy++) {
            const py = ty + dy;
            if (py < 0 || py >= h) continue;
            const qy = sy + dy;
            const pRow = py * w;
            const qRow = qy * w;
            for (let dx = -r; dx <= r; dx++) {
                const pxX = tx + dx;
                if (pxX < 0 || pxX >= w || px[pRow + pxX] === PX_VOID) continue;
                const ti = (pRow + pxX) * 3;
                const si = (qRow + sx + dx) * 3;

                const a0 = img[ti], b0 = img[si];
                m[0] += a0; m[1] += a0 * a0; m[2] += b0; m[3] += b0 * b0; m[4] += a0 * b0;

                const a1 = img[ti + 1], b1 = img[si + 1];
                m[5] += a1; m[6] += a1 * a1; m[7] += b1; m[8] += b1 * b1; m[9] += a1 * b1;

                const a2 = img[ti + 2], b2 = img[si + 2];
                m[10] += a2; m[11] += a2 * a2; m[12] += b2; m[13] += b2 * b2; m[14] += a2 * b2;

                n++;
            }
        }
        return n;
    }

    momentsFull(k, tx, ty, sx, sy) {
        const { w, r, side, img, tmom, smom, _moments: m } = this;
        const tmOff = k * 6;
        const tCol = tx - r;
        const sCol = sx - r;

        let s0 = 0, ss0 = 0, ts0 = 0;
        let s1 = 0, ss1 = 0, ts1 = 0;
        let s2 = 0, ss2 = 0, ts2 = 0;

        if (smom) {
            for (let dy = -r; dy <= r; dy++) {
                let ti = ((ty + dy) * w + tCol) * 3;
                let si = ((sy + dy) * w + sCol) * 3;
                for (let xx = 0; xx < side; xx++, ti += 3, si += 3) {
                    ts0 += img[ti] * img[si];
                    ts1 += img[ti + 1] * img[si + 1];
                    ts2 += img[ti + 2] * img[si + 2];
                }
            }
            const smOff = (sy * w + sx) * 6;
            s0 = smom[smOff]; ss0 = smom[smOff + 1];
            s1 = smom[smOff + 2]; ss1 = smom[smOff + 3];
            s2 = smom[smOff + 4]; ss2 = smom[smOff + 5];
        } else {
            for (let dy = -r; dy <= r; dy++) {
                let ti = ((ty + dy) * w + tCol) * 3;
                let si = ((sy + dy) * w + sCol) * 3;
                for (let xx = 0; xx < side; xx++, ti += 3, si += 3) {
                    const b0 = img[si], b1 = img[si + 1], b2 = img[si + 2];
                    s0 += b0; ss0 += b0 * b0; ts0 += img[ti] * b0;
                    s1 += b1; ss1 += b1 * b1; ts1 += img[ti + 1] * b1;
                    s2 += b2; ss2 += b2 * b2; ts2 += img[ti + 2] * b2;
                }
            }
        }

        m[0] = tmom[tmOff]; m[1] = tmom[tmOff + 1]; m[2] = s0; m[3] = ss0; m[4] = ts0;
        m[5] = tmom[tmOff + 2]; m[6] = tmom[tmOff + 3]; m[7] = s1; m[8] = ss1; m[9] = ts1;
        m[10] = tmom[tmOff + 4]; m[11] = tmom[tmOff + 5]; m[12] = s2; m[13] = ss2; m[14] = ts2;
    }

    distAdapted(tx, ty, sx, sy) {
        const n = this.moments(tx, ty, sx, sy);
        if (n === 0) return Infinity;
        const { gainLo, gainHi, bias } = this.adapt;
        const m = this._moments;
        const sum =
            adaptedChannelErr(gainLo, gainHi, bias, n, m[0], m[1], m[2], m[3], m[4]) +
            adaptedChannelErr(gainLo, gainHi, bias, n, m[5], m[6], m[7], m[8], m[9]) +
            adaptedChannelErr(gainLo, gainHi, bias, n, m[10], m[11], m[12], m[13], m[14]);
        return (sum > 0 ? sum : 0) / (n * 3);
    }

    distAdaptedFull(k, tx, ty, sx, sy) {
        this.momentsFull(k, tx, ty, sx, sy);
        const n = this.fullArea;
        const { gainLo, gainHi, bias } = this.adapt;
        const m = this._moments;
        const sum =
            adaptedChannelErr(gainLo, gainHi, bias, n, m[0], m[1], m[2], m[3], m[4]) +
            adaptedChannelErr(gainLo, gainHi, bias, n, m[5], m[6], m[7], m[8], m[9]) +
            adaptedChannelErr(gainLo, gainHi, bias, n, m[10], m[11], m[12], m[13], m[14]);
        return (sum > 0 ? sum : 0) / (n * 3);
    }

    computeCosts(nnfX, nnfY, cost) {
        const { w, r, side, tbox, tw, th, img, full, targets, tmom } = this;
        if (!this.adapt.isNone && tmom) {
            for (let ty = 0; ty < th; ty++) {
                const y = tbox.y0 + ty;
                const fRow = ty * tw;
                for (let tx = 0; tx < tw; tx++) {
                    const k = fRow + tx;
                    if (!full[k]) continue;
                    const x = tbox.x0 + tx;
                    let s0 = 0, ss0 = 0, s1 = 0, ss1 = 0, s2 = 0, ss2 = 0;
                    for (let py = y - r; py <= y + r; py++) {
                        let p3 = (py * w + x - r) * 3;
                        for (let xx = 0; xx < side; xx++, p3 += 3) {
                            const c0 = img[p3], c1 = img[p3 + 1], c2 = img[p3 + 2];
                            s0 += c0; ss0 += c0 * c0;
                            s1 += c1; ss1 += c1 * c1;
                            s2 += c2; ss2 += c2 * c2;
                        }
                    }
                    const o = k * 6;
                    tmom[o] = s0; tmom[o + 1] = ss0;
                    tmom[o + 2] = s1; tmom[o + 3] = ss1;
                    tmom[o + 4] = s2; tmom[o + 5] = ss2;
                }
            }
        }

        for (let ty = 0; ty < th; ty++) {
            const y = tbox.y0 + ty;
            const row = ty * tw;
            for (let tx = 0; tx < tw; tx++) {
                const k = row + tx;
                if (targets[k]) {
                    cost[k] = this.dist(tbox.x0 + tx, y, k, nnfX[k], nnfY[k], Infinity);
                }
            }
        }
    }

    patchmatch(nnfX, nnfY, cost, pass, seed, searchRadius) {
        const { tbox, tw, th, targets } = this;
        if (tw === 0 || th === 0) return;

        const reverse = (pass & 1) === 1;
        const step = reverse ? -1 : 1;

        for (let y = tbox.y0; y < tbox.y1; y += BAND_ROWS) {
            const bi = Math.floor(y / BAND_ROWS);
            const end = Math.min(y + BAND_ROWS, tbox.y1);
            const rows = end - y;
            const bandSeed = (seed ^ Math.imul(bi, 0x4F6CDD1D) ^ ((pass & 0xff) << 20)) >>> 0;
            const rng = createRng(bandSeed);

            for (let ry = 0; ry < rows; ry++) {
                const ly = reverse ? rows - 1 - ry : ry;
                const cy = y + ly;
                const kRow = (cy - tbox.y0) * tw;

                for (let rx = 0; rx < tw; rx++) {
                    const lx = reverse ? tw - 1 - rx : rx;
                    const k = kRow + lx;
                    if (!targets[k]) continue;

                    const tCoordX = tbox.x0 + lx;
                    let bestX = nnfX[k];
                    let bestY = nnfY[k];
                    let bc = cost[k];

                    // Left propagation
                    const nx = lx - step;
                    if (nx >= 0 && nx < tw) {
                        const lk = kRow + nx;
                        const cx = nnfX[lk] + step;
                        const qy = nnfY[lk];
                        if (this.isValid(cx, qy) && (cx !== bestX || qy !== bestY)) {
                            const d = this.dist(tCoordX, cy, k, cx, qy, bc);
                            if (d < bc) {
                                bestX = cx;
                                bestY = qy;
                                bc = d;
                            }
                        }
                    }

                    // Up propagation within band
                    const nly = ly - step;
                    if (nly >= 0 && nly < rows) {
                        const uk = (y + nly - tbox.y0) * tw + lx;
                        const cx = nnfX[uk];
                        const qy = nnfY[uk] + step;
                        if (this.isValid(cx, qy) && (cx !== bestX || qy !== bestY)) {
                            const d = this.dist(tCoordX, cy, k, cx, qy, bc);
                            if (d < bc) {
                                bestX = cx;
                                bestY = qy;
                                bc = d;
                            }
                        }
                    }

                    // Exponentially shrinking random search
                    let rad = searchRadius;
                    while (rad >= 1) {
                        const span = 2 * rad + 1;
                        const rxOff = (rng() % span) - rad;
                        const ryOff = (rng() % span) - rad;
                        const cx = bestX + rxOff;
                        const qy = bestY + ryOff;
                        if (this.isValid(cx, qy) && (cx !== bestX || qy !== bestY)) {
                            const d = this.dist(tCoordX, cy, k, cx, qy, bc);
                            if (d < bc) {
                                bestX = cx;
                                bestY = qy;
                                bc = d;
                            }
                        }
                        rad >>= 1;
                    }

                    nnfX[k] = bestX;
                    nnfY[k] = bestY;
                    cost[k] = bc;
                }
            }
        }
    }

    vote(nnfX, nnfY, cost) {
        const { w, h, r, tbox, holeBox, tw, tbArea, targets, px, img } = this;
        let usedCount = 0;
        for (let k = 0; k < tbArea; k++) {
            if (targets[k] && Number.isFinite(cost[k])) usedCount++;
        }

        let sigma2 = 1.0;
        if (usedCount > 0) {
            const cs = new Float32Array(usedCount);
            let ci = 0;
            for (let k = 0; k < tbArea; k++) {
                if (targets[k] && Number.isFinite(cost[k])) cs[ci++] = cost[k];
            }
            cs.sort();
            const q = cs[Math.min(Math.floor(usedCount * 3 / 4), usedCount - 1)];
            sigma2 = q > 1e-6 ? q : 1e-6;
        }

        const wt = new Float32Array(tbArea);
        const srcPix = new Int32Array(tbArea);
        const inv2Sigma2 = -1 / (2 * sigma2);
        for (let k = 0; k < tbArea; k++) {
            if (targets[k] && Number.isFinite(cost[k])) {
                const wVal = Math.exp(cost[k] * inv2Sigma2);
                wt[k] = wVal > 1e-8 ? wVal : 1e-8;
                srcPix[k] = nnfY[k] * w + nnfX[k];
            }
        }

        const adapted = !this.adapt.isNone;
        let gb = null;
        if (adapted) {
            gb = new Float32Array(tbArea * 6);
            const { gainLo, gainHi, bias } = this.adapt;
            const m = this._moments;
            const th = this.th;
            for (let ty = 0; ty < th; ty++) {
                const y = tbox.y0 + ty;
                const row = ty * tw;
                for (let tx = 0; tx < tw; tx++) {
                    const k = row + tx;
                    if (wt[k] === 0) continue;
                    const x = tbox.x0 + tx;
                    let n;
                    if (this.full[k]) {
                        this.momentsFull(k, x, y, nnfX[k], nnfY[k]);
                        n = this.fullArea;
                    } else {
                        n = this.moments(x, y, nnfX[k], nnfY[k]);
                    }
                    const o = k * 6;
                    if (n === 0) {
                        gb[o] = 1; gb[o + 1] = 0;
                        gb[o + 2] = 1; gb[o + 3] = 0;
                        gb[o + 4] = 1; gb[o + 5] = 0;
                    } else {
                        fitChannel(gainLo, gainHi, bias, n, m[0], m[1], m[2], m[3], gb, o);
                        fitChannel(gainLo, gainHi, bias, n, m[5], m[6], m[7], m[8], gb, o + 2);
                        fitChannel(gainLo, gainHi, bias, n, m[10], m[11], m[12], m[13], gb, o + 4);
                    }
                }
            }
        }

        const hbw = holeBox.x1 - holeBox.x0;
        const hbh = holeBox.y1 - holeBox.y0;
        const out = new Float32Array(hbw * hbh * 3);
        const got = new Uint8Array(hbw * hbh);

        for (let yy = 0; yy < hbh; yy++) {
            const y = holeBox.y0 + yy;
            const tyStart = y > r ? y - r : 0;
            const tyEnd = y + r < h ? y + r : h - 1;
            const pRow = y * w;
            const oRow = yy * hbw;

            for (let xx = 0; xx < hbw; xx++) {
                const x = holeBox.x0 + xx;
                if (px[pRow + x] !== PX_HOLE) continue;

                const txStart = x > r ? x - r : 0;
                const txEnd = x + r < w ? x + r : w - 1;

                let acc0 = 0, acc1 = 0, acc2 = 0, wsum = 0;
                for (let ty = tyStart; ty <= tyEnd; ty++) {
                    const dy = ty - y;
                    const kRow = (ty - tbox.y0) * tw;
                    for (let tx = txStart; tx <= txEnd; tx++) {
                        const k = kRow + tx - tbox.x0;
                        const weight = wt[k];
                        if (weight === 0) continue;

                        const si = (srcPix[k] - dy * w - (tx - x)) * 3;
                        let s0 = img[si];
                        let s1 = img[si + 1];
                        let s2 = img[si + 2];
                        if (adapted) {
                            const gIdx = k * 6;
                            s0 = gb[gIdx] * s0 + gb[gIdx + 1];
                            s1 = gb[gIdx + 2] * s1 + gb[gIdx + 3];
                            s2 = gb[gIdx + 4] * s2 + gb[gIdx + 5];
                        }
                        acc0 += s0 * weight;
                        acc1 += s1 * weight;
                        acc2 += s2 * weight;
                        wsum += weight;
                    }
                }

                if (wsum > 0) {
                    const o3 = (oRow + xx) * 3;
                    const invW = 1 / wsum;
                    out[o3] = acc0 * invW;
                    out[o3 + 1] = acc1 * invW;
                    out[o3 + 2] = acc2 * invW;
                    got[oRow + xx] = 1;
                }
            }
        }

        for (let yy = 0; yy < hbh; yy++) {
            const y = holeBox.y0 + yy;
            const oRow = yy * hbw;
            const dRow = y * w + holeBox.x0;
            for (let xx = 0; xx < hbw; xx++) {
                if (got[oRow + xx]) {
                    const o3 = (oRow + xx) * 3;
                    const d3 = (dRow + xx) * 3;
                    img[d3] = out[o3];
                    img[d3 + 1] = out[o3 + 1];
                    img[d3 + 2] = out[o3 + 2];
                }
            }
        }
    }
}

function copyUpCoarser(img, px, w, hb, coarser) {
    const pw = coarser.w;
    const ph = coarser.h;
    const cimg = coarser.img;
    for (let y = hb.y0; y < hb.y1; y++) {
        const sy = Math.min(y >> 1, ph - 1);
        const row = y * w;
        const cRow = sy * pw;
        for (let x = hb.x0; x < hb.x1; x++) {
            const idx = row + x;
            if (px[idx] !== PX_HOLE) continue;
            const sx = Math.min(x >> 1, pw - 1);
            const s3 = (cRow + sx) * 3;
            const d3 = idx * 3;
            img[d3] = cimg[s3];
            img[d3 + 1] = cimg[s3 + 1];
            img[d3 + 2] = cimg[s3 + 2];
        }
    }
}

function seedMatches(solver, coarser, sx, sy, nSources, rng) {
    const tb = solver.tbox;
    const tw = solver.tw;
    const th = solver.th;
    const nnfX = new Int32Array(solver.tbArea);
    const nnfY = new Int32Array(solver.tbArea);
    let upsampled = false;

    for (let ty = 0; ty < th; ty++) {
        const y = tb.y0 + ty;
        const row = ty * tw;
        for (let tx = 0; tx < tw; tx++) {
            const k = row + tx;
            if (!solver.targets[k]) continue;
            const x = tb.x0 + tx;
            let matched = false;
            if (coarser && coarser.hasField) {
                const cx = Math.min(x >> 1, coarser.w - 1);
                const cy = Math.min(y >> 1, coarser.h - 1);
                const ctb = coarser.tbox;
                if (cx >= ctb.x0 && cx < ctb.x1 && cy >= ctb.y0 && cy < ctb.y1) {
                    const ck = (cy - ctb.y0) * (ctb.x1 - ctb.x0) + (cx - ctb.x0);
                    const csx = coarser.fieldX[ck];
                    const csy = coarser.fieldY[ck];
                    if (csx !== -0x80000000) {
                        const mx = x + 2 * (csx - cx);
                        const my = y + 2 * (csy - cy);
                        if (solver.isValid(mx, my)) {
                            nnfX[k] = mx;
                            nnfY[k] = my;
                            matched = true;
                            upsampled = true;
                        }
                    }
                }
            }
            if (!matched) {
                const idx = rng() % nSources;
                nnfX[k] = sx[idx];
                nnfY[k] = sy[idx];
            }
        }
    }

    return { nnfX, nnfY, upsampled };
}

function completeMasked(w, h, imgRgb, px, params) {
    if (w <= 0 || h <= 0) return imgRgb;
    const hb0 = holeBounds(w, h, px);
    if (!hb0) return imgRgb;

    const r = Math.max(1, params.patchRadius | 0);
    const psz = 2 * r + 1;
    const { levels, boxes, exts, thin } = buildPyramid(w, h, imgRgb, px, hb0, psz);
    const nlev = levels.length;

    let prev = null;
    for (let li = nlev - 1; li >= 0; li--) {
        const lvl = levels[li];
        levels[li] = null; // allow GC of finer/coarser buffers once popped
        const lw = lvl.w, lh = lvl.h;
        const lpx = lvl.px;
        const limg = li === 0 ? new Float32Array(lvl.img) : lvl.img;
        const hb = boxes[li];
        const tb = growBounds(hb, r, lw, lh);
        const { valid, sx, sy, count: nSources } = validSources(lw, lh, r, lpx);

        if (li === 0 && nSources === 0) {
            return null;
        }

        const targets = targetsAround(lw, r, lpx, hb, tb);
        const coarser = prev;
        prev = null;

        if (coarser) {
            copyUpCoarser(limg, lpx, lw, hb, coarser);
        } else if (nSources > 0 && (!thin || countHoles(lw, lpx, hb) * nSources <= PEEL_BUDGET)) {
            onionPeel(lw, lh, r, limg, lpx, hb, sx, sy, nSources);
        } else {
            fillHoleWithMembrane(limg, lpx, lw, lh, r, thin);
        }

        if (nSources === 0) {
            prev = { w: lw, h: lh, img: limg, hasField: false, fieldX: null, fieldY: null, tbox: tb };
            continue;
        }

        const refineOnly = li + 1 < nlev && exts[li] > params.refineExtent;
        let nTargets = 0;
        for (let i = 0; i < targets.length; i++) {
            if (targets[i]) nTargets++;
        }
        const keepSourceMoments = lw * lh <= SOURCE_MOMENTS_MAX && nSources <= nTargets * (refineOnly ? 4 : 64);

        const solver = new Solver(lw, lh, r, limg, lpx, valid, targets, hb, tb, params.adapt);
        solver.prepare(keepSourceMoments);

        const rng = createRng((params.seed ^ ((li + 1) << 20)) >>> 0);
        const { nnfX, nnfY, upsampled } = seedMatches(solver, coarser, sx, sy, nSources, rng);
        const cost = new Float32Array(solver.tbArea);

        if (upsampled) {
            solver.computeCosts(nnfX, nnfY, cost);
            solver.vote(nnfX, nnfY, cost);
        }

        const em = li + 1 === nlev
            ? params.emIters
            : refineOnly
                ? 1
                : Math.max(params.emIters >> (nlev - 1 - li), params.minEmIters);
        const pmIters = refineOnly ? 1 : params.pmIters;
        const fullSearch = Math.max(lw, lh);

        for (let it = 0; it < em; it++) {
            solver.computeCosts(nnfX, nnfY, cost);
            const radius = refineOnly
                ? 2
                : (li + 1 === nlev || it === 0)
                    ? fullSearch
                    : Math.min(4 * psz, fullSearch);
            for (let pass = 0; pass < pmIters; pass++) {
                solver.patchmatch(nnfX, nnfY, cost, pass + it * pmIters, (params.seed + li * 1000 + it) >>> 0, radius);
            }
            solver.vote(nnfX, nnfY, cost);
        }

        if (li === 0) {
            return limg;
        }

        const fieldX = new Int32Array(solver.tbArea);
        const fieldY = new Int32Array(solver.tbArea);
        for (let k = 0; k < solver.tbArea; k++) {
            if (targets[k]) {
                fieldX[k] = nnfX[k];
                fieldY[k] = nnfY[k];
            } else {
                fieldX[k] = -0x80000000;
                fieldY[k] = -0x80000000;
            }
        }
        prev = { w: lw, h: lh, img: limg, hasField: true, fieldX, fieldY, tbox: tb };
    }

    return null;
}

/**
 * Fill masked pixels in an RGBA buffer using PhotoCraft's Content-Aware Fill.
 * @param {number} w
 * @param {number} h
 * @param {Uint8ClampedArray | Uint8Array} rgba length w * h * 4
 * @param {Float32Array | Uint8Array} coverMask length w * h (values 0..1 or 0/1)
 * @param {Uint8Array | null} [sourceMask=null] optional 0/1 mask of allowed source pixels
 * @param {object} [options]
 * @returns {Uint8ClampedArray}
 */
export function contentAwareFill(w, h, rgba, coverMask, sourceMask = null, options = {}) {
    const {
        patchRadius = 3,
        emIters = 6,
        minEmIters = 3,
        pmIters = 2,
        refineExtent = 192,
        colorAdaptation = 'default',
        seed = 1,
        holeThreshold = 0.05,
    } = options;

    const n = w * h;
    const out = new Uint8ClampedArray(rgba);
    if (w <= 0 || h <= 0 || rgba.length < n * 4 || coverMask.length < n) {
        return out;
    }

    const imgRgb = new Float32Array(n * 3);
    const px = new Uint8Array(n);
    const inv255 = 1 / 255;
    let anyHole = false;

    for (let i = 0; i < n; i++) {
        const p4 = i * 4;
        const p3 = i * 3;
        imgRgb[p3] = rgba[p4] * inv255;
        imgRgb[p3 + 1] = rgba[p4 + 1] * inv255;
        imgRgb[p3 + 2] = rgba[p4 + 2] * inv255;

        if (coverMask[i] > holeThreshold) {
            px[i] = PX_HOLE;
            anyHole = true;
        } else if (!sourceMask || sourceMask[i]) {
            px[i] = PX_SOURCE;
        } else {
            px[i] = PX_KNOWN;
        }
    }

    if (!anyHole) return out;

    const params = {
        patchRadius,
        emIters,
        minEmIters,
        pmIters,
        refineExtent,
        adapt: colorLevel(colorAdaptation),
        seed,
    };

    let filled = completeMasked(w, h, imgRgb, px, params);
    if (!filled) {
        const holeBool = new Uint8Array(n);
        for (let i = 0; i < n; i++) {
            holeBool[i] = px[i] === PX_HOLE ? 1 : 0;
        }
        filled = membraneFill(w, h, imgRgb, holeBool);
    }

    for (let i = 0; i < n; i++) {
        let cov = coverMask[i];
        if (cov <= holeThreshold) continue;
        if (cov > 1) cov = 1;
        const p4 = i * 4;
        const p3 = i * 3;
        for (let c = 0; c < 3; c++) {
            const orig = rgba[p4 + c];
            const fVal = filled[p3 + c] * 255;
            out[p4 + c] = Math.round(orig + (fVal - orig) * cov);
        }
    }

    return out;
}
