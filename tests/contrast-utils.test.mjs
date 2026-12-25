import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const src = fs.readFileSync(new URL('../js/cards/contrast-utils.js', import.meta.url), 'utf8');
const { computeContrastColor, relativeLuminance, contrastRatio, clipLineToRect } = await import(
    'data:text/javascript,' + encodeURIComponent(src)
);

function ratioBetween(c1, c2) {
    return contrastRatio(
        relativeLuminance(c1.r, c1.g, c1.b),
        relativeLuminance(c2.r, c2.g, c2.b)
    );
}

test('computeContrastColor handles white, black, mid-gray, saturated, and primary backgrounds', () => {
    const cases = [
        { r: 255, g: 255, b: 255 },
        { r: 0, g: 0, b: 0 },
        { r: 128, g: 128, b: 128 },
        { r: 200, g: 60, b: 128 },
        { r: 255, g: 0, b: 0 },
        { r: 0, g: 255, b: 0 },
        { r: 0, g: 0, b: 255 },
    ];

    for (const bg of cases) {
        const fg = computeContrastColor(bg.r, bg.g, bg.b);
        const ratio = ratioBetween(fg, bg);
        assert.ok(
            ratio >= 4.5,
            `expected contrast >= 4.5 for bg=(${bg.r},${bg.g},${bg.b}) fg=(${fg.r},${fg.g},${fg.b}), got ${ratio}`
        );
    }

    const midGray = computeContrastColor(128, 128, 128);
    const isBlackOrWhite =
        (midGray.r === 0 && midGray.g === 0 && midGray.b === 0) ||
        (midGray.r === 255 && midGray.g === 255 && midGray.b === 255);
    assert.ok(isBlackOrWhite, `expected black or white for mid-gray, got ${JSON.stringify(midGray)}`);
});

test('computeContrastColor achieves >= 4.5:1 across coarse RGB grid', () => {
    const vals = [0, 32, 64, 96, 128, 160, 192, 224, 255];
    for (const r of vals) {
        for (const g of vals) {
            for (const b of vals) {
                const fg = computeContrastColor(r, g, b);
                const ratio = ratioBetween(fg, { r, g, b });
                assert.ok(
                    ratio >= 4.5,
                    `expected contrast >= 4.5 for bg=(${r},${g},${b}) fg=(${fg.r},${fg.g},${fg.b}), got ${ratio}`
                );
            }
        }
    }
});

test('clipLineToRect clips segments accurately', () => {
    assert.deepEqual(clipLineToRect(10, 10, 50, 50, 0, 0, 100, 100), [10, 10, 50, 50]);
    assert.equal(clipLineToRect(120, 10, 150, 50, 0, 0, 100, 100), null);
    assert.deepEqual(clipLineToRect(-50, 50, 150, 50, 0, 0, 100, 100), [0, 50, 100, 50]);
    assert.deepEqual(clipLineToRect(0, -10, 0, 110, 0, 0, 100, 100), [0, 0, 0, 100]);
});
