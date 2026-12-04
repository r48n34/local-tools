import assert from "node:assert/strict";
import { test, vi } from "vitest";
import type { WatermarkSettings } from "../src/types/imageWatermark.ts";
import {
    drawWatermark,
    getWatermarkedFileName,
    resolveAnchorCenter,
    resolveFontPx,
    resolveTextLayout,
    splitTextLines,
} from "../src/utils/imageWatermark.ts";

function settings(overrides: Partial<WatermarkSettings> = {}): WatermarkSettings {
    return {
        text: "Hello",
        fontFamily: "system-ui",
        fontSizePct: 6,
        color: "#ffffff",
        opacity: 50,
        rotation: 0,
        position: "center",
        tileSpacingPct: 35,
        outline: false,
        shadow: false,
        format: "jpeg",
        quality: 90,
        ...overrides,
    };
}

function fakeContext(): {
    context: CanvasRenderingContext2D;
    fillText: ReturnType<typeof vi.fn>;
    strokeText: ReturnType<typeof vi.fn>;
    translate: ReturnType<typeof vi.fn>;
    rotate: ReturnType<typeof vi.fn>;
} {
    const fillText = vi.fn();
    const strokeText = vi.fn();
    const translate = vi.fn();
    const rotate = vi.fn();
    const fontState = { value: "" };

    const context = {
        get font() {
            return fontState.value;
        },
        set font(value: string) {
            fontState.value = value;
        },
        textAlign: "left",
        textBaseline: "alphabetic",
        fillStyle: "",
        strokeStyle: "",
        lineWidth: 1,
        lineJoin: "miter",
        globalAlpha: 1,
        shadowColor: "",
        shadowBlur: 0,
        shadowOffsetX: 0,
        shadowOffsetY: 0,
        measureText: (text: string) => {
            const size = Number(/(\d+(?:\.\d+)?)px/.exec(fontState.value)?.[1] ?? 10);
            return { width: text.length * size * 0.5 };
        },
        save: vi.fn(),
        restore: vi.fn(),
        translate,
        rotate,
        fillText,
        strokeText,
    } as unknown as CanvasRenderingContext2D;

    return { context, fillText, strokeText, translate, rotate };
}

test("splits multiline text and keeps intentional blank lines", () => {
    assert.deepEqual(splitTextLines("one\ntwo"), ["one", "two"]);
    assert.deepEqual(splitTextLines("one\n\ntwo"), ["one", "", "two"]);
    assert.deepEqual(splitTextLines("   "), []);
    assert.deepEqual(splitTextLines("a\r\nb"), ["a", "b"]);
    assert.equal(splitTextLines("1\n2\n3\n4\n5\n6").length, 5);
});

test("scales the font from the short side and clamps the extremes", () => {
    assert.equal(resolveFontPx(1000, 6), 60);
    assert.equal(resolveFontPx(1000, 0), 10);
    assert.equal(resolveFontPx(1000, 100), 300);
    assert.equal(resolveFontPx(20, 6), 8);
});

test("shrinks long text until it fits the allowed width", () => {
    const { context } = fakeContext();
    const layout = resolveTextLayout(context, ["Hello"], 60, "Arial", 25);

    assert.ok(layout.fontSize < 60);
    assert.ok(layout.blockWidth <= 25);
    assert.equal(layout.lineHeight, Math.round(layout.fontSize * 1.2));
});

test("places the block inside the margins for every anchor", () => {
    assert.deepEqual(resolveAnchorCenter("top-left", 1000, 800, 100, 50, 40), {
        x: 140,
        y: 90,
    });
    assert.deepEqual(resolveAnchorCenter("center", 1000, 800, 100, 50, 40), {
        x: 500,
        y: 400,
    });
    assert.deepEqual(resolveAnchorCenter("bottom-right", 1000, 800, 100, 50, 40), {
        x: 860,
        y: 710,
    });
});

test("draws one centered line with the requested opacity", () => {
    const { context, fillText, translate, rotate } = fakeContext();

    drawWatermark(context, 1000, 800, settings());

    assert.equal(context.globalAlpha, 0.5);
    assert.equal(fillText.mock.calls.length, 1);
    assert.deepEqual(fillText.mock.calls[0], ["Hello", 0, 0]);
    assert.deepEqual(translate.mock.calls[0], [500, 400]);
    assert.deepEqual(rotate.mock.calls[0], [0]);
});

test("draws an outline and a shadow when enabled", () => {
    const { context, strokeText } = fakeContext();

    drawWatermark(
        context,
        1000,
        800,
        settings({ outline: true, shadow: true, position: "top-left", rotation: 45 }),
    );

    assert.ok(strokeText.mock.calls.length > 0);
    assert.equal(context.shadowBlur > 0, true);
});

test("tiles the watermark across the image", () => {
    const { context, fillText } = fakeContext();

    drawWatermark(context, 400, 300, settings({ text: "X", position: "tile", tileSpacingPct: 35 }));

    assert.ok(fillText.mock.calls.length > 10);
});

test("does nothing for empty text or invalid dimensions", () => {
    const { context, fillText } = fakeContext();

    drawWatermark(context, 1000, 800, settings({ text: "   " }));
    drawWatermark(context, 0, 800, settings());

    assert.equal(fillText.mock.calls.length, 0);
});

test("names watermarked files without dropping the base name", () => {
    assert.equal(getWatermarkedFileName("photo.JPG", "jpeg"), "photo-watermarked.jpeg");
    assert.equal(getWatermarkedFileName("logo.png", "png"), "logo-watermarked.png");
    assert.equal(getWatermarkedFileName("   ", "webp"), "image-watermarked.webp");
});
