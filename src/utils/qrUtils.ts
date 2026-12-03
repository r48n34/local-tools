import QrScanWorker from "../workers/qrScan.worker?worker";

import type {
    QrScanInversion,
    QrScanOptions,
    QrScanPass,
    QrScanReply,
    QrScanRequest,
    QrScanResult,
} from "../types/qrScan";

/**
 * Photos are much larger than jsQR needs. Decoding a 12 MP image costs more
 * than 30 MP of downscaled pixels, so the first pass is capped well below the
 * original size and a second, larger pass only runs when the first one fails.
 */
const MAX_SCAN_DIMENSION = 1280;
const FALLBACK_SCAN_DIMENSION = 2560;
/** Skip the fallback pass when it would barely add pixels. */
const FALLBACK_TRIGGER_RATIO = 1.5;
const WORKER_TIMEOUT_MS = 15_000;

type ImageSource = ImageBitmap | HTMLImageElement;

type PendingRequest = {
    resolve: (reply: QrScanReply) => void;
    timer: number;
};

let worker: Worker | null = null;
let workerUnavailable = false;
let workerPagehideBound = false;
let nextRequestId = 0;
const pendingRequests = new Map<number, PendingRequest>();

/** Size of an image source, using the intrinsic size for `<img>` elements. */
export function getImageSourceSize(source: ImageSource): { width: number; height: number } {
    if (source instanceof HTMLImageElement) {
        return { width: source.naturalWidth, height: source.naturalHeight };
    }

    return { width: source.width, height: source.height };
}

/**
 * Loads the image through `createImageBitmap` so the decode happens off the
 * main thread, falling back to a regular `<img>` where that is unavailable.
 */
export async function loadImageSource(src: string): Promise<ImageSource> {
    if (typeof createImageBitmap === "function") {
        try {
            const response = await fetch(src);
            if (response.ok) {
                return await createImageBitmap(await response.blob());
            }
        } catch {
            // Object URLs blocked by a strict CSP, or an unsupported format.
        }
    }

    const image = new Image();
    image.decoding = "async";
    image.src = src;
    await image.decode();

    return image;
}

export function closeImageSource(source: ImageSource): void {
    if (!(source instanceof HTMLImageElement)) {
        source.close();
    }
}

function failPendingRequests(error: Error): void {
    for (const [id, pending] of pendingRequests) {
        window.clearTimeout(pending.timer);
        pendingRequests.delete(id);
        pending.resolve({ id, data: "", durationMs: 0, error: error.message });
    }
}

function getWorker(): Worker | null {
    if (workerUnavailable) {
        return null;
    }

    if (worker) {
        return worker;
    }

    try {
        const created = new QrScanWorker();

        created.addEventListener("message", (event: MessageEvent<QrScanReply>) => {
            const pending = pendingRequests.get(event.data.id);
            if (!pending) {
                return;
            }

            window.clearTimeout(pending.timer);
            pendingRequests.delete(event.data.id);
            pending.resolve(event.data);
        });

        created.addEventListener("error", () => {
            workerUnavailable = true;
            worker = null;
            created.terminate();
            failPendingRequests(new Error("The QR decoder worker stopped"));
        });

        if (!workerPagehideBound) {
            workerPagehideBound = true;
            window.addEventListener(
                "pagehide",
                () => {
                    worker?.terminate();
                    worker = null;
                },
                { once: true },
            );
        }

        worker = created;

        return worker;
    } catch {
        workerUnavailable = true;

        return null;
    }
}

/**
 * Starts the worker ahead of the first scan so its jsQR chunk is already in
 * memory when the user drops an image.
 */
export function prepareQrScanner(): void {
    if (typeof window === "undefined") {
        return;
    }

    const start = () => getWorker();

    if (typeof window.requestIdleCallback === "function") {
        window.requestIdleCallback(start, { timeout: 3000 });
    } else {
        window.setTimeout(start, 1200);
    }
}

/** Sends one RGBA frame to the worker. Resolves `null` so callers can fall back. */
function scanInWorker(
    imageData: ImageData,
    inversionAttempts: QrScanInversion,
): Promise<QrScanReply | null> {
    const activeWorker = getWorker();
    if (!activeWorker) {
        return Promise.resolve(null);
    }

    const id = ++nextRequestId;

    return new Promise((resolve) => {
        const timer = window.setTimeout(() => {
            workerUnavailable = true;
            activeWorker.terminate();
            worker = null;
            // Resolves this and every other request with an error so the
            // caller can retry on the main thread.
            failPendingRequests(new Error("The QR decoder timed out"));
        }, WORKER_TIMEOUT_MS);

        pendingRequests.set(id, { resolve, timer });

        const request: QrScanRequest = {
            id,
            width: imageData.width,
            height: imageData.height,
            buffer: imageData.data.buffer as ArrayBuffer,
            inversionAttempts,
        };

        try {
            activeWorker.postMessage(request, [request.buffer]);
        } catch {
            window.clearTimeout(timer);
            pendingRequests.delete(id);
            resolve(null);
        }
    });
}

async function jsQrFallback(
    context: CanvasRenderingContext2D,
    width: number,
    height: number,
    inversionAttempts: QrScanInversion,
): Promise<{ data: string; durationMs: number }> {
    const imageData = context.getImageData(0, 0, width, height);
    const startedAt = performance.now();
    const { default: jsQR } = await import("jsqr");
    const code = jsQR(imageData.data, width, height, { inversionAttempts });

    return { data: code ? code.data : "", durationMs: performance.now() - startedAt };
}

/** Decodes an already prepared canvas (used by the crop tool). */
async function scanCanvasPass(
    canvas: HTMLCanvasElement,
    inversionAttempts: QrScanInversion,
): Promise<{ data: string; durationMs: number }> {
    const context = canvas.getContext("2d", { willReadFrequently: true });
    if (!context) {
        return { data: "", durationMs: 0 };
    }

    const { width, height } = canvas;
    const imageData = context.getImageData(0, 0, width, height);
    const reply = await scanInWorker(imageData, inversionAttempts);

    if (reply && !reply.error) {
        return { data: reply.data, durationMs: reply.durationMs };
    }

    return jsQrFallback(context, width, height, inversionAttempts);
}

function fitWithin(
    width: number,
    height: number,
    maxDimension: number,
): { width: number; height: number } {
    const largest = Math.max(width, height);
    if (largest <= maxDimension) {
        return { width, height };
    }

    const scale = maxDimension / largest;

    return {
        width: Math.max(1, Math.round(width * scale)),
        height: Math.max(1, Math.round(height * scale)),
    };
}

function planPasses(
    sourceWidth: number,
    sourceHeight: number,
    options: QrScanOptions,
): Omit<QrScanPass, "durationMs">[] {
    const maxDimension = options.maxDimension ?? MAX_SCAN_DIMENSION;
    const fallbackDimension = Math.max(
        maxDimension,
        options.fallbackDimension ?? FALLBACK_SCAN_DIMENSION,
    );
    const first = fitWithin(sourceWidth, sourceHeight, maxDimension);
    // Inverted codes are covered by `attemptBoth` on the cheap pass.
    const passes: Omit<QrScanPass, "durationMs">[] = [
        { ...first, inversionAttempts: "attemptBoth" },
    ];

    if (Math.max(sourceWidth, sourceHeight) > maxDimension * FALLBACK_TRIGGER_RATIO) {
        const second = fitWithin(sourceWidth, sourceHeight, fallbackDimension);
        if (second.width !== first.width || second.height !== first.height) {
            passes.push({ ...second, inversionAttempts: "dontInvert" });
        }
    }

    return passes;
}

/**
 * Draws the source into a fresh, downscaled canvas. `createImageBitmap` does
 * the resampling off the main thread when the browser supports it.
 */
async function drawToCanvas(
    source: ImageSource,
    width: number,
    height: number,
): Promise<HTMLCanvasElement> {
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;

    const context = canvas.getContext("2d", { willReadFrequently: true });
    if (!context) {
        throw new Error("Canvas 2D is not available in this browser");
    }

    context.imageSmoothingEnabled = true;
    context.imageSmoothingQuality = "high";

    let resized: ImageBitmap | null = null;
    let drawSource: CanvasImageSource = source;

    if (typeof createImageBitmap === "function") {
        try {
            resized = await createImageBitmap(source, {
                resizeWidth: width,
                resizeHeight: height,
                resizeQuality: "high",
            });
            drawSource = resized;
        } catch {
            resized = null;
        }
    }

    context.drawImage(drawSource, 0, 0, width, height);
    resized?.close();

    return canvas;
}

/**
 * Decodes a QR code from an image URL. Returns timing and pass information so
 * the UI can explain what happened, and never throws for "no code found".
 */
export async function scanQrImage(src: string, options: QrScanOptions = {}): Promise<QrScanResult> {
    const startedAt = performance.now();
    const source = await loadImageSource(src);
    const { width: sourceWidth, height: sourceHeight } = getImageSourceSize(source);

    if (sourceWidth === 0 || sourceHeight === 0) {
        closeImageSource(source);
        throw new Error("This image could not be decoded by the browser");
    }

    const result: QrScanResult = {
        data: "",
        found: false,
        durationMs: 0,
        passes: [],
        width: sourceWidth,
        height: sourceHeight,
        sourceWidth,
        sourceHeight,
    };

    try {
        for (const pass of planPasses(sourceWidth, sourceHeight, options)) {
            const canvas = await drawToCanvas(source, pass.width, pass.height);
            const scanned = await scanCanvasPass(canvas, pass.inversionAttempts);

            result.passes.push({ ...pass, durationMs: scanned.durationMs });

            if (scanned.data !== "") {
                result.data = scanned.data;
                result.width = pass.width;
                result.height = pass.height;

                break;
            }
        }
    } finally {
        closeImageSource(source);
        result.found = result.data !== "";
        result.durationMs = performance.now() - startedAt;
    }

    return result;
}

/** Decodes a QR code from a canvas that is already cropped to the code. */
export async function scanQrCanvas(
    canvas: HTMLCanvasElement,
    inversionAttempts: QrScanInversion = "attemptBoth",
): Promise<QrScanResult> {
    const startedAt = performance.now();
    const scanned = await scanCanvasPass(canvas, inversionAttempts);

    return {
        data: scanned.data,
        found: scanned.data !== "",
        durationMs: performance.now() - startedAt,
        passes: [
            {
                width: canvas.width,
                height: canvas.height,
                durationMs: scanned.durationMs,
                inversionAttempts,
            },
        ],
        width: canvas.width,
        height: canvas.height,
        sourceWidth: canvas.width,
        sourceHeight: canvas.height,
    };
}

/** Reads a QR code from an image URL and returns only its payload. */
export async function imageSrcToQR(src: string): Promise<string> {
    const result = await scanQrImage(src);

    return result.data;
}
