import type {
    WatermarkBatchOptions,
    WatermarkBatchResult,
    WatermarkedImage,
    WatermarkFailure,
    WatermarkPosition,
    WatermarkSettings,
} from "../types/imageWatermark";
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

const MAX_LINES = 5;
const MIN_FONT_PX = 8;
const LINE_HEIGHT_RATIO = 1.2;
const MAX_TEXT_WIDTH_RATIO = 0.9;

function clamp(value: number, min: number, max: number): number {
    if (!Number.isFinite(value)) {
        return min;
    }
    return Math.min(max, Math.max(min, value));
}

function toRadians(degrees: number): number {
    return (degrees * Math.PI) / 180;
}

export function splitTextLines(text: string): string[] {
    if (!text.trim()) {
        return [];
    }

    return text
        .replace(/\r\n?/g, "\n")
        .split("\n")
        .slice(0, MAX_LINES)
        .filter((line, index, lines) => line.trim().length > 0 || index < lines.length - 1);
}

export function resolveFontPx(shortSide: number, sizePct: number): number {
    const raw = Math.round((shortSide * clamp(sizePct, 1, 30)) / 100);
    const maxPx = Math.max(MIN_FONT_PX, Math.floor(shortSide / 2));
    return Math.max(MIN_FONT_PX, Math.min(raw, maxPx));
}

function applyFont(context: CanvasRenderingContext2D, fontSize: number, family: string): void {
    context.font = `600 ${fontSize}px ${family}`;
}

interface TextLayout {
    fontSize: number;
    lineHeight: number;
    blockWidth: number;
    blockHeight: number;
}

function measureLayout(
    context: CanvasRenderingContext2D,
    lines: string[],
    fontSize: number,
    family: string,
): TextLayout {
    applyFont(context, fontSize, family);
    const widths = lines.map((line) => context.measureText(line).width || 0);
    const blockWidth = Math.max(1, ...widths);
    const lineHeight = Math.max(1, Math.round(fontSize * LINE_HEIGHT_RATIO));

    return {
        fontSize,
        lineHeight,
        blockWidth,
        blockHeight: Math.max(1, lines.length * lineHeight),
    };
}

/**
 * Shrinks the font until the widest line fits the allowed width. Returns the
 * layout that both the preview and the export use.
 */
export function resolveTextLayout(
    context: CanvasRenderingContext2D,
    lines: string[],
    fontSize: number,
    family: string,
    maxWidth: number,
): TextLayout {
    let layout = measureLayout(context, lines, fontSize, family);

    if (maxWidth > 0 && layout.blockWidth > maxWidth) {
        const shrunk = Math.max(
            MIN_FONT_PX,
            Math.floor(layout.fontSize * (maxWidth / layout.blockWidth)),
        );
        layout = measureLayout(context, lines, shrunk, family);
    }

    return layout;
}

export interface AnchorCenter {
    x: number;
    y: number;
}

/**
 * Places the rotated text block inside the margin. Half extents are the
 * rotated bounding box, so a 45° watermark never pokes out of the image.
 */
export function resolveAnchorCenter(
    position: Exclude<WatermarkPosition, "tile">,
    width: number,
    height: number,
    halfWidth: number,
    halfHeight: number,
    margin: number,
): AnchorCenter {
    const column = position.endsWith("left")
        ? "left"
        : position.endsWith("right")
          ? "right"
          : "center";
    const row = position.startsWith("top")
        ? "top"
        : position.startsWith("bottom")
          ? "bottom"
          : "center";

    const x =
        column === "left"
            ? margin + halfWidth
            : column === "right"
              ? width - margin - halfWidth
              : width / 2;
    const y =
        row === "top"
            ? margin + halfHeight
            : row === "bottom"
              ? height - margin - halfHeight
              : height / 2;

    return {
        x: Math.min(width - halfWidth, Math.max(halfWidth, x)),
        y: Math.min(height - halfHeight, Math.max(halfHeight, y)),
    };
}

function colorIsLight(hex: string): boolean {
    const value = hex.replace("#", "").trim();
    const normalized =
        value.length === 3
            ? value
                  .split("")
                  .map((part) => `${part}${part}`)
                  .join("")
            : value;

    if (!/^[0-9a-f]{6}$/i.test(normalized)) {
        return false;
    }

    const red = parseInt(normalized.slice(0, 2), 16);
    const green = parseInt(normalized.slice(2, 4), 16);
    const blue = parseInt(normalized.slice(4, 6), 16);
    const luminance = (0.299 * red + 0.587 * green + 0.114 * blue) / 255;

    return luminance > 0.6;
}

function drawTextLines(
    context: CanvasRenderingContext2D,
    lines: string[],
    lineHeight: number,
    settings: WatermarkSettings,
): void {
    const outlineColor = colorIsLight(settings.color)
        ? "rgba(0, 0, 0, 0.78)"
        : "rgba(255, 255, 255, 0.82)";

    context.textAlign = "center";
    context.textBaseline = "middle";
    context.fillStyle = settings.color;
    context.strokeStyle = outlineColor;
    context.lineWidth = Math.max(1, lineHeight / 14);

    if (settings.outline) {
        context.lineJoin = "round";
    }

    const offset = ((lines.length - 1) * lineHeight) / 2;

    for (const [index, line] of lines.entries()) {
        const y = index * lineHeight - offset;

        if (settings.outline) {
            context.strokeText(line, 0, y);
        }
        context.fillText(line, 0, y);
    }
}

function drawShadow(
    context: CanvasRenderingContext2D,
    fontSize: number,
    settings: WatermarkSettings,
): void {
    if (!settings.shadow) {
        context.shadowColor = "transparent";
        context.shadowBlur = 0;
        return;
    }

    context.shadowColor = "rgba(0, 0, 0, 0.55)";
    context.shadowBlur = Math.max(2, Math.round(fontSize / 6));
    context.shadowOffsetX = 1;
    context.shadowOffsetY = 1;
}

/**
 * Draws the watermark directly on a canvas context. All sizes are relative to
 * the canvas, so a 900 px preview and a 9000 px export look identical.
 */
export function drawWatermark(
    context: CanvasRenderingContext2D,
    width: number,
    height: number,
    settings: WatermarkSettings,
): void {
    const lines = splitTextLines(settings.text);
    if (lines.length === 0 || width <= 0 || height <= 0) {
        return;
    }

    const shortSide = Math.min(width, height);
    const margin = Math.round(shortSide * 0.04);
    const initialFont = resolveFontPx(shortSide, settings.fontSizePct);
    const maxWidth =
        settings.position === "tile" ? Number.POSITIVE_INFINITY : width * MAX_TEXT_WIDTH_RATIO;
    const layout = resolveTextLayout(context, lines, initialFont, settings.fontFamily, maxWidth);

    context.save();
    context.globalAlpha = clamp(settings.opacity, 0, 100) / 100;
    drawShadow(context, layout.fontSize, settings);

    const angle = toRadians(clamp(settings.rotation, -90, 90));

    if (settings.position === "tile") {
        const gap = Math.max(
            Math.round(shortSide * 0.05),
            Math.round((shortSide * clamp(settings.tileSpacingPct, 5, 100)) / 100),
        );
        const stepX = Math.max(24, layout.blockWidth + gap);
        const stepY = Math.max(24, layout.blockHeight + gap);

        for (let row = 0; row * stepY < height + stepY; row++) {
            const offsetX = row % 2 === 0 ? 0 : stepX / 2;
            for (let x = offsetX; x < width + stepX; x += stepX) {
                context.save();
                context.translate(x, row * stepY);
                context.rotate(angle);
                drawTextLines(context, lines, layout.lineHeight, settings);
                context.restore();
            }
        }
    } else {
        const halfWidth =
            (Math.abs(Math.cos(angle)) * layout.blockWidth +
                Math.abs(Math.sin(angle)) * layout.blockHeight) /
            2;
        const halfHeight =
            (Math.abs(Math.sin(angle)) * layout.blockWidth +
                Math.abs(Math.cos(angle)) * layout.blockHeight) /
            2;
        const center = resolveAnchorCenter(
            settings.position,
            width,
            height,
            halfWidth,
            halfHeight,
            margin,
        );

        context.translate(center.x, center.y);
        context.rotate(angle);
        drawTextLines(context, lines, layout.lineHeight, settings);
    }

    context.restore();
}

export function getWatermarkedFileName(
    originalName: string,
    format: WatermarkSettings["format"],
): string {
    const converted = getOutputFileName(originalName, format);
    const dot = converted.lastIndexOf(".");
    return `${converted.slice(0, dot)}-watermarked${converted.slice(dot)}`;
}

export async function watermarkImage(
    file: File,
    settings: WatermarkSettings,
): Promise<WatermarkedImage> {
    if (!settings.text.trim()) {
        throw new Error("Enter watermark text first.");
    }

    const decoded = await decodeImageFile(file);
    let canvas: HTMLCanvasElement | null = null;

    try {
        assertCanvasSize(decoded.width, decoded.height, "Image");
        canvas = renderToCanvas(
            decoded,
            decoded.width,
            decoded.height,
            settings.format === "jpeg" ? "#ffffff" : undefined,
        );

        const context = canvas.getContext("2d");
        if (!context) {
            throw new Error("This browser cannot draw the watermark.");
        }

        drawWatermark(context, canvas.width, canvas.height, settings);
        const blob = await encodeCanvas(canvas, settings.format, settings.quality);
        // A preview failure must not cost the user the watermarked image.
        const preview = await createThumbnail(canvas, canvas.width, canvas.height).catch(
            () => null,
        );

        return {
            fileName: getWatermarkedFileName(file.name, settings.format),
            blob,
            previewBlob: preview?.blob ?? blob,
            width: canvas.width,
            height: canvas.height,
            size: blob.size,
            sourceSize: file.size,
        };
    } finally {
        if (canvas) {
            canvas.width = 0;
            canvas.height = 0;
        }
        decoded.release();
    }
}

export async function watermarkImages(
    files: File[],
    settings: WatermarkSettings,
    options: WatermarkBatchOptions = {},
): Promise<WatermarkBatchResult> {
    const total = files.length;
    const watermarked: (WatermarkedImage | undefined)[] = Array.from({ length: total });
    const failures: WatermarkFailure[] = [];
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
                const image = await watermarkImage(files[index], settings);
                image.fileName = makeUniqueFileName(image.fileName, usedNames);
                watermarked[index] = image;
            } catch (error) {
                failures.push({
                    fileName: files[index].name,
                    message: toErrorMessage(error, "The watermark could not be applied."),
                });
            } finally {
                completed += 1;
                onProgress?.(completed, total);
            }
        }
    }

    await Promise.all(Array.from({ length: workerCount }, () => worker()));

    return {
        images: watermarked.filter((image): image is WatermarkedImage => image !== undefined),
        failures,
        aborted: signal?.aborted ?? false,
    };
}
