import assert from "node:assert/strict";
import { afterEach, beforeEach, test, vi } from "vitest";
import {
    CROP_MAX_SIZE,
    canvasToObjectUrl,
    cropRegionToCanvas,
    loadCropImage,
} from "../src/utils/cropImage.ts";

type FakeContext = {
    imageSmoothingEnabled: boolean;
    imageSmoothingQuality: string;
    drawImage: ReturnType<typeof vi.fn>;
};

function fakeSource(width: number, height: number): ImageBitmap {
    return { width, height, close: vi.fn() } as unknown as ImageBitmap;
}

let context: FakeContext;
let contextAvailable: boolean;

beforeEach(() => {
    context = {
        imageSmoothingEnabled: false,
        imageSmoothingQuality: "low",
        drawImage: vi.fn(),
    };
    contextAvailable = true;
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation(() =>
        contextAvailable ? (context as unknown as CanvasRenderingContext2D) : null,
    );
});

afterEach(() => {
    vi.unstubAllGlobals();
});

test("CROP_MAX_SIZE keeps the cropped preview at a QR-friendly size", () => {
    assert.equal(CROP_MAX_SIZE, 1024);
});

test("cropRegionToCanvas caps a full-resolution crop at 1024 pixels", () => {
    const source = fakeSource(4000, 3000);
    const canvas = cropRegionToCanvas(source, { x: 0, y: 0, width: 4000, height: 3000 });

    assert.ok(canvas instanceof HTMLCanvasElement);
    assert.equal(canvas.width, 1024);
    assert.equal(canvas.height, 768);
    assert.equal(context.imageSmoothingEnabled, true);
    assert.equal(context.imageSmoothingQuality, "high");
    assert.deepEqual(context.drawImage.mock.calls[0], [source, 0, 0, 4000, 3000, 0, 0, 1024, 768]);
});

test("cropRegionToCanvas draws only the selected region", () => {
    const source = fakeSource(4000, 2000);
    const canvas = cropRegionToCanvas(source, { x: 100, y: 200, width: 800, height: 600 });

    assert.equal(canvas?.width, 800);
    assert.equal(canvas?.height, 600);
    assert.equal(context.imageSmoothingEnabled, false);
    assert.deepEqual(context.drawImage.mock.calls[0], [source, 100, 200, 800, 600, 0, 0, 800, 600]);
});

test("cropRegionToCanvas clamps a region dragged past an edge to one pixel", () => {
    const source = fakeSource(400, 300);
    const canvas = cropRegionToCanvas(source, { x: 380, y: 290, width: 100, height: 100 });

    assert.equal(canvas?.width, 20);
    assert.equal(canvas?.height, 10);
    assert.deepEqual(context.drawImage.mock.calls[0], [source, 380, 290, 20, 10, 0, 0, 20, 10]);
});

test("cropRegionToCanvas clamps negative offsets and rounds fractional regions", () => {
    const source = fakeSource(400, 300);
    const canvas = cropRegionToCanvas(source, { x: -50, y: -20, width: 1000, height: 1000 });

    assert.equal(canvas?.width, 400);
    assert.equal(canvas?.height, 300);
    assert.deepEqual(context.drawImage.mock.calls[0], [source, 0, 0, 400, 300, 0, 0, 400, 300]);
});

test("cropRegionToCanvas never produces a zero-sized canvas", () => {
    const source = fakeSource(400, 300);
    const canvas = cropRegionToCanvas(source, { x: 10.6, y: 20.2, width: 0, height: -5 });

    assert.equal(canvas?.width, 1);
    assert.equal(canvas?.height, 1);
    assert.deepEqual(context.drawImage.mock.calls[0], [source, 11, 20, 1, 1, 0, 0, 1, 1]);
});

test("cropRegionToCanvas returns null for a source without pixels", () => {
    assert.equal(
        cropRegionToCanvas(fakeSource(0, 500), { x: 0, y: 0, width: 10, height: 10 }),
        null,
    );
    assert.equal(
        cropRegionToCanvas(fakeSource(500, 0), { x: 0, y: 0, width: 10, height: 10 }),
        null,
    );
    assert.equal(context.drawImage.mock.calls.length, 0);
});

test("cropRegionToCanvas returns null when the 2D context is unavailable", () => {
    contextAvailable = false;

    assert.equal(
        cropRegionToCanvas(fakeSource(100, 100), { x: 0, y: 0, width: 100, height: 100 }),
        null,
    );
});

test("cropRegionToCanvas honours a custom maximum size", () => {
    const canvas = cropRegionToCanvas(
        fakeSource(1000, 500),
        { x: 0, y: 0, width: 1000, height: 500 },
        50,
    );

    assert.equal(canvas?.width, 50);
    assert.equal(canvas?.height, 25);
    assert.equal(context.imageSmoothingEnabled, true);
});

test("canvasToObjectUrl resolves a blob URL for the encoded canvas", async () => {
    const url = "blob:crop-preview";
    const createObjectURL = vi.spyOn(URL, "createObjectURL").mockReturnValue(url);
    const blob = new Blob([new Uint8Array([1, 2, 3])], { type: "image/jpeg" });
    const toBlob = vi.fn((callback: BlobCallback, _type?: string, _quality?: number) =>
        callback(blob),
    );

    const result = await canvasToObjectUrl({ toBlob } as unknown as HTMLCanvasElement);

    assert.equal(result, url);
    assert.equal(createObjectURL.mock.calls.length, 1);
    assert.equal(createObjectURL.mock.calls[0][0], blob);
    assert.equal(typeof toBlob.mock.calls[0][0], "function");
    assert.equal(toBlob.mock.calls[0][1], "image/jpeg");
    assert.equal(toBlob.mock.calls[0][2], 0.9);
});

test("canvasToObjectUrl falls back to a data URL when toBlob yields null", async () => {
    const toBlob = vi.fn((callback: BlobCallback, _type?: string, _quality?: number) =>
        callback(null),
    );
    const toDataURL = vi.fn(() => "data:image/png;base64,AAAA");

    const result = await canvasToObjectUrl(
        { toBlob, toDataURL } as unknown as HTMLCanvasElement,
        "image/png",
        0.5,
    );

    assert.equal(result, "data:image/png;base64,AAAA");
    assert.equal(toBlob.mock.calls[0][1], "image/png");
    assert.equal(toBlob.mock.calls[0][2], 0.5);
    assert.deepEqual(toDataURL.mock.calls[0], ["image/png", 0.5]);
});

test("loadCropImage uses the shared off-main-thread image loader", async () => {
    const bitmap = { width: 320, height: 240, close: vi.fn() };
    const blob = new Blob([new Uint8Array([1])], { type: "image/png" });
    const fetchMock = vi.fn(async (_input: string) => ({ ok: true, blob: async () => blob }));
    const createBitmap = vi.fn(async (_source: unknown) => bitmap as unknown as ImageBitmap);
    vi.stubGlobal("fetch", fetchMock);
    vi.stubGlobal("createImageBitmap", createBitmap);

    const source = await loadCropImage("blob:photo");

    assert.equal(source, bitmap);
    assert.equal(fetchMock.mock.calls[0][0], "blob:photo");
    assert.equal(createBitmap.mock.calls[0][0], blob);
});
