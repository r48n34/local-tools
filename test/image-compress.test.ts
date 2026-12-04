import assert from "node:assert/strict";
import { test } from "vitest";
import {
    computeCompressDimensions,
    findBestQuality,
    getCompressedFileName,
    planDownscale,
} from "../src/utils/imageCompress.ts";

test("picks the highest quality that fits the target", async () => {
    const encode = async (quality: number) => ({ size: Math.round(1_000_000 * quality) });
    const result = await findBestQuality(encode, 500_000, { iterations: 12 });

    assert.equal(result.metTarget, true);
    assert.ok(result.result.size <= 500_000);
    assert.ok(result.quality > 0.49 && result.quality < 0.52);
});

test("reports the smallest attempt when the target is unreachable", async () => {
    const encode = async () => ({ size: 2_000_000 });
    const result = await findBestQuality(encode, 300_000, { iterations: 5 });

    assert.equal(result.metTarget, false);
    assert.equal(result.result.size, 2_000_000);
});

test("shrinks large images proportionally after a failed target", () => {
    const next = planDownscale(4000, 3000, 1_000_000, 300_000);

    assert.ok(next);
    assert.equal(next.width, 2191);
    assert.equal(next.height, 1643);
    assert.ok(next.width < 4000 && next.height < 3000);
});

test("does not shrink images that already fit or are at the minimum edge", () => {
    assert.equal(planDownscale(4000, 3000, 200_000, 300_000), null);
    assert.equal(planDownscale(320, 240, 2_000_000, 100_000), null);
    assert.equal(planDownscale(0, 300, 1_000_000, 100_000), null);
});

test("never shrinks the short edge below the minimum", () => {
    const next = planDownscale(1000, 500, 10_000_000, 1000);

    assert.ok(next);
    assert.equal(Math.min(next.width, next.height), 320);
    assert.ok(next.width < 1000 && next.height < 500);
});

test("caps the long edge while preserving aspect ratio", () => {
    assert.deepEqual(computeCompressDimensions(4000, 3000, 1920), {
        width: 1920,
        height: 1440,
    });
    assert.deepEqual(computeCompressDimensions(4000, 3000, null), {
        width: 4000,
        height: 3000,
    });
    assert.deepEqual(computeCompressDimensions(300, 4000, 800), {
        width: 60,
        height: 800,
    });
    assert.throws(() => computeCompressDimensions(0, 3000, null), /no pixels/);
});

test("names compressed files without dropping the base name", () => {
    assert.equal(getCompressedFileName("holiday.PNG", "jpeg"), "holiday-compressed.jpeg");
    assert.equal(getCompressedFileName("archive.tar.gz", "webp"), "archive.tar-compressed.webp");
    assert.equal(getCompressedFileName("no-extension", "png"), "no-extension-compressed.png");
    assert.equal(getCompressedFileName("   ", "jpeg"), "image-compressed.jpeg");
});
