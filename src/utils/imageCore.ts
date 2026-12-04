import type { ImageOutputFormat } from "../types/imageConvert";

const FORMAT_MIME: Record<ImageOutputFormat, string> = {
    jpeg: "image/jpeg",
    png: "image/png",
    bmp: "image/bmp",
    webp: "image/webp",
};

const FORMAT_EXTENSION: Record<ImageOutputFormat, string> = {
    jpeg: "jpeg",
    png: "png",
    bmp: "bmp",
    webp: "webp",
};

const FORMAT_LABEL: Record<ImageOutputFormat, string> = {
    jpeg: "JPEG",
    png: "PNG",
    bmp: "BMP",
    webp: "WebP",
};

/** Largest canvas side and area browsers can allocate reliably. */
export const MAX_CANVAS_SIDE = 16_384;
export const MAX_CANVAS_AREA = 268_435_456;

/** Carousel images never need more than a few hundred pixels. */
const PREVIEW_MAX_EDGE = 640;
const PREVIEW_QUALITY = 0.8;

export function formatSupportsQuality(format: ImageOutputFormat): boolean {
    return format === "jpeg" || format === "webp";
}

/** Browser encoders expect 0 - 1 while the UI exposes 1 - 100. */
export function normalizeQuality(quality: number): number {
    if (!Number.isFinite(quality)) {
        return 1;
    }
    return Math.min(1, Math.max(0.01, quality / 100));
}

export function getOutputFileName(originalName: string, format: ImageOutputFormat): string {
    const dot = originalName.lastIndexOf(".");
    const base = (dot > 0 ? originalName.slice(0, dot) : originalName).trim();
    return `${base || "image"}.${FORMAT_EXTENSION[format]}`;
}

/** Adds a " (2)" suffix when two inputs would end up with the same name. */
export function makeUniqueFileName(fileName: string, usedNames: Set<string>): string {
    if (!usedNames.has(fileName)) {
        usedNames.add(fileName);
        return fileName;
    }

    const dot = fileName.lastIndexOf(".");
    const base = dot > 0 ? fileName.slice(0, dot) : fileName;
    const extension = dot > 0 ? fileName.slice(dot) : "";

    let counter = 2;
    let candidate = `${base} (${counter})${extension}`;
    while (usedNames.has(candidate)) {
        counter += 1;
        candidate = `${base} (${counter})${extension}`;
    }

    usedNames.add(candidate);
    return candidate;
}

export function fitWithin(
    width: number,
    height: number,
    maxEdge: number,
): { width: number; height: number } {
    const longestEdge = Math.max(width, height);
    if (longestEdge <= maxEdge) {
        return { width, height };
    }

    const ratio = maxEdge / longestEdge;
    return {
        width: Math.max(1, Math.round(width * ratio)),
        height: Math.max(1, Math.round(height * ratio)),
    };
}

/**
 * Rejects target sizes a canvas cannot render. The message names the side that
 * the UI asked for so the caller can surface a useful hint.
 */
export function assertCanvasSize(width: number, height: number, label = "This"): void {
    const tooLarge =
        width > MAX_CANVAS_SIDE || height > MAX_CANVAS_SIDE || width * height > MAX_CANVAS_AREA;

    if (tooLarge) {
        throw new Error(
            `${label} size ${width}×${height}px is too large for this browser (max ${MAX_CANVAS_SIDE}px per side).`,
        );
    }
}

export function formatFileSize(bytes: number): string {
    if (!Number.isFinite(bytes) || bytes <= 0) {
        return "0 B";
    }

    const units = ["B", "KB", "MB", "GB"];
    const exponent = Math.min(units.length - 1, Math.floor(Math.log(bytes) / Math.log(1024)));
    const value = bytes / 1024 ** exponent;
    const rounded =
        exponent === 0
            ? String(Math.round(value))
            : String(Number(value.toFixed(value >= 10 ? 1 : 2)));

    return `${rounded} ${units[exponent]}`;
}

/**
 * Writes a 24 bit, bottom-up BMP. Canvas cannot encode BMP on its own and the
 * format has no quality setting, so this is a plain byte copy of the pixels.
 */
export function encodeBmpImage(width: number, height: number, rgba: ArrayLike<number>): Uint8Array {
    if (!Number.isInteger(width) || !Number.isInteger(height) || width < 1 || height < 1) {
        throw new Error("BMP images need a positive width and height.");
    }

    const bytesPerRow = Math.ceil((width * 3) / 4) * 4;
    const pixelBytes = bytesPerRow * height;
    const fileSize = 54 + pixelBytes;
    const bytes = new Uint8Array(fileSize);
    const view = new DataView(bytes.buffer);

    bytes[0] = 0x42; // "B"
    bytes[1] = 0x4d; // "M"
    view.setUint32(2, fileSize, true);
    view.setUint32(10, 54, true); // pixel data offset
    view.setUint32(14, 40, true); // BITMAPINFOHEADER size
    view.setInt32(18, width, true);
    view.setInt32(22, height, true); // positive height = bottom-up rows
    view.setUint16(26, 1, true); // color planes
    view.setUint16(28, 24, true); // bits per pixel
    view.setUint32(34, pixelBytes, true);
    view.setInt32(38, 2835, true); // ~72 DPI
    view.setInt32(42, 2835, true);

    for (let row = 0; row < height; row++) {
        const sourceRow = (height - 1 - row) * width * 4;
        let target = 54 + row * bytesPerRow;

        for (let column = 0; column < width; column++) {
            const source = sourceRow + column * 4;
            bytes[target++] = rgba[source + 2];
            bytes[target++] = rgba[source + 1];
            bytes[target++] = rgba[source];
        }
    }

    return bytes;
}

export interface DecodedImage {
    source: CanvasImageSource;
    width: number;
    height: number;
    release: () => void;
}

interface LegacyJimp {
    read(input: ArrayBuffer): Promise<{
        bitmap: { data: Uint8Array; width: number; height: number };
    }>;
}

let legacyJimpLoader: Promise<LegacyJimp> | null = null;

function loadLegacyJimp(): Promise<LegacyJimp> {
    legacyJimpLoader ??= import("jimp/browser/lib/jimp")
        .then(() => {
            const jimp = (globalThis as typeof globalThis & { Jimp?: LegacyJimp }).Jimp;
            if (!jimp) {
                throw new Error("The fallback image decoder is unavailable.");
            }
            return jimp;
        })
        .catch((error: unknown) => {
            legacyJimpLoader = null;
            throw error;
        });

    return legacyJimpLoader;
}

export function createCanvas(width: number, height: number): HTMLCanvasElement {
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    return canvas;
}

function loadImageElement(url: string): Promise<HTMLImageElement> {
    return new Promise((resolve, reject) => {
        const image = new Image();
        image.decoding = "async";
        image.onload = () => resolve(image);
        image.onerror = () => reject(new Error("The image could not be decoded."));
        image.src = url;
    });
}

/**
 * Decodes with the browser first: it is multithreaded, native and applies EXIF
 * orientation. TIFF (and anything else the browser rejects) falls back to the
 * lazily loaded Jimp bundle.
 */
export async function decodeImageFile(file: Blob): Promise<DecodedImage> {
    try {
        return await decodeWithBrowser(file);
    } catch (browserError) {
        try {
            return await decodeWithLegacyJimp(file);
        } catch {
            throw browserError instanceof Error
                ? browserError
                : new Error("The image could not be decoded.");
        }
    }
}

async function decodeWithBrowser(file: Blob): Promise<DecodedImage> {
    if (typeof createImageBitmap === "function") {
        try {
            const bitmap = await createImageBitmap(file);
            if (bitmap.width > 0 && bitmap.height > 0) {
                return {
                    source: bitmap,
                    width: bitmap.width,
                    height: bitmap.height,
                    release: () => bitmap.close(),
                };
            }
            bitmap.close();
        } catch {
            // Fall through to the <img> decoder below.
        }
    }

    const url = URL.createObjectURL(file);
    try {
        const image = await loadImageElement(url);
        if (!image.naturalWidth || !image.naturalHeight) {
            throw new Error("The image has no pixels.");
        }
        return {
            source: image,
            width: image.naturalWidth,
            height: image.naturalHeight,
            release: () => URL.revokeObjectURL(url),
        };
    } catch (error) {
        URL.revokeObjectURL(url);
        throw error;
    }
}

async function decodeWithLegacyJimp(file: Blob): Promise<DecodedImage> {
    const Jimp = await loadLegacyJimp();
    const image = await Jimp.read(await file.arrayBuffer());
    const { data, width, height } = image.bitmap;

    if (!width || !height) {
        throw new Error("The image has no pixels.");
    }

    const canvas = createCanvas(width, height);
    const context = canvas.getContext("2d");
    if (!context) {
        throw new Error("This browser cannot create a 2D canvas.");
    }

    const pixels = new Uint8ClampedArray(data.length);
    pixels.set(data);
    context.putImageData(new ImageData(pixels, width, height), 0, 0);

    return {
        source: canvas,
        width,
        height,
        release: () => {
            canvas.width = 0;
            canvas.height = 0;
        },
    };
}

/**
 * Scales down in halving steps first. One giant drawImage produces visible
 * aliasing on big photos, while repeated halving stays sharp and only touches
 * a fraction of the pixels of a box filter.
 */
function drawScaled(
    context: CanvasRenderingContext2D,
    source: CanvasImageSource,
    sourceWidth: number,
    sourceHeight: number,
    targetWidth: number,
    targetHeight: number,
): void {
    let currentSource = source;
    let currentWidth = sourceWidth;
    let currentHeight = sourceHeight;

    while (currentWidth >= targetWidth * 2 && currentHeight >= targetHeight * 2) {
        const stepWidth = Math.max(targetWidth, Math.round(currentWidth / 2));
        const stepHeight = Math.max(targetHeight, Math.round(currentHeight / 2));
        const stepCanvas = createCanvas(stepWidth, stepHeight);
        const stepContext = stepCanvas.getContext("2d");
        if (!stepContext) {
            break;
        }

        stepContext.imageSmoothingEnabled = true;
        stepContext.imageSmoothingQuality = "high";
        stepContext.drawImage(
            currentSource,
            0,
            0,
            currentWidth,
            currentHeight,
            0,
            0,
            stepWidth,
            stepHeight,
        );

        if (currentSource !== source) {
            // Only scratch canvases created above reach this branch.
            const scratch = currentSource as HTMLCanvasElement;
            scratch.width = 0;
            scratch.height = 0;
        }

        currentSource = stepCanvas;
        currentWidth = stepWidth;
        currentHeight = stepHeight;
    }

    context.drawImage(
        currentSource,
        0,
        0,
        currentWidth,
        currentHeight,
        0,
        0,
        targetWidth,
        targetHeight,
    );

    if (currentSource !== source) {
        const scratch = currentSource as HTMLCanvasElement;
        scratch.width = 0;
        scratch.height = 0;
    }
}

export function renderToCanvas(
    decoded: DecodedImage,
    targetWidth: number,
    targetHeight: number,
    background?: string,
): HTMLCanvasElement {
    const canvas = createCanvas(targetWidth, targetHeight);
    const context = canvas.getContext("2d");
    if (!context) {
        throw new Error("This browser cannot create a 2D canvas.");
    }

    if (background) {
        context.fillStyle = background;
        context.fillRect(0, 0, targetWidth, targetHeight);
    }

    context.imageSmoothingEnabled = true;
    context.imageSmoothingQuality = "high";
    drawScaled(context, decoded.source, decoded.width, decoded.height, targetWidth, targetHeight);

    return canvas;
}

export function canvasToBlob(
    canvas: HTMLCanvasElement,
    type: string,
    quality?: number,
): Promise<Blob> {
    return new Promise((resolve, reject) => {
        if (typeof canvas.toBlob !== "function") {
            reject(new Error("This browser cannot encode images."));
            return;
        }

        canvas.toBlob(
            (blob) => {
                if (blob) {
                    resolve(blob);
                } else {
                    reject(new Error(`This browser could not encode ${type}.`));
                }
            },
            type,
            quality,
        );
    });
}

/** Small, cache friendly preview for input and output carousels. */
export async function createThumbnail(
    source: CanvasImageSource,
    sourceWidth: number,
    sourceHeight: number,
): Promise<{ blob: Blob; width: number; height: number }> {
    const { width, height } = fitWithin(sourceWidth, sourceHeight, PREVIEW_MAX_EDGE);
    const canvas = createCanvas(width, height);
    const context = canvas.getContext("2d");
    if (!context) {
        throw new Error("This browser cannot create a 2D canvas.");
    }

    context.imageSmoothingEnabled = true;
    context.imageSmoothingQuality = "high";
    context.drawImage(source, 0, 0, sourceWidth, sourceHeight, 0, 0, width, height);

    let blob = await canvasToBlob(canvas, "image/webp", PREVIEW_QUALITY).catch(() => null);
    if (!blob || blob.type !== "image/webp") {
        blob = await canvasToBlob(canvas, "image/png");
    }

    canvas.width = 0;
    canvas.height = 0;

    return { blob, width, height };
}

/** Decodes a file and returns a small thumbnail for the UI. */
export async function createImagePreview(file: Blob): Promise<Blob> {
    const decoded = await decodeImageFile(file);
    try {
        const { blob } = await createThumbnail(decoded.source, decoded.width, decoded.height);
        return blob;
    } finally {
        decoded.release();
    }
}

export async function encodeCanvas(
    canvas: HTMLCanvasElement,
    format: ImageOutputFormat,
    quality: number,
): Promise<Blob> {
    if (format === "bmp") {
        const context = canvas.getContext("2d");
        if (!context) {
            throw new Error("This browser cannot read the converted pixels.");
        }
        const { data } = context.getImageData(0, 0, canvas.width, canvas.height);
        const bytes = encodeBmpImage(canvas.width, canvas.height, data);
        return new Blob([bytes.buffer as ArrayBuffer], { type: FORMAT_MIME.bmp });
    }

    const mime = FORMAT_MIME[format];
    const blob = await canvasToBlob(
        canvas,
        mime,
        formatSupportsQuality(format) ? normalizeQuality(quality) : undefined,
    );

    // Unsupported formats silently fall back to PNG in some browsers.
    if (blob.type && blob.type !== mime) {
        throw new Error(
            `${FORMAT_LABEL[format]} output is not supported by this browser. Try PNG or JPEG instead.`,
        );
    }

    return blob;
}

export function toErrorMessage(
    error: unknown,
    fallback = "The image could not be converted.",
): string {
    if (error instanceof Error && error.message) {
        return error.message;
    }
    if (typeof error === "string" && error) {
        return error;
    }
    return fallback;
}

export interface TaskPool {
    <T>(task: () => Promise<T>): Promise<T>;
}

/**
 * Runs async tasks with a fixed number of slots. Used for previews so a drop
 * of 100 photos does not decode 100 full size bitmaps at the same time.
 */
export function createTaskPool(limit = 2): TaskPool {
    const maxActive = Math.max(1, Math.floor(limit));
    const queue: Array<() => void> = [];
    let active = 0;

    function runNext(): void {
        while (active < maxActive && queue.length > 0) {
            const start = queue.shift();
            if (!start) {
                return;
            }
            active += 1;
            start();
        }
    }

    return <T>(task: () => Promise<T>): Promise<T> =>
        new Promise<T>((resolve, reject) => {
            queue.push(() => {
                task()
                    .then(resolve, reject)
                    .finally(() => {
                        active -= 1;
                        runNext();
                    });
            });
            runNext();
        });
}

/**
 * Canvas work alternates between native (off thread) decoding and main thread
 * draws, so a small pool is a big win over converting one file after another.
 */
export function defaultConcurrency(): number {
    if (typeof navigator === "undefined") {
        return 2;
    }

    const cores = navigator.hardwareConcurrency || 4;
    // Every in flight image keeps a full decoded bitmap in memory.
    const memory = (navigator as Navigator & { deviceMemory?: number }).deviceMemory ?? 8;
    const limitByMemory = memory <= 4 ? 2 : 4;

    return Math.max(1, Math.min(limitByMemory, Math.floor(cores / 2) || 1));
}
