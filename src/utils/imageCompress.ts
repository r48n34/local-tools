import type {
    CompressBatchOptions,
    CompressBatchResult,
    CompressedImage,
    CompressFailure,
    CompressFormat,
    CompressSettings,
} from "../types/imageCompress";
import {
    assertCanvasSize,
    createThumbnail,
    decodeImageFile,
    defaultConcurrency,
    encodeCanvas,
    fitWithin,
    getOutputFileName,
    makeUniqueFileName,
    renderToCanvas,
    toErrorMessage,
} from "./imageCore";
import type { DecodedImage } from "./imageCore";

const MIN_QUALITY = 0.2;
const MAX_QUALITY = 0.95;
const QUALITY_ITERATIONS = 7;
const MAX_SHRINK_ROUNDS = 4;
const MIN_EDGE = 320;
const MIN_TARGET_BYTES = 1024;

export interface QualitySearchOptions {
    minQuality?: number;
    maxQuality?: number;
    iterations?: number;
}

export interface QualitySearchResult<T> {
    quality: number;
    result: T;
    metTarget: boolean;
}

/**
 * Finds the highest encoder quality whose output fits in `targetBytes`.
 * The encoder is injected so the search can be tested without a canvas.
 */
export async function findBestQuality<T extends { size: number }>(
    encode: (quality: number) => Promise<T>,
    targetBytes: number,
    options: QualitySearchOptions = {},
): Promise<QualitySearchResult<T>> {
    const minQuality = options.minQuality ?? MIN_QUALITY;
    const maxQuality = options.maxQuality ?? MAX_QUALITY;
    const iterations = options.iterations ?? QUALITY_ITERATIONS;

    let low = minQuality;
    let high = maxQuality;
    let best: { quality: number; result: T } | null = null;
    let smallest: { quality: number; result: T } | null = null;

    for (let index = 0; index < iterations; index++) {
        const quality = (low + high) / 2;
        const result = await encode(quality);

        if (!smallest || result.size < smallest.result.size) {
            smallest = { quality, result };
        }

        if (result.size <= targetBytes) {
            best = { quality, result };
            low = quality;
        } else {
            high = quality;
        }
    }

    if (best) {
        return { ...best, metTarget: true };
    }

    // Even the lowest tested quality is too big: hand back the smallest result
    // so the caller can decide to shrink the dimensions.
    return {
        quality: smallest?.quality ?? minQuality,
        result: smallest!.result,
        metTarget: false,
    };
}

/**
 * Computes the next dimension step after a failed target search. The factor is
 * the square root of the size ratio (area scales with the square of a side),
 * clamped so a single round does not destroy the image.
 */
export function planDownscale(
    width: number,
    height: number,
    currentBytes: number,
    targetBytes: number,
    minEdge: number = MIN_EDGE,
): { width: number; height: number } | null {
    if (currentBytes <= targetBytes || !(width > 0 && height > 0)) {
        return null;
    }
    if (Math.min(width, height) <= minEdge) {
        return null;
    }

    const factor = Math.max(0.4, Math.min(0.95, Math.sqrt(targetBytes / currentBytes)));
    let nextWidth = Math.max(1, Math.round(width * factor));
    let nextHeight = Math.max(1, Math.round(height * factor));

    const shortSide = Math.min(nextWidth, nextHeight);
    if (shortSide < minEdge) {
        const lift = minEdge / shortSide;
        nextWidth = Math.round(nextWidth * lift);
        nextHeight = Math.round(nextHeight * lift);
    }

    if (nextWidth >= width || nextHeight >= height) {
        return null;
    }

    assertCanvasSize(nextWidth, nextHeight, "Target");

    return { width: nextWidth, height: nextHeight };
}

export function computeCompressDimensions(
    sourceWidth: number,
    sourceHeight: number,
    maxEdge: number | null,
): { width: number; height: number } {
    if (!(sourceWidth > 0 && sourceHeight > 0)) {
        throw new Error("This image has no pixels to compress.");
    }

    const target =
        maxEdge && Number.isFinite(maxEdge) && maxEdge > 0
            ? fitWithin(sourceWidth, sourceHeight, maxEdge)
            : { width: sourceWidth, height: sourceHeight };

    assertCanvasSize(target.width, target.height, "Target");

    return target;
}

export function getCompressedFileName(originalName: string, format: CompressFormat): string {
    const converted = getOutputFileName(originalName, format);
    const dot = converted.lastIndexOf(".");
    return `${converted.slice(0, dot)}-compressed${converted.slice(dot)}`;
}

function targetBytes(settings: CompressSettings): number {
    return Math.max(MIN_TARGET_BYTES, Math.round(settings.targetSizeKb * 1024));
}

function drawCanvasCopy(
    source: HTMLCanvasElement,
    width: number,
    height: number,
    background?: string,
): HTMLCanvasElement {
    const decoded: DecodedImage = {
        source,
        width: source.width,
        height: source.height,
        release: () => undefined,
    };
    return renderToCanvas(decoded, width, height, background);
}

export async function compressImage(
    file: File,
    settings: CompressSettings,
): Promise<CompressedImage> {
    if (settings.mode === "target-size" && settings.format === "png") {
        throw new Error("PNG cannot be compressed to a target size. Use JPEG or WebP.");
    }

    const decoded = await decodeImageFile(file);
    let workingCanvas: HTMLCanvasElement | null = null;

    try {
        const size = computeCompressDimensions(decoded.width, decoded.height, settings.maxEdge);
        const background = settings.format === "jpeg" ? "#ffffff" : undefined;
        workingCanvas = renderToCanvas(decoded, size.width, size.height, background);

        let finalBlob: Blob;
        let finalQuality: number;
        let metTarget = true;

        if (settings.mode === "quality") {
            const quality = Math.min(100, Math.max(1, settings.quality)) / 100;
            finalBlob = await encodeCanvas(workingCanvas, settings.format, quality * 100);
            finalQuality = quality;
        } else {
            const target = targetBytes(settings);
            let best: { blob: Blob; quality: number; metTarget: boolean } | null = null;

            for (let round = 0; round < MAX_SHRINK_ROUNDS; round++) {
                const found = await findBestQuality(async (quality) => {
                    const blob = await encodeCanvas(workingCanvas!, settings.format, quality * 100);
                    return { blob, size: blob.size };
                }, target);

                best = {
                    blob: found.result.blob,
                    quality: found.quality,
                    metTarget: found.metTarget,
                };

                if (found.metTarget) {
                    break;
                }

                const next = planDownscale(
                    workingCanvas.width,
                    workingCanvas.height,
                    found.result.blob.size,
                    target,
                );
                if (!next) {
                    break;
                }

                const nextCanvas = drawCanvasCopy(
                    workingCanvas,
                    next.width,
                    next.height,
                    background,
                );
                workingCanvas.width = 0;
                workingCanvas.height = 0;
                workingCanvas = nextCanvas;
            }

            finalBlob = best!.blob;
            finalQuality = best!.quality;
            metTarget = best!.metTarget;
        }

        const width = workingCanvas.width;
        const height = workingCanvas.height;
        // A preview failure must not cost the user the compressed image.
        const preview = await createThumbnail(workingCanvas, width, height).catch(() => null);

        return {
            fileName: getCompressedFileName(file.name, settings.format),
            blob: finalBlob,
            previewBlob: preview?.blob ?? finalBlob,
            width,
            height,
            size: finalBlob.size,
            sourceSize: file.size,
            quality: Math.round(finalQuality * 100),
            metTarget,
        };
    } finally {
        if (workingCanvas) {
            workingCanvas.width = 0;
            workingCanvas.height = 0;
        }
        decoded.release();
    }
}

export async function compressImages(
    files: File[],
    settings: CompressSettings,
    options: CompressBatchOptions = {},
): Promise<CompressBatchResult> {
    const total = files.length;
    const compressed: (CompressedImage | undefined)[] = Array.from({ length: total });
    const failures: CompressFailure[] = [];
    const usedNames = new Set<string>();
    const { signal, onProgress } = options;

    if (total === 0) {
        return { images: [], failures, aborted: false };
    }

    const workerCount = Math.max(1, Math.min(options.concurrency ?? defaultConcurrency(), total));
    let nextIndex = 0;
    let completed = 0;

    async function worker(): Promise<void> {
        while (!signal?.aborted) {
            const index = nextIndex;
            nextIndex += 1;

            if (index >= total) {
                return;
            }

            try {
                const image = await compressImage(files[index], settings);
                image.fileName = makeUniqueFileName(image.fileName, usedNames);
                compressed[index] = image;
            } catch (error) {
                failures.push({
                    fileName: files[index].name,
                    message: toErrorMessage(error, "The image could not be compressed."),
                });
            } finally {
                completed += 1;
                onProgress?.(completed, total);
            }
        }
    }

    await Promise.all(Array.from({ length: workerCount }, () => worker()));

    return {
        images: compressed.filter((image): image is CompressedImage => image !== undefined),
        failures,
        aborted: signal?.aborted ?? false,
    };
}
