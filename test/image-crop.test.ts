import assert from "node:assert/strict";
import { beforeEach, test, vi } from "vitest";
import {
    applyAspect,
    clampRect,
    cropCanvas,
    displayPointToNatural,
    fitImageRect,
    flipCanvas,
    getCroppedFileName,
    moveRect,
    naturalRectToDisplay,
    normalizeRect,
    resizeRect,
    rotateCanvas90,
} from "../src/utils/imageCrop.ts";
import type { CropRect } from "../src/types/imageCrop.ts";

type FakeContext = {
    imageSmoothingEnabled: boolean;
    imageSmoothingQuality: string;
    drawImage: ReturnType<typeof vi.fn>;
    translate: ReturnType<typeof vi.fn>;
    rotate: ReturnType<typeof vi.fn>;
    scale: ReturnType<typeof vi.fn>;
};

let context: FakeContext;

beforeEach(() => {
    context = {
        imageSmoothingEnabled: false,
        imageSmoothingQuality: "low",
        drawImage: vi.fn(),
        translate: vi.fn(),
        rotate: vi.fn(),
        scale: vi.fn(),
    };
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation(
        () => context as unknown as CanvasRenderingContext2D,
    );
});

function fakeCanvas(width: number, height: number): HTMLCanvasElement {
    return { width, height } as HTMLCanvasElement;
}

test("fits an image into a container and keeps it centered", () => {
    assert.deepEqual(fitImageRect(800, 600, 4000, 3000), {
        scale: 0.2,
        offsetX: 0,
        offsetY: 0,
        width: 800,
        height: 600,
    });
    assert.deepEqual(fitImageRect(500, 500, 1000, 500), {
        scale: 0.5,
        offsetX: 0,
        offsetY: 125,
        width: 500,
        height: 250,
    });
    assert.deepEqual(fitImageRect(0, 500, 1000, 500), {
        scale: 0,
        offsetX: 0,
        offsetY: 0,
        width: 0,
        height: 0,
    });
});

test("maps between display and natural coordinates", () => {
    const fitted = fitImageRect(500, 500, 1000, 500);
    const natural = { x: 100, y: 50, width: 400, height: 200 };

    const display = naturalRectToDisplay(natural, fitted);
    assert.deepEqual(display, { x: 50, y: 150, width: 200, height: 100 });
    assert.deepEqual(displayPointToNatural({ x: 50, y: 150 }, fitted), { x: 100, y: 50 });
});

test("normalizes a selection dragged in any direction", () => {
    assert.deepEqual(normalizeRect({ x: 100, y: 100 }, { x: 40, y: 20 }), {
        x: 40,
        y: 20,
        width: 60,
        height: 80,
    });
});

test("clamps and moves a selection inside the image", () => {
    const bounds = { x: 0, y: 0, width: 400, height: 300 };
    assert.deepEqual(clampRect({ x: -20, y: -10, width: 500, height: 400 }, bounds), {
        x: 0,
        y: 0,
        width: 400,
        height: 300,
    });
    assert.deepEqual(moveRect({ x: 0, y: 0, width: 100, height: 100 }, 500, 500, bounds), {
        x: 300,
        y: 200,
        width: 100,
        height: 100,
    });
});

test("resizes from a handle and keeps a minimum size", () => {
    const bounds = { x: 0, y: 0, width: 400, height: 300 };
    const rect = { x: 100, y: 100, width: 100, height: 100 };

    assert.deepEqual(resizeRect(rect, "se", { x: 300, y: 250 }, bounds), {
        x: 100,
        y: 100,
        width: 200,
        height: 150,
    });
    assert.deepEqual(resizeRect(rect, "nw", { x: 0, y: 0 }, bounds, 20), {
        x: 0,
        y: 0,
        width: 200,
        height: 200,
    });
    assert.deepEqual(resizeRect(rect, "se", { x: 100, y: 100 }, bounds, 20), {
        x: 100,
        y: 100,
        width: 20,
        height: 20,
    });
});

test("rebuilds a rectangle with a fixed aspect around an anchor", () => {
    const bounds = { x: 0, y: 0, width: 1000, height: 1000 };

    assert.deepEqual(applyAspect({ x: 0, y: 0, width: 300, height: 100 }, 1, "nw", bounds), {
        x: 0,
        y: 0,
        width: 300,
        height: 300,
    });

    assert.deepEqual(applyAspect({ x: 100, y: 100, width: 300, height: 400 }, 1, "nw", bounds), {
        x: 100,
        y: 100,
        width: 400,
        height: 400,
    });

    const clamped = applyAspect({ x: 100, y: 100, width: 300, height: 300 }, 1, "nw", {
        x: 0,
        y: 0,
        width: 300,
        height: 300,
    });
    assert.deepEqual(clamped, { x: 100, y: 100, width: 200, height: 200 });
});

test("rotates a canvas by quarter turns and swaps dimensions", () => {
    const source = fakeCanvas(400, 300);

    assert.equal(rotateCanvas90(source, 0), source);

    const rotated = rotateCanvas90(source, 90);
    assert.equal(rotated.width, 300);
    assert.equal(rotated.height, 400);
    assert.deepEqual(context.translate.mock.calls[0], [300, 0]);
    assert.deepEqual(context.rotate.mock.calls[0], [Math.PI / 2]);
    assert.deepEqual(context.drawImage.mock.calls[0], [source, 0, 0]);

    const upsideDown = rotateCanvas90(source, 180);
    assert.equal(upsideDown.width, 400);
    assert.equal(upsideDown.height, 300);
    assert.deepEqual(context.translate.mock.calls[1], [400, 300]);
});

test("flips a canvas horizontally or vertically", () => {
    const source = fakeCanvas(400, 300);

    flipCanvas(source, "horizontal");
    assert.deepEqual(context.translate.mock.calls[0], [400, 0]);
    assert.deepEqual(context.scale.mock.calls[0], [-1, 1]);

    flipCanvas(source, "vertical");
    assert.deepEqual(context.translate.mock.calls[1], [0, 300]);
    assert.deepEqual(context.scale.mock.calls[1], [1, -1]);
});

test("crops the requested region and honours output limits", () => {
    const source = fakeCanvas(400, 300);
    const rect = { x: 100, y: 50, width: 200, height: 100 };

    const actual = cropCanvas(source, rect, null, null);
    assert.equal(actual.width, 200);
    assert.equal(actual.height, 100);
    assert.deepEqual(context.drawImage.mock.calls[0], [source, 100, 50, 200, 100, 0, 0, 200, 100]);

    const downscaled = cropCanvas(source, rect, 100, 100);
    assert.equal(downscaled.width, 100);
    assert.equal(downscaled.height, 50);

    const upscaled = cropCanvas(source, rect, 400, 200, true);
    assert.equal(upscaled.width, 400);
    assert.equal(upscaled.height, 200);
});

test("clamps a crop rectangle before drawing", () => {
    const source = fakeCanvas(400, 300);
    const rect: CropRect = { x: 350, y: 250, width: 200, height: 200 };

    const canvas = cropCanvas(source, rect, null, null);
    assert.equal(canvas.width, 200);
    assert.equal(canvas.height, 200);
    assert.deepEqual(context.drawImage.mock.calls[0], [source, 200, 100, 200, 200, 0, 0, 200, 200]);
});

test("names cropped files without dropping the base name", () => {
    assert.equal(getCroppedFileName("photo.JPG", "jpeg"), "photo-cropped.jpeg");
    assert.equal(getCroppedFileName("logo.png", "png"), "logo-cropped.png");
    assert.equal(getCroppedFileName("   ", "webp"), "image-cropped.webp");
});
