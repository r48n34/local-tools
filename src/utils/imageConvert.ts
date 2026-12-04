import type {
    ConvertedImage,
    ImageConvertFailure,
    ImageConvertSettings,
} from "../types/imageConvert";
import {
    assertCanvasSize,
    createThumbnail,
    decodeImageFile,
    defaultConcurrency,
    encodeCanvas,
    getOutputFileName,
    makeUniqueFileName,
    renderToCanvas,
    toErrorMessage,
} from "./imageCore";

function toPositiveInteger(value: number | null): number | null {
    if (value === null || !Number.isFinite(value) || value < 1) {
        return null;
    }
    return Math.round(value);
}

/**
 * Resolves the output size for one image. An explicit width wins, an explicit
 * height is only used when the aspect ratio is not locked, and otherwise the
 * scale multiplier applies. Refuses sizes a canvas cannot render.
 */
export function computeTargetSize(
    sourceWidth: number,
    sourceHeight: number,
    settings: ImageConvertSettings,
): { width: number; height: number } {
    if (!(sourceWidth > 0 && sourceHeight > 0)) {
        throw new Error("This image has no pixels to convert.");
    }

    const explicitWidth = toPositiveInteger(settings.width);
    const explicitHeight = settings.keepAspectRatio ? null : toPositiveInteger(settings.height);

    let targetWidth: number;
    let targetHeight: number;

    if (explicitWidth !== null && explicitHeight !== null) {
        targetWidth = explicitWidth;
        targetHeight = explicitHeight;
    } else if (explicitWidth !== null) {
        targetWidth = explicitWidth;
        targetHeight = Math.max(1, Math.round((sourceHeight * explicitWidth) / sourceWidth));
    } else if (explicitHeight !== null) {
        targetHeight = explicitHeight;
        targetWidth = Math.max(1, Math.round((sourceWidth * explicitHeight) / sourceHeight));
    } else {
        const scale = Number.isFinite(settings.scale) && settings.scale > 0 ? settings.scale : 1;
        targetWidth = Math.max(1, Math.round(sourceWidth * scale));
        targetHeight = Math.max(1, Math.round(sourceHeight * scale));
    }

    assertCanvasSize(targetWidth, targetHeight, "Target");

    return { width: targetWidth, height: targetHeight };
}

export async function convertImage(
    file: File,
    settings: ImageConvertSettings,
): Promise<ConvertedImage> {
    const decoded = await decodeImageFile(file);

    try {
        const { width, height } = computeTargetSize(decoded.width, decoded.height, settings);
        const needsOpaqueBackground = settings.format === "jpeg" || settings.format === "bmp";
        const canvas = renderToCanvas(
            decoded,
            width,
            height,
            needsOpaqueBackground ? "#ffffff" : undefined,
        );

        try {
            const blob = await encodeCanvas(canvas, settings.format, settings.quality);
            // A preview failure must not cost the user the converted image.
            const preview = await createThumbnail(canvas, width, height).catch(() => null);

            return {
                fileName: getOutputFileName(file.name, settings.format),
                blob,
                previewBlob: preview?.blob ?? blob,
                width,
                height,
                size: blob.size,
                sourceSize: file.size,
            };
        } finally {
            // Free the full size bitmap before the next image is processed.
            canvas.width = 0;
            canvas.height = 0;
        }
    } finally {
        decoded.release();
    }
}

export interface ConvertBatchOptions {
    signal?: AbortSignal;
    /** Number of images decoded and encoded at the same time */
    concurrency?: number;
    onProgress?: (completed: number, total: number) => void;
}

export interface ConvertBatchResult {
    images: ConvertedImage[];
    failures: ImageConvertFailure[];
    aborted: boolean;
}

export async function convertImages(
    files: File[],
    settings: ImageConvertSettings,
    options: ConvertBatchOptions = {},
): Promise<ConvertBatchResult> {
    const total = files.length;
    const converted: (ConvertedImage | undefined)[] = Array.from({ length: total });
    const failures: ImageConvertFailure[] = [];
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
                const image = await convertImage(files[index], settings);
                image.fileName = makeUniqueFileName(image.fileName, usedNames);
                converted[index] = image;
            } catch (error) {
                failures.push({
                    fileName: files[index].name,
                    message: toErrorMessage(error),
                });
            } finally {
                completed += 1;
                onProgress?.(completed, total);
            }
        }
    }

    await Promise.all(Array.from({ length: workerCount }, () => worker()));

    return {
        images: converted.filter((image): image is ConvertedImage => image !== undefined),
        failures,
        aborted: signal?.aborted ?? false,
    };
}
