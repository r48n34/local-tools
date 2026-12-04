import assert from "node:assert/strict";
import { test } from "vitest";
import {
    colorCodeToNumber,
    hslObjectToString,
    hslStringToRgb,
    monochromeColorList,
    rgbToHSL,
} from "../src/utils/colorChange.ts";

test("parses rgb() strings into channel numbers", () => {
    assert.deepEqual(colorCodeToNumber("rgb(24, 40, 50)"), { r: 24, g: 40, b: 50 });
    assert.deepEqual(colorCodeToNumber("rgb(0, 0, 0)"), { r: 0, g: 0, b: 0 });
    assert.deepEqual(colorCodeToNumber("rgb(255,255,255)"), { r: 255, g: 255, b: 255 });
    // The default value matches the design's base colour.
    assert.deepEqual(colorCodeToNumber(), { r: 24, g: 40, b: 50 });
});

test("converts rgb() strings to HSL", () => {
    assert.deepEqual(rgbToHSL("rgb(255, 0, 0)"), { h: 0, s: 100, l: 50 });
    assert.deepEqual(rgbToHSL("rgb(0, 255, 0)"), { h: 120, s: 100, l: 50 });
    assert.deepEqual(rgbToHSL("rgb(0, 0, 255)"), { h: 240, s: 100, l: 50 });
    assert.deepEqual(rgbToHSL("rgb(255, 255, 255)"), { h: 0, s: 0, l: 100 });
    assert.deepEqual(rgbToHSL("rgb(0, 0, 0)"), { h: 0, s: 0, l: 0 });
});

test("converts HSL back to rgb channel tuples", () => {
    assert.deepEqual(hslStringToRgb({ h: 0, s: 100, l: 50 }), [255, 0, 0]);
    assert.deepEqual(hslStringToRgb({ h: 120, s: 100, l: 50 }), [0, 255, 0]);
    assert.deepEqual(hslStringToRgb({ h: 240, s: 100, l: 50 }), [0, 0, 255]);
    assert.deepEqual(hslStringToRgb({ h: 0, s: 0, l: 100 }), [255, 255, 255]);
});

test("formats HSL objects as CSS strings", () => {
    assert.equal(hslObjectToString({ h: 180, s: 50, l: 50 }), "hsl(180, 50%, 50%)");
    assert.equal(hslObjectToString({ h: 12.4, s: 76.6, l: 42.2 }), "hsl(12, 77%, 42%)");
});

test("produces five monochrome shades with valid rgb/hsl shapes", () => {
    const shades = monochromeColorList("rgb(24, 40, 50)");

    assert.equal(shades.length, 5);
    for (const shade of shades) {
        assert.match(shade.hsl, /^hsl\(\d+, \d+%, \d+%\)$/);
        assert.match(shade.rgb, /^rgb\(\d+, \d+, \d+\)$/);
        assert.equal(shade.rgbArray.length, 3);
        for (const channel of shade.rgbArray) {
            assert.ok(channel >= 0 && channel <= 255, `channel ${channel} out of range`);
        }
        const [h, s, l] = shade.hsl.match(/\d+/g)!.map(Number);
        assert.ok(h >= 0 && h <= 360, `hue ${h} out of range`);
        assert.ok(s >= 0 && s <= 100, `saturation ${s} out of range`);
        assert.ok(l >= 0 && l <= 100, `lightness ${l} out of range`);
    }
});
