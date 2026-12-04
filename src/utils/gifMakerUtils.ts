import type { GifDither, GifOutputFormat, GifSettings } from "../types/gifMaker.ts";
import { getAudioDownloadName } from "./audioExtractorUtils.ts";

export const GIF_MAX_SECONDS = 60;
export const GIF_LONG_SECONDS = 20;

export const GIF_FPS_OPTIONS = [10, 12, 15, 20, 25];
export const GIF_WIDTH_OPTIONS = [320, 480, 640, 800];
export const GIF_COLOR_OPTIONS = [64, 128, 256];
export const WEBP_QUALITY_OPTIONS = [60, 75, 80, 90];
export const GIF_DITHER_OPTIONS: GifDither[] = ["bayer", "floyd_steinberg", "none"];

/** The webp muxer treats 0 as "loop forever"; verify this value in a smoke test. */
const WEBP_LOOP_ONCE = 1;

function decimal(value: number): string {
    return Number(value.toFixed(3)).toString();
}

function scaleFilter(settings: GifSettings): string {
    return `scale=${settings.width}:-2:flags=lanczos`;
}

export function validateGifSettings(settings: GifSettings, duration: number): void {
    if (settings.format !== "gif" && settings.format !== "webp") {
        throw new Error("Choose GIF or WebP output.");
    }
    if (!Number.isFinite(settings.start) || !Number.isFinite(settings.end)) {
        throw new Error("Choose a valid clip range.");
    }
    if (settings.start < 0) {
        throw new Error("The start time cannot be negative.");
    }

    const length = settings.end - settings.start;
    if (length < 0.1) {
        throw new Error("Choose a clip of at least 0.1 seconds.");
    }
    if (length > GIF_MAX_SECONDS) {
        throw new Error(`Keep animations under ${GIF_MAX_SECONDS} seconds.`);
    }
    if (duration > 0 && settings.end > duration + 0.05) {
        throw new Error("The clip range is outside the video.");
    }

    if (!GIF_FPS_OPTIONS.includes(settings.fps)) {
        throw new Error("Choose a supported frame rate.");
    }
    if (!GIF_WIDTH_OPTIONS.includes(settings.width)) {
        throw new Error("Choose a supported width.");
    }
    if (settings.format === "gif") {
        if (!GIF_COLOR_OPTIONS.includes(settings.colors)) {
            throw new Error("Choose a supported color count.");
        }
        if (!GIF_DITHER_OPTIONS.includes(settings.dither)) {
            throw new Error("Choose a supported dithering method.");
        }
    }
    if (settings.format === "webp" && !WEBP_QUALITY_OPTIONS.includes(settings.webpQuality)) {
        throw new Error("Choose a supported WebP quality.");
    }
}

export function gifRangeWarning(settings: GifSettings): string | null {
    const length = settings.end - settings.start;
    if (length <= GIF_LONG_SECONDS) {
        return null;
    }
    return `Clips longer than ${GIF_LONG_SECONDS} seconds take a while in the browser and usually produce large files. Consider lowering the width or frame rate.`;
}

export function buildPaletteCommand(
    settings: GifSettings,
    inputPath: string,
    palettePath: string,
): string[] {
    if (!inputPath || !palettePath) {
        throw new Error("Input and output paths are required");
    }
    const length = settings.end - settings.start;

    return [
        "-ss",
        decimal(settings.start),
        "-i",
        inputPath,
        "-vf",
        `fps=${settings.fps},${scaleFilter(settings)},palettegen=max_colors=${settings.colors}:stats_mode=diff`,
        "-t",
        decimal(length),
        palettePath,
    ];
}

export function buildGifCommand(
    settings: GifSettings,
    inputPath: string,
    palettePath: string,
    outputPath: string,
): string[] {
    if (!inputPath || !palettePath || !outputPath) {
        throw new Error("Input and output paths are required");
    }
    const length = settings.end - settings.start;

    return [
        "-ss",
        decimal(settings.start),
        "-i",
        inputPath,
        "-i",
        palettePath,
        "-filter_complex",
        `[0:v]fps=${settings.fps},${scaleFilter(settings)}[scaled];[scaled][1:v]paletteuse=dither=${settings.dither}:diff_mode=rectangle`,
        "-t",
        decimal(length),
        "-loop",
        settings.loop ? "0" : "-1",
        "-f",
        "gif",
        outputPath,
    ];
}

export function buildWebpCommand(
    settings: GifSettings,
    inputPath: string,
    outputPath: string,
): string[] {
    if (!inputPath || !outputPath) {
        throw new Error("Input and output paths are required");
    }
    const length = settings.end - settings.start;

    return [
        "-ss",
        decimal(settings.start),
        "-i",
        inputPath,
        "-vf",
        `fps=${settings.fps},${scaleFilter(settings)}`,
        "-t",
        decimal(length),
        "-c:v",
        "libwebp_anim",
        "-quality",
        String(settings.webpQuality),
        "-compression_level",
        "4",
        "-loop",
        settings.loop ? "0" : String(WEBP_LOOP_ONCE),
        "-an",
        "-f",
        "webp",
        outputPath,
    ];
}

export function getGifMimeType(format: GifOutputFormat): string {
    return format === "gif" ? "image/gif" : "image/webp";
}

export function getGifExportName(sourceName: string, format: GifOutputFormat): string {
    return getAudioDownloadName(sourceName, format);
}
