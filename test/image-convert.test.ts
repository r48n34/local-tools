import assert from "node:assert/strict";
import { test } from "vitest";
import { computeTargetSize } from "../src/utils/imageConvert.ts";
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
