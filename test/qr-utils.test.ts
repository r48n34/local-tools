import assert from "node:assert/strict";
import { afterEach, beforeEach, test, vi } from "vitest";
import {
    closeImageSource,
    getImageSourceSize,
    loadImageSource,
    prepareQrScanner,
} from "../src/utils/qrUtils.ts";

let createdImages: FakeImage[] = [];
let decodeError: Error | null = null;

class FakeImage {
    decoding = "";
    naturalWidth = 0;
    naturalHeight = 0;
    onload: (() => void) | null = null;
    onerror: (() => void) | null = null;
    decodeCalls = 0;
    private source = "";

    constructor() {
        createdImages.push(this);
    }

    set src(value: string) {
        this.source = value;
    }

    get src() {
        return this.source;
    }

    async decode(): Promise<void> {
        this.decodeCalls += 1;
        if (decodeError) {
            throw decodeError;
        }
    }
}

beforeEach(() => {
    createdImages = [];
    decodeError = null;
    vi.stubGlobal("Image", FakeImage);
});

afterEach(() => {
    vi.unstubAllGlobals();
});

test("getImageSourceSize uses the intrinsic size of an <img> element", () => {
    const image = document.createElement("img");
    Object.defineProperty(image, "naturalWidth", { value: 640 });
    Object.defineProperty(image, "naturalHeight", { value: 480 });

    assert.deepEqual(getImageSourceSize(image), { width: 640, height: 480 });
});

test("getImageSourceSize uses width/height for decoded bitmaps", () => {
    const bitmap = { width: 1280, height: 720, close: vi.fn() } as unknown as ImageBitmap;

    assert.deepEqual(getImageSourceSize(bitmap), { width: 1280, height: 720 });
});

test("closeImageSource closes bitmaps but leaves <img> elements alone", () => {
    const bitmap = { width: 8, height: 8, close: vi.fn() };
    closeImageSource(bitmap as unknown as ImageBitmap);
    assert.equal(bitmap.close.mock.calls.length, 1);

    const image = document.createElement("img");
    assert.doesNotThrow(() => closeImageSource(image));
    assert.equal(createdImages.length, 0);
});

test("loadImageSource decodes through createImageBitmap when available", async () => {
    const bitmap = { width: 64, height: 48, close: vi.fn() };
    const blob = new Blob([new Uint8Array([1, 2])], { type: "image/png" });
    const fetchMock = vi.fn(async (_input: string) => ({ ok: true, blob: async () => blob }));
    const createBitmap = vi.fn(async (_source: unknown) => bitmap as unknown as ImageBitmap);
    vi.stubGlobal("fetch", fetchMock);
    vi.stubGlobal("createImageBitmap", createBitmap);

    const source = await loadImageSource("https://example.test/photo.png");

    assert.equal(source, bitmap);
    assert.equal(fetchMock.mock.calls[0][0], "https://example.test/photo.png");
    assert.equal(createBitmap.mock.calls[0][0], blob);
    assert.equal(createdImages.length, 0);
});

test("loadImageSource falls back to an <img> when bitmaps are unavailable", async () => {
    vi.stubGlobal("createImageBitmap", undefined);
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);

    const source = await loadImageSource("blob:photo");

    assert.equal(source, createdImages[0]);
    assert.equal(createdImages.length, 1);
    assert.equal(createdImages[0].src, "blob:photo");
    assert.equal(createdImages[0].decoding, "async");
    assert.equal(createdImages[0].decodeCalls, 1);
    assert.equal(fetchMock.mock.calls.length, 0);
});

test("loadImageSource falls back to an <img> when the bitmap fetch fails", async () => {
    const createBitmap = vi.fn(async () => ({}) as unknown as ImageBitmap);
    vi.stubGlobal("createImageBitmap", createBitmap);
    vi.stubGlobal(
        "fetch",
        vi.fn(async () => ({ ok: false, blob: async () => new Blob([]) })),
    );

    const source = await loadImageSource("blob:blocked");

    assert.equal(source, createdImages[0]);
    assert.equal(createBitmap.mock.calls.length, 0);
    assert.equal(createdImages[0].src, "blob:blocked");
});

test("loadImageSource rejects when the browser cannot decode the image", async () => {
    vi.stubGlobal("createImageBitmap", undefined);
    decodeError = new Error("decode failed");

    await assert.rejects(() => loadImageSource("blob:broken"), /decode failed/);
    assert.equal(createdImages.length, 1);
    assert.equal(createdImages[0].decodeCalls, 1);
});

test("prepareQrScanner warms the worker during idle time", () => {
    const idle = vi.fn((_callback: () => void, _options?: { timeout: number }) => 1);
    vi.stubGlobal("requestIdleCallback", idle);

    assert.doesNotThrow(() => prepareQrScanner());

    assert.equal(idle.mock.calls.length, 1);
    assert.equal(typeof idle.mock.calls[0][0], "function");
    assert.equal(idle.mock.calls[0][1]?.timeout, 3000);
    assert.doesNotThrow(() => idle.mock.calls[0][0]());
});

test("prepareQrScanner schedules a timeout when requestIdleCallback is missing", () => {
    assert.equal(
        typeof (window as unknown as Record<string, unknown>).requestIdleCallback,
        "undefined",
    );
    vi.useFakeTimers();
    try {
        assert.doesNotThrow(() => prepareQrScanner());
        assert.equal(vi.getTimerCount(), 1);
        assert.doesNotThrow(() => vi.advanceTimersByTime(1200));
    } finally {
        vi.useRealTimers();
    }
});

test("prepareQrScanner is a no-op without a window", () => {
    vi.stubGlobal("window", undefined);
    try {
        assert.doesNotThrow(() => prepareQrScanner());
    } finally {
        vi.unstubAllGlobals();
    }
});
