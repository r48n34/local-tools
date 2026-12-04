import assert from "node:assert/strict";
import { test } from "vitest";
import {
    computeTargetSize,
    createTaskPool,
    encodeBmpImage,
    fitWithin,
    formatFileSize,
    getOutputFileName,
    makeUniqueFileName,
    normalizeQuality,
} from "../src/utils/imageConvert.ts";
import type { ImageConvertSettings } from "../src/types/imageConvert.ts";

function settings(overrides: Partial<ImageConvertSettings> = {}): ImageConvertSettings {
    return {
        format: "jpeg",
        quality: 85,
        scale: 1,
        width: null,
        height: null,
        keepAspectRatio: true,
        ...overrides,
    };
}

test("builds output names with the new extension only", () => {
    assert.equal(getOutputFileName("holiday.PNG", "jpeg"), "holiday.jpeg");
    assert.equal(getOutputFileName("archive.tar.gz", "png"), "archive.tar.png");
    assert.equal(getOutputFileName("no-extension", "webp"), "no-extension.webp");
    assert.equal(getOutputFileName("   ", "bmp"), "image.bmp");
});

test("adds a suffix when two outputs would share a name", () => {
    const used = new Set<string>();

    assert.equal(makeUniqueFileName("photo.jpeg", used), "photo.jpeg");
    assert.equal(makeUniqueFileName("photo.jpeg", used), "photo (2).jpeg");
    assert.equal(makeUniqueFileName("photo.jpeg", used), "photo (3).jpeg");
    assert.equal(makeUniqueFileName("other", used), "other");
    assert.equal(makeUniqueFileName("other", used), "other (2)");
});

test("maps the 1-100 slider to the 0-1 encoder range", () => {
    assert.equal(normalizeQuality(100), 1);
    assert.equal(normalizeQuality(85), 0.85);
    assert.equal(normalizeQuality(0), 0.01);
    assert.equal(normalizeQuality(Number.NaN), 1);
});

test("scales both sides when no explicit size is set", () => {
    assert.deepEqual(computeTargetSize(4000, 3000, settings({ scale: 0.5 })), {
        width: 2000,
        height: 1500,
    });
    assert.deepEqual(computeTargetSize(4000, 3000, settings({ scale: 1 })), {
        width: 4000,
        height: 3000,
    });
});

test("derives the height from the width while the aspect ratio is locked", () => {
    assert.deepEqual(computeTargetSize(4000, 3000, settings({ width: 1200, height: 500 })), {
        width: 1200,
        height: 900,
    });
    assert.deepEqual(computeTargetSize(4000, 3000, settings({ width: 1000, height: 1000 })), {
        width: 1000,
        height: 750,
    });
});

test("stretches to both dimensions when the aspect ratio is unlocked", () => {
    assert.deepEqual(
        computeTargetSize(
            4000,
            3000,
            settings({ width: 1200, height: 500, keepAspectRatio: false }),
        ),
        { width: 1200, height: 500 },
    );
    assert.deepEqual(
        computeTargetSize(4000, 3000, settings({ height: 600, keepAspectRatio: false })),
        { width: 800, height: 600 },
    );
});

test("rejects target sizes browsers cannot render", () => {
    assert.throws(
        () => computeTargetSize(4000, 3000, settings({ scale: 8 })),
        /too large for this browser/,
    );
    assert.throws(() => computeTargetSize(0, 3000, settings()), /no pixels/);
});

test("fits previews inside a square without distortion", () => {
    assert.deepEqual(fitWithin(4000, 3000, 640), { width: 640, height: 480 });
    assert.deepEqual(fitWithin(300, 4000, 640), { width: 48, height: 640 });
    assert.deepEqual(fitWithin(500, 300, 640), { width: 500, height: 300 });
});

test("formats byte counts for the summary lines", () => {
    assert.equal(formatFileSize(0), "0 B");
    assert.equal(formatFileSize(512), "512 B");
    assert.equal(formatFileSize(1024), "1 KB");
    assert.equal(formatFileSize(1536), "1.5 KB");
    assert.equal(formatFileSize(10 * 1024 * 1024), "10 MB");
    assert.equal(formatFileSize(2.5 * 1024 * 1024 * 1024), "2.5 GB");
});

test("writes a valid bottom-up 24 bit BMP", () => {
    const rgba = new Uint8ClampedArray([
        255,
        0,
        0,
        255, // top row: red
        0,
        0,
        255,
        255, // bottom row: blue
    ]);

    const bytes = encodeBmpImage(1, 2, rgba);
    const view = new DataView(bytes.buffer);

    assert.equal(bytes.length, 62);
    assert.equal(String.fromCharCode(bytes[0], bytes[1]), "BM");
    assert.equal(view.getUint32(2, true), 62);
    assert.equal(view.getUint32(10, true), 54);
    assert.equal(view.getInt32(18, true), 1);
    assert.equal(view.getInt32(22, true), 2);
    assert.equal(view.getUint16(28, true), 24);

    // First stored row is the bottom row (blue), BGR order.
    assert.deepEqual([...bytes.slice(54, 58)], [255, 0, 0, 0]);
    // Second row is red.
    assert.deepEqual([...bytes.slice(58, 62)], [0, 0, 255, 0]);
});

test("pads BMP rows to a 4 byte boundary", () => {
    const bytes = encodeBmpImage(3, 1, new Uint8ClampedArray(3 * 4));

    assert.equal(bytes.length, 54 + 12);
    assert.equal(new DataView(bytes.buffer).getUint32(34, true), 12);
});

test("refuses invalid BMP sizes", () => {
    assert.throws(() => encodeBmpImage(0, 10, []), /positive width and height/);
});

test("runs pooled tasks with a bounded concurrency", async () => {
    const pool = createTaskPool(2);
    let active = 0;
    let peak = 0;

    const results = await Promise.all(
        [1, 2, 3, 4, 5].map((value) =>
            pool(async () => {
                active += 1;
                peak = Math.max(peak, active);
                await new Promise((resolve) => setTimeout(resolve, 5));
                active -= 1;
                return value * 2;
            }),
        ),
    );

    assert.deepEqual(results, [2, 4, 6, 8, 10]);
    assert.equal(peak, 2);
});

test("frees a slot when a pooled task fails", async () => {
    const pool = createTaskPool(1);

    await assert.rejects(
        () =>
            pool(async () => {
                throw new Error("boom");
            }),
        /boom/,
    );

    assert.equal(await pool(async () => "ok"), "ok");
});
