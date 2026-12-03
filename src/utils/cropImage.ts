import { getImageSourceSize, loadImageSource } from "./qrUtils";

export interface CroppedObj {
    height: number;
    width: number;
    x: number;
    y: number;
}

/** Largest side of the cropped canvas: enough pixels for a QR code, no more. */
export const CROP_MAX_SIZE = 1024;

type CropSource = ImageBitmap | HTMLImageElement;

/** Loads (and caches nothing) the image used for cropping. */
export function loadCropImage(src: string): Promise<CropSource> {
    return loadImageSource(src);
}

/**
 * Draws only the selected region instead of the whole rotated image, and caps
 * the output size so dragging the crop never allocates a full-resolution
 * canvas. The region is clamped to the image, which also keeps the preview
 * filled when the crop is dragged past an edge.
 */
export function cropRegionToCanvas(
    source: CropSource,
    region: CroppedObj,
    maxSize: number = CROP_MAX_SIZE,
): HTMLCanvasElement | null {
    const { width: sourceWidth, height: sourceHeight } = getImageSourceSize(source);
    if (sourceWidth === 0 || sourceHeight === 0) {
        return null;
    }

    const x = Math.max(0, Math.min(Math.round(region.x), sourceWidth - 1));
    const y = Math.max(0, Math.min(Math.round(region.y), sourceHeight - 1));
    const width = Math.max(1, Math.min(Math.round(region.width), sourceWidth - x));
    const height = Math.max(1, Math.min(Math.round(region.height), sourceHeight - y));

    const scale = Math.min(1, maxSize / Math.max(width, height));
    const targetWidth = Math.max(1, Math.round(width * scale));
    const targetHeight = Math.max(1, Math.round(height * scale));

    const canvas = document.createElement("canvas");
    canvas.width = targetWidth;
    canvas.height = targetHeight;

    const context = canvas.getContext("2d", { willReadFrequently: true });
    if (!context) {
        return null;
    }

    context.imageSmoothingEnabled = scale < 1;
    context.imageSmoothingQuality = "high";
    context.drawImage(source, x, y, width, height, 0, 0, targetWidth, targetHeight);

    return canvas;
}

/** Encodes a cropped canvas as a blob URL for the preview thumbnail. */
export function canvasToObjectUrl(
    canvas: HTMLCanvasElement,
    type: string = "image/jpeg",
    quality: number = 0.9,
): Promise<string> {
    return new Promise((resolve) => {
        canvas.toBlob(
            (blob) => resolve(blob ? URL.createObjectURL(blob) : canvas.toDataURL(type, quality)),
            type,
            quality,
        );
    });
}
