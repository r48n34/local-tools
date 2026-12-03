import assert from "node:assert/strict";
import { afterEach, beforeEach, test, vi } from "vitest";

import { loadPdfFile } from "../src/utils/pdfPageLoader.ts";

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

const pdfState = vi.hoisted(() => ({
    validationPageCount: 2,
    validationError: null as Error | null,
    numPages: 2,
    getDocumentError: null as Error | null,
    renderError: false,
    failPage: 2,
    documentLoadCalls: [] as Uint8Array[],
    getDocumentCalls: [] as Array<{ data: Uint8Array }>,
    destroyCalls: 0,
    viewportCalls: [] as Array<{ pageNumber: number; scale: number }>,
    renderCalls: [] as Array<{ pageNumber: number; width: number; height: number }>,
    cleanupCalls: [] as number[],
}));

vi.mock("pdf-lib", () => ({
    PDFDocument: {
        load: vi.fn(async (bytes: Uint8Array) => {
            pdfState.documentLoadCalls.push(bytes);
            if (pdfState.validationError) {
                throw pdfState.validationError;
            }

            return { getPageCount: () => pdfState.validationPageCount };
        }),
    },
}));

vi.mock("pdfjs-dist", () => {
    function makePage(pageNumber: number) {
        return {
            getViewport: vi.fn((parameters: { scale: number }) => {
                pdfState.viewportCalls.push({ pageNumber, scale: parameters.scale });

                return { width: 440 * parameters.scale, height: 220 * parameters.scale };
            }),
            render: vi.fn((parameters: { canvas: HTMLCanvasElement }) => {
                pdfState.renderCalls.push({
                    pageNumber,
                    width: parameters.canvas.width,
                    height: parameters.canvas.height,
                });

                if (pdfState.renderError && pageNumber === pdfState.failPage) {
                    return {
                        promise: Promise.reject(new Error(`render failed for page ${pageNumber}`)),
                    };
                }

                return { promise: Promise.resolve() };
            }),
            cleanup: vi.fn(() => {
                pdfState.cleanupCalls.push(pageNumber);
            }),
        };
    }

    return {
        GlobalWorkerOptions: { workerSrc: "" },
        getDocument: vi.fn((options: { data: Uint8Array }) => {
            pdfState.getDocumentCalls.push(options);

            return {
                promise: pdfState.getDocumentError
                    ? Promise.reject(pdfState.getDocumentError)
                    : Promise.resolve({
                          numPages: pdfState.numPages,
                          getPage: async (pageNumber: number) => makePage(pageNumber),
                      }),
                destroy: async () => {
                    pdfState.destroyCalls += 1;
                },
            };
        }),
    };
});

let canvasMode: "ok" | "no-context" | "no-blob" = "ok";
const thumbnailUrls: string[] = [];
const thumbnailBlobTypes = new Map<string, string>();
const revokedUrls: string[] = [];
let urlCounter = 0;

function pdfFile(
    name = "document.pdf",
    bytes: number[] = [37, 80, 68, 70],
): {
    file: File;
    bytes: Uint8Array;
} {
    const data = Uint8Array.from(bytes);
    const file = {
        name,
        arrayBuffer: async () => data.buffer,
    } as unknown as File;

    return { file, bytes: data };
}

function resetState(): void {
    pdfState.validationPageCount = 2;
    pdfState.validationError = null;
    pdfState.numPages = 2;
    pdfState.getDocumentError = null;
    pdfState.renderError = false;
    pdfState.failPage = 2;
    pdfState.documentLoadCalls.length = 0;
    pdfState.getDocumentCalls.length = 0;
    pdfState.destroyCalls = 0;
    pdfState.viewportCalls.length = 0;
    pdfState.renderCalls.length = 0;
    pdfState.cleanupCalls.length = 0;
    canvasMode = "ok";
    thumbnailUrls.length = 0;
    thumbnailBlobTypes.clear();
    revokedUrls.length = 0;
    urlCounter = 0;
}

beforeEach(() => {
    resetState();

    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation(() =>
        canvasMode === "no-context" ? null : ({} as CanvasRenderingContext2D),
    );
    vi.spyOn(HTMLCanvasElement.prototype, "toBlob").mockImplementation(
        (callback: BlobCallback, type?: string) => {
            if (canvasMode === "no-blob") {
                callback(null);

                return;
            }

            callback(new Blob([new Uint8Array([1, 2, 3])], { type: type ?? "" }));
        },
    );
    vi.spyOn(URL, "createObjectURL").mockImplementation((value: Blob | MediaSource) => {
        const blob = value as Blob;
        urlCounter += 1;
        const url = `blob:pdf-thumb-${urlCounter}`;
        thumbnailUrls.push(url);
        thumbnailBlobTypes.set(url, blob.type);

        return url;
    });
    vi.spyOn(URL, "revokeObjectURL").mockImplementation((url: string) => {
        revokedUrls.push(url);
    });
});

afterEach(() => {
    vi.unstubAllGlobals();
});

test("rejects a PDF that pdf-lib cannot parse without starting pdf.js", async () => {
    pdfState.validationError = new Error("Invalid PDF structure");
    const { file, bytes } = pdfFile();

    await assert.rejects(() => loadPdfFile(file), /Invalid PDF structure/);

    assert.equal(pdfState.documentLoadCalls.length, 1);
    assert.deepEqual([...pdfState.documentLoadCalls[0]], [...bytes]);
    assert.equal(pdfState.getDocumentCalls.length, 0);
    assert.equal(pdfState.destroyCalls, 0);
});

test("rejects a PDF that has no pages", async () => {
    pdfState.validationPageCount = 0;

    await assert.rejects(() => loadPdfFile(pdfFile().file), /The PDF has no pages/);

    assert.equal(pdfState.getDocumentCalls.length, 0);
});

test("loads every page and renders a 220px-wide webp thumbnail", async () => {
    const { file } = pdfFile("holiday photos.pdf", [1, 2, 3, 4]);

    const loaded = await loadPdfFile(file);

    assert.equal(loaded.source.name, "holiday photos.pdf");
    assert.deepEqual([...loaded.source.bytes], [1, 2, 3, 4]);
    assert.match(loaded.source.id, UUID_PATTERN);

    assert.equal(loaded.pages.length, 2);
    assert.deepEqual(
        loaded.pages.map((page) => ({
            sourceId: page.sourceId,
            sourceName: page.sourceName,
            sourcePageIndex: page.sourcePageIndex,
            selected: page.selected,
            rotation: page.rotation,
            thumbnailUrl: page.thumbnailUrl,
        })),
        [
            {
                sourceId: loaded.source.id,
                sourceName: "holiday photos.pdf",
                sourcePageIndex: 0,
                selected: false,
                rotation: 0,
                thumbnailUrl: "blob:pdf-thumb-1",
            },
            {
                sourceId: loaded.source.id,
                sourceName: "holiday photos.pdf",
                sourcePageIndex: 1,
                selected: false,
                rotation: 0,
                thumbnailUrl: "blob:pdf-thumb-2",
            },
        ],
    );
    assert.equal(new Set([loaded.source.id, ...loaded.pages.map((page) => page.id)]).size, 3);

    assert.deepEqual(pdfState.viewportCalls, [
        { pageNumber: 1, scale: 1 },
        { pageNumber: 1, scale: 0.5 },
        { pageNumber: 2, scale: 1 },
        { pageNumber: 2, scale: 0.5 },
    ]);
    assert.deepEqual(pdfState.renderCalls, [
        { pageNumber: 1, width: 220, height: 110 },
        { pageNumber: 2, width: 220, height: 110 },
    ]);
    assert.deepEqual(pdfState.cleanupCalls, [1, 2]);
    assert.equal(pdfState.destroyCalls, 1);
    assert.equal(pdfState.getDocumentCalls.length, 1);
    assert.equal(thumbnailBlobTypes.get("blob:pdf-thumb-1"), "image/webp");
    assert.deepEqual(thumbnails(loaded.pages), ["blob:pdf-thumb-1", "blob:pdf-thumb-2"]);
    assert.deepEqual(revokedUrls, []);
});

function thumbnails(pages: Array<{ thumbnailUrl: string }>): string[] {
    return pages.map((page) => page.thumbnailUrl);
}

test("passes pdf.js a defensive copy of the source bytes", async () => {
    const { file, bytes } = pdfFile();

    const loaded = await loadPdfFile(file);

    assert.equal(pdfState.getDocumentCalls.length, 1);
    assert.notEqual(pdfState.getDocumentCalls[0].data, loaded.source.bytes);
    assert.deepEqual([...pdfState.getDocumentCalls[0].data], [...bytes]);
});

test("propagates a render failure and revokes thumbnails created so far", async () => {
    pdfState.renderError = true;
    pdfState.failPage = 2;

    await assert.rejects(() => loadPdfFile(pdfFile().file), /render failed for page 2/);

    assert.deepEqual(revokedUrls, ["blob:pdf-thumb-1"]);
    assert.equal(pdfState.destroyCalls, 1);
    assert.deepEqual(pdfState.cleanupCalls, [1]);
});

test("rejects when the browser cannot create a 2D canvas context", async () => {
    canvasMode = "no-context";

    await assert.rejects(
        () => loadPdfFile(pdfFile().file),
        /Canvas is not supported in this browser/,
    );

    assert.equal(pdfState.destroyCalls, 1);
    assert.deepEqual(revokedUrls, []);
    assert.deepEqual(pdfState.cleanupCalls, []);
});

test("rejects when the canvas cannot encode a thumbnail", async () => {
    canvasMode = "no-blob";

    await assert.rejects(() => loadPdfFile(pdfFile().file), /Unable to render PDF thumbnail/);

    assert.equal(pdfState.destroyCalls, 1);
    assert.deepEqual(revokedUrls, []);
});

test("propagates a pdf.js loading failure", async () => {
    pdfState.getDocumentError = new Error("Worker failed to start");

    await assert.rejects(() => loadPdfFile(pdfFile().file), /Worker failed to start/);
    assert.equal(pdfState.getDocumentCalls.length, 1);
});
