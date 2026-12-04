import type {
    CropAnchor,
    CropExportSettings,
    CropHandle,
    CroppedImage,
    CropPoint,
    CropRect,
    FittedImageRect,
} from "../types/imageCrop";
import {
    assertCanvasSize,
    createCanvas,
    createThumbnail,
    encodeCanvas,
    getOutputFileName,
} from "./imageCore";

function clamp(value: number, min: number, max: number): number {
    if (!Number.isFinite(value)) {
        return min;
    }
    return Math.min(max, Math.max(min, value));
}

/** Fits a natural image into a container, preserving aspect ratio. */
export function fitImageRect(
    containerWidth: number,
    containerHeight: number,
    naturalWidth: number,
    naturalHeight: number,
): FittedImageRect {
    if (
        !(containerWidth > 0) ||
        !(containerHeight > 0) ||
        !(naturalWidth > 0) ||
        !(naturalHeight > 0)
    ) {
        return { scale: 0, offsetX: 0, offsetY: 0, width: 0, height: 0 };
    }

    const scale = Math.min(containerWidth / naturalWidth, containerHeight / naturalHeight);
    const width = naturalWidth * scale;
    const height = naturalHeight * scale;

    return {
        scale,
        offsetX: (containerWidth - width) / 2,
        offsetY: (containerHeight - height) / 2,
        width,
        height,
    };
}

export function naturalRectToDisplay(rect: CropRect, fitted: FittedImageRect): CropRect {
    if (fitted.scale <= 0) {
        return { x: 0, y: 0, width: 0, height: 0 };
    }

    return {
        x: fitted.offsetX + rect.x * fitted.scale,
        y: fitted.offsetY + rect.y * fitted.scale,
        width: rect.width * fitted.scale,
        height: rect.height * fitted.scale,
    };
}

export function displayPointToNatural(point: CropPoint, fitted: FittedImageRect): CropPoint {
    if (fitted.scale <= 0) {
        return { x: 0, y: 0 };
    }

    return {
        x: (point.x - fitted.offsetX) / fitted.scale,
        y: (point.y - fitted.offsetY) / fitted.scale,
    };
}

export function normalizeRect(start: CropPoint, end: CropPoint): CropRect {
    return {
        x: Math.min(start.x, end.x),
        y: Math.min(start.y, end.y),
        width: Math.abs(end.x - start.x),
        height: Math.abs(end.y - start.y),
    };
}

export function clampRect(rect: CropRect, bounds: CropRect, minSize = 1): CropRect {
    const width = clamp(rect.width, minSize, bounds.width);
    const height = clamp(rect.height, minSize, bounds.height);
    const x = clamp(rect.x, bounds.x, bounds.x + bounds.width - width);
    const y = clamp(rect.y, bounds.y, bounds.y + bounds.height - height);

    return { x, y, width, height };
}

export function moveRect(rect: CropRect, dx: number, dy: number, bounds: CropRect): CropRect {
    return clampRect(
        {
            ...rect,
            x: rect.x + dx,
            y: rect.y + dy,
        },
        bounds,
        1,
    );
}

/**
 * Resizes a rectangle by dragging one handle. The opposite edges stay put,
 * the pointer is clamped to the image, and the result keeps a minimum size.
 */
export function resizeRect(
    rect: CropRect,
    handle: CropHandle,
    pointer: CropPoint,
    bounds: CropRect,
    minSize = 8,
): CropRect {
    let left = rect.x;
    let right = rect.x + rect.width;
    let top = rect.y;
    let bottom = rect.y + rect.height;
    const maxRight = bounds.x + bounds.width;
    const maxBottom = bounds.y + bounds.height;

    if (handle.includes("w")) {
        left = clamp(pointer.x, bounds.x, right - minSize);
    }
    if (handle.includes("e")) {
        right = clamp(pointer.x, left + minSize, maxRight);
    }
    if (handle.includes("n")) {
        top = clamp(pointer.y, bounds.y, bottom - minSize);
    }
    if (handle.includes("s")) {
        bottom = clamp(pointer.y, top + minSize, maxBottom);
    }

    return clampRect(
        normalizeRect({ x: left, y: top }, { x: right, y: bottom }),
        bounds,
        Math.min(minSize, bounds.width, bounds.height),
    );
}

export type { CropAnchor };

/** The corner that stays fixed while the opposite one is dragged. */
export const OPPOSITE_ANCHOR: Record<CropAnchor, CropAnchor> = {
    nw: "se",
    ne: "sw",
    sw: "ne",
    se: "nw",
};

/**
 * Rebuilds a rectangle with the requested aspect ratio around a fixed corner,
 * choosing the larger free dimension as the base and clamping to the image.
 */
export function applyAspect(
    rect: CropRect,
    aspect: number,
    anchor: CropAnchor,
    bounds: CropRect,
    minSize = 8,
): CropRect {
    if (!(aspect > 0) || !Number.isFinite(aspect)) {
        return rect;
    }

    const anchorPoint = {
        nw: { x: rect.x, y: rect.y },
        ne: { x: rect.x + rect.width, y: rect.y },
        sw: { x: rect.x, y: rect.y + rect.height },
        se: { x: rect.x + rect.width, y: rect.y + rect.height },
    }[anchor];

    const maxWidth =
        anchor === "nw" || anchor === "sw"
            ? bounds.x + bounds.width - anchorPoint.x
            : anchorPoint.x - bounds.x;
    const maxHeight =
        anchor === "nw" || anchor === "ne"
            ? bounds.y + bounds.height - anchorPoint.y
            : anchorPoint.y - bounds.y;

    let width = Math.max(rect.width, rect.height * aspect);
    let height = width / aspect;

    if (width > maxWidth) {
        width = maxWidth;
        height = width / aspect;
    }
    if (height > maxHeight) {
        height = maxHeight;
        width = height * aspect;
    }

    if (width < minSize) {
        width = Math.min(minSize, maxWidth);
        height = width / aspect;
    }
    if (height < minSize) {
        height = Math.min(minSize, maxHeight);
        width = height * aspect;
    }

    const x = anchor === "nw" || anchor === "sw" ? anchorPoint.x : anchorPoint.x - width;
    const y = anchor === "nw" || anchor === "ne" ? anchorPoint.y : anchorPoint.y - height;

    return clampRect({ x, y, width, height }, bounds, 1);
}

/** Rotates a canvas by a multiple of 90° clockwise. */
export function rotateCanvas90(source: HTMLCanvasElement, degrees: number): HTMLCanvasElement {
    const turns = ((Math.round(degrees / 90) % 4) + 4) % 4;
    if (turns === 0) {
        return source;
    }

    const swapped = turns % 2 === 1;
    const width = swapped ? source.height : source.width;
    const height = swapped ? source.width : source.height;
    assertCanvasSize(width, height, "Output");

    const canvas = createCanvas(width, height);
    const context = canvas.getContext("2d");
    if (!context) {
        throw new Error("This browser cannot rotate the image.");
    }

    context.imageSmoothingEnabled = true;
    context.imageSmoothingQuality = "high";

    if (turns === 1) {
        context.translate(width, 0);
        context.rotate(Math.PI / 2);
    } else if (turns === 2) {
        context.translate(width, height);
        context.rotate(Math.PI);
    } else {
        context.translate(0, height);
        context.rotate((3 * Math.PI) / 2);
    }

    context.drawImage(source, 0, 0);

    return canvas;
}

export function flipCanvas(
    source: HTMLCanvasElement,
    axis: "horizontal" | "vertical",
): HTMLCanvasElement {
    const canvas = createCanvas(source.width, source.height);
    const context = canvas.getContext("2d");
    if (!context) {
        throw new Error("This browser cannot flip the image.");
    }

    if (axis === "horizontal") {
        context.translate(source.width, 0);
        context.scale(-1, 1);
    } else {
        context.translate(0, source.height);
        context.scale(1, -1);
    }

    context.drawImage(source, 0, 0);

    return canvas;
}

export function cropCanvas(
    source: HTMLCanvasElement,
    rect: CropRect,
    targetWidth: number | null,
    targetHeight: number | null,
    allowUpscale = false,
    background?: string,
): HTMLCanvasElement {
    const bounds: CropRect = { x: 0, y: 0, width: source.width, height: source.height };
    const safe = clampRect(rect, bounds, 1);

    let scale = 1;
    if (targetWidth && targetHeight) {
        scale = Math.min(targetWidth / safe.width, targetHeight / safe.height);
    } else if (targetWidth) {
        scale = targetWidth / safe.width;
    } else if (targetHeight) {
        scale = targetHeight / safe.height;
    }

    if (!allowUpscale) {
        scale = Math.min(1, scale);
    }

    const width = Math.max(1, Math.round(safe.width * scale));
    const height = Math.max(1, Math.round(safe.height * scale));
    assertCanvasSize(width, height, "Output");

    const canvas = createCanvas(width, height);
    const context = canvas.getContext("2d");
    if (!context) {
        throw new Error("This browser cannot crop the image.");
    }

    context.imageSmoothingEnabled = true;
    context.imageSmoothingQuality = "high";

    if (background) {
        context.fillStyle = background;
        context.fillRect(0, 0, width, height);
    }

    context.drawImage(source, safe.x, safe.y, safe.width, safe.height, 0, 0, width, height);

    return canvas;
}

export function getCroppedFileName(
    originalName: string,
    format: CropExportSettings["format"],
): string {
    const converted = getOutputFileName(originalName, format);
    const dot = converted.lastIndexOf(".");
    return `${converted.slice(0, dot)}-cropped${converted.slice(dot)}`;
}

export async function exportCrop(
    source: HTMLCanvasElement,
    originalName: string,
    rect: CropRect,
    settings: CropExportSettings,
    sourceSize = 0,
): Promise<CroppedImage> {
    const canvas = cropCanvas(
        source,
        rect,
        settings.targetWidth,
        settings.targetHeight,
        settings.allowUpscale,
        settings.format === "jpeg" ? "#ffffff" : undefined,
    );

    try {
        const blob = await encodeCanvas(canvas, settings.format, settings.quality);
        const preview = await createThumbnail(canvas, canvas.width, canvas.height).catch(
            () => null,
        );

        return {
            fileName: getCroppedFileName(originalName, settings.format),
            blob,
            previewBlob: preview?.blob ?? blob,
            width: canvas.width,
            height: canvas.height,
            size: blob.size,
            sourceSize,
        };
    } finally {
        canvas.width = 0;
        canvas.height = 0;
    }
}
