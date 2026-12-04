import assert from "node:assert/strict";
import { afterEach, beforeEach, test, vi } from "vitest";

import { createPdfFromImages } from "../src/utils/imagePdfUtils.ts";

const pdfMock = vi.hoisted(() => {
    interface PageCall {
        format: [number, number];
        orientation: string;
    }
    interface ImageCall {
        bytes: Uint8Array;
        x: number;
        y: number;
        width: number;
        height: number;
        alias: string | undefined;
        compression: string | undefined;
    }

    const state = {
        instances: [] as Array<{ options: Record<string, unknown> }>,
        pages: [] as PageCall[],
        images: [] as ImageCall[],
    };

    class MockJsPdf {
        readonly options: Record<string, unknown>;

        constructor(options: Record<string, unknown>) {
            this.options = options;
            state.instances.push(this);
        }

        addPage(format: [number, number], orientation: string): void {
            state.pages.push({ format, orientation });
        }

        addImage(
            bytes: Uint8Array,
            x: number,
            y: number,
            width: number,
            height: number,
            alias?: string,
            compression?: string,
        ): void {
            state.images.push({ bytes, x, y, width, height, alias, compression });
        }
    }

    return { state, MockJsPdf };
});

vi.mock("jspdf", () => ({ default: pdfMock.MockJsPdf }));

const uploadedBlobs = new Map<string, Blob>();
const blobDimensions = new WeakMap<Blob, { width: number; height: number }>();
const revokedUrls: string[] = [];
let urlCounter = 0;

class FakeImage {
    static created: FakeImage[] = [];
    decoding = "";
    naturalWidth = 0;
    naturalHeight = 0;
    onload: (() => void) | null = null;
    onerror: (() => void) | null = null;
    private source = "";

    constructor() {
        FakeImage.created.push(this);
    }

    set src(value: string) {
        this.source = value;
        const blob = uploadedBlobs.get(value);
        const dimensions = blob ? blobDimensions.get(blob) : undefined;
        queueMicrotask(() => {
            if (!dimensions) {
                this.onerror?.();

                return;
            }

            this.naturalWidth = dimensions.width;
            this.naturalHeight = dimensions.height;
            this.onload?.();
        });
    }

    get src() {
        return this.source;
    }
}

/** A Blob-like image whose dimensions are reported when the browser "decodes" it. */
function imageFile(width: number, height: number, bytes: number[] = [1, 2, 3]): Blob {
    const file = {
        width,
        height,
        arrayBuffer: async () => Uint8Array.from(bytes).buffer,
    } as unknown as Blob;
    blobDimensions.set(file, { width, height });

    return file;
}

/** A Blob-like file that the fake browser cannot decode. */
function brokenImageFile(): Blob {
    return {
        arrayBuffer: async () => new Uint8Array([0]).buffer,
    } as unknown as Blob;
}

beforeEach(() => {
    pdfMock.state.instances.length = 0;
    pdfMock.state.pages.length = 0;
    pdfMock.state.images.length = 0;
    uploadedBlobs.clear();
    revokedUrls.length = 0;
    urlCounter = 0;
    FakeImage.created.length = 0;

    vi.stubGlobal("Image", FakeImage);
    vi.spyOn(URL, "createObjectURL").mockImplementation((value: Blob | MediaSource) => {
        const blob = value as Blob;
        urlCounter += 1;
        const url = `blob:image-${urlCounter}`;
        uploadedBlobs.set(url, blob);

        return url;
    });
    vi.spyOn(URL, "revokeObjectURL").mockImplementation((url: string) => {
        revokedUrls.push(url);
        uploadedBlobs.delete(url);
    });
});

afterEach(() => {
    vi.unstubAllGlobals();
});

test("rejects an empty image list before creating a PDF", async () => {
    await assert.rejects(() => createPdfFromImages([]), /At least one image is required/);
    assert.equal(pdfMock.state.instances.length, 0);
});

test("starts a px-based document from the first image and embeds its original bytes", async () => {
    const pdf = await createPdfFromImages([imageFile(600, 800, [9, 8, 7])]);

    assert.equal(pdfMock.state.instances.length, 1);
    assert.equal(pdf, pdfMock.state.instances[0]);
    assert.deepEqual(pdfMock.state.instances[0].options, {
        orientation: "portrait",
        unit: "px",
        format: [600, 800],
        compress: true,
        hotfixes: ["px_scaling"],
    });
    assert.equal(pdfMock.state.pages.length, 0);

    assert.equal(pdfMock.state.images.length, 1);
    const image = pdfMock.state.images[0];
    assert.deepEqual([...image.bytes], [9, 8, 7]);
    assert.deepEqual([image.x, image.y, image.width, image.height], [0, 0, 600, 800]);
    assert.equal(image.alias, undefined);
    assert.equal(image.compression, "SLOW");
    // The temporary object URL is revoked as soon as the dimensions are known.
    assert.deepEqual(revokedUrls, ["blob:image-1"]);
});

test("adds one oriented page per image and reports progress", async () => {
    const progress = vi.fn();

    await createPdfFromImages(
        [imageFile(800, 600), imageFile(300, 500), imageFile(400, 400)],
        progress,
    );

    assert.equal(pdfMock.state.instances.length, 1);
    assert.equal(pdfMock.state.instances[0].options.orientation, "landscape");
    assert.deepEqual(pdfMock.state.pages, [
        { format: [300, 500], orientation: "portrait" },
        { format: [400, 400], orientation: "portrait" },
    ]);
    assert.deepEqual(
        pdfMock.state.images.map((image) => image.width),
        [800, 300, 400],
    );
    assert.deepEqual(progress.mock.calls, [
        [1, 3],
        [2, 3],
        [3, 3],
    ]);
    assert.deepEqual(revokedUrls, ["blob:image-1", "blob:image-2", "blob:image-3"]);
});

test("rejects when an image cannot be decoded and revokes its object URL", async () => {
    await assert.rejects(
        () => createPdfFromImages([brokenImageFile()]),
        /Unable to read image dimensions/,
    );

    assert.equal(pdfMock.state.instances.length, 0);
    assert.equal(revokedUrls.length, 1);
});

test("stops at the first broken image after embedding the earlier pages", async () => {
    const progress = vi.fn();

    await assert.rejects(
        () => createPdfFromImages([imageFile(100, 200), brokenImageFile()], progress),
        /Unable to read image dimensions/,
    );

    assert.equal(pdfMock.state.instances.length, 1);
    assert.equal(pdfMock.state.images.length, 1);
    assert.deepEqual(progress.mock.calls, [[1, 2]]);
    assert.deepEqual(revokedUrls, ["blob:image-1", "blob:image-2"]);
});
