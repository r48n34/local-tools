import type { FrameFormat, FrameOutputMode, FrameSettings } from "../types/videoToImages.ts";
import { defaultZipName } from "./downloadFile.ts";
import { safeBaseName } from "./mediaFiles.ts";

export const MAX_FRAMES = 200;
export const MAX_SHEET_FRAMES = 64;
export const MAX_INTERVAL_SECONDS = 60;
export const MIN_INTERVAL_SECONDS = 0.1;

export const FRAME_WIDTH_OPTIONS = [1920, 1280, 854, 640, 480];
export const SHEET_TILE_WIDTH_OPTIONS = [240, 320, 480];
export const FRAME_QUALITY_OPTIONS = [95, 85, 70, 55];

export const FRAME_MIME_TYPES: Record<FrameFormat, string> = {
    jpg: "image/jpeg",
    png: "image/png",
    webp: "image/webp",
};

function decimal(value: number): string {
    return Number(value.toFixed(3)).toString();
}

function frameLimit(outputMode: FrameOutputMode): number {
    return outputMode === "sheet" ? MAX_SHEET_FRAMES : MAX_FRAMES;
}

export function frameRange(settings: FrameSettings, duration: number): number {
    const end = duration > 0 ? Math.min(settings.end, duration) : settings.end;
    return Math.max(0, end - settings.start);
}

export function frameRate(settings: FrameSettings, duration: number): number {
    const length = Math.max(0.1, frameRange(settings, duration));
    const rate =
        settings.sampling === "count"
            ? settings.count / length
            : 1 / Math.max(settings.interval, MIN_INTERVAL_SECONDS);
    return Number(Math.max(0.001, rate).toFixed(3));
}

export function estimateFrameCount(settings: FrameSettings, duration: number): number {
    const limit = frameLimit(settings.outputMode);
    if (settings.sampling === "count") {
        return Math.max(1, Math.min(settings.count, limit));
    }

    const length = frameRange(settings, duration);
    const count = Math.floor(length / Math.max(settings.interval, MIN_INTERVAL_SECONDS)) + 1;
    return Math.max(1, Math.min(count, limit));
}

export function jpegQuality(quality: number): number {
    const clamped = Math.min(100, Math.max(1, quality));
    return Math.min(31, Math.max(2, Math.round(31 - (clamped / 100) * 29)));
}

export function sheetGrid(count: number): { cols: number; rows: number } {
    const safe = Math.max(1, Math.min(count, MAX_SHEET_FRAMES));
    const cols = Math.ceil(Math.sqrt(safe));
    const rows = Math.ceil(safe / cols);
    return { cols, rows };
}

export function sortFrameNames(names: string[]): string[] {
    const indexOf = (name: string) => Number(name.match(/(\d+)(?:\.[a-zA-Z0-9]+)?$/)?.[1] ?? 0);
    return [...names].sort((left, right) => indexOf(left) - indexOf(right));
}

function qualityArgs(settings: FrameSettings): string[] {
    if (settings.format === "jpg") {
        return ["-q:v", String(jpegQuality(settings.quality))];
    }
    if (settings.format === "webp") {
        return [
            "-c:v",
            "libwebp",
            "-quality",
            String(Math.min(100, Math.max(1, Math.round(settings.quality)))),
        ];
    }
    return [];
}

export function validateFrameSettings(settings: FrameSettings, duration: number): void {
    if (!Number.isFinite(settings.start) || !Number.isFinite(settings.end)) {
        throw new Error("Choose a valid frame range.");
    }
    if (settings.start < 0) {
        throw new Error("The start time cannot be negative.");
    }
    if (settings.end - settings.start < 0.1) {
        throw new Error("Choose a range of at least 0.1 seconds.");
    }
    if (duration > 0 && settings.end > duration + 0.05) {
        throw new Error("The range is outside the video.");
    }
    if (!Number.isFinite(settings.quality) || settings.quality < 1 || settings.quality > 100) {
        throw new Error("Choose a quality between 1 and 100.");
    }

    if (settings.outputMode === "frames") {
        if (!["jpg", "png", "webp"].includes(settings.format)) {
            throw new Error("Choose JPEG, PNG, or WebP output.");
        }
        if (
            settings.width !== null &&
            (!Number.isInteger(settings.width) || !FRAME_WIDTH_OPTIONS.includes(settings.width))
        ) {
            throw new Error("Choose a supported frame width.");
        }
        if (settings.sampling === "interval") {
            if (
                !Number.isFinite(settings.interval) ||
                settings.interval < MIN_INTERVAL_SECONDS ||
                settings.interval > MAX_INTERVAL_SECONDS
            ) {
                throw new Error(
                    `Choose an interval between ${MIN_INTERVAL_SECONDS} and ${MAX_INTERVAL_SECONDS} seconds.`,
                );
            }
        } else if (
            !Number.isInteger(settings.count) ||
            settings.count < 1 ||
            settings.count > MAX_FRAMES
        ) {
            throw new Error(`Choose between 1 and ${MAX_FRAMES} frames.`);
        }
        return;
    }

    if (!Number.isInteger(settings.count) || settings.count < 1) {
        throw new Error("A contact sheet needs at least one tile.");
    }
    if (settings.count > MAX_SHEET_FRAMES) {
        throw new Error(`A contact sheet can hold at most ${MAX_SHEET_FRAMES} tiles.`);
    }
    if (!SHEET_TILE_WIDTH_OPTIONS.includes(settings.tileWidth)) {
        throw new Error("Choose a supported tile width.");
    }
}

export function buildFrameCommand(
    settings: FrameSettings,
    duration: number,
    inputPath: string,
    outputPattern: string,
): string[] {
    if (!inputPath || !outputPattern) {
        throw new Error("Input and output paths are required");
    }

    const filters = [`fps=${frameRate(settings, duration)}`];
    if (settings.width !== null) {
        filters.push(`scale=${settings.width}:-2:flags=lanczos`);
    }

    const frameLimitValue =
        settings.sampling === "count" ? Math.min(settings.count, MAX_FRAMES) : MAX_FRAMES;

    return [
        "-ss",
        decimal(settings.start),
        "-i",
        inputPath,
        "-t",
        decimal(settings.end - settings.start),
        "-vf",
        filters.join(","),
        "-frames:v",
        String(frameLimitValue),
        ...qualityArgs(settings),
        "-an",
        "-f",
        "image2",
        outputPattern,
    ];
}

export function buildSheetCommand(
    settings: FrameSettings,
    duration: number,
    inputPath: string,
    outputPath: string,
): string[] {
    if (!inputPath || !outputPath) {
        throw new Error("Input and output paths are required");
    }

    const { cols, rows } = sheetGrid(settings.count);
    const filters = [
        `fps=${frameRate(settings, duration)}`,
        `scale=${settings.tileWidth}:-2:flags=lanczos`,
        `tile=${cols}x${rows}`,
    ];

    return [
        "-ss",
        decimal(settings.start),
        "-i",
        inputPath,
        "-t",
        decimal(settings.end - settings.start),
        "-vf",
        filters.join(","),
        "-frames:v",
        "1",
        ...qualityArgs(settings),
        outputPath,
    ];
}

export function getFrameMimeType(format: FrameFormat): string {
    return FRAME_MIME_TYPES[format];
}

export function getFrameZipName(sourceName: string, date = new Date()): string {
    return defaultZipName(`${safeBaseName(sourceName)}-frames`, date);
}

export function getSheetName(sourceName: string, format: FrameFormat): string {
    return `${safeBaseName(sourceName)}-contact-sheet.${format}`;
}
