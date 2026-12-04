import type { QuickTrimContainer, QuickTrimMode, QuickTrimRange } from "../types/quickTrim.ts";
import { getTrimmedDownloadName } from "./audioExtractorUtils.ts";
import { replaceExtension, resolveContainerOutput } from "./mediaFiles.ts";

export const MIN_TRIM_SECONDS = 0.1;

function decimal(value: number): string {
    return Number(value.toFixed(3)).toString();
}

export function validateQuickTrimRange(range: QuickTrimRange, duration: number): QuickTrimRange {
    if (!Number.isFinite(range.start) || !Number.isFinite(range.end)) {
        throw new Error("Choose a valid trim range.");
    }
    if (range.start < 0) {
        throw new Error("The start time cannot be negative.");
    }

    const safeDuration = Number.isFinite(duration) && duration > 0 ? duration : 0;
    const start = safeDuration > 0 ? Math.min(range.start, safeDuration) : range.start;
    const end = safeDuration > 0 ? Math.min(range.end, safeDuration) : range.end;

    if (end - start < MIN_TRIM_SECONDS) {
        throw new Error("Choose a range of at least 0.1 seconds.");
    }

    return { start, end };
}

export function resolveQuickTrimOutput(
    container: QuickTrimContainer,
    sourceName: string,
    mode: QuickTrimMode,
): { extension: string; mimeType: string } {
    const output = resolveContainerOutput(container, sourceName);
    // H.264/AAC cannot be stored in WebM, so precise cuts always land in MP4.
    if (mode === "precise" && output.extension === "webm") {
        return { extension: "mp4", mimeType: "video/mp4" };
    }
    return output;
}

export interface QuickTrimCommandOptions {
    range: QuickTrimRange;
    mode: QuickTrimMode;
    extension: string;
    inputPath: string;
    outputPath: string;
}

export function buildQuickTrimCommand(options: QuickTrimCommandOptions): string[] {
    const { range, mode, extension, inputPath, outputPath } = options;
    if (!inputPath || !outputPath) {
        throw new Error("Input and output paths are required");
    }

    const duration = range.end - range.start;
    if (!Number.isFinite(duration) || duration < MIN_TRIM_SECONDS) {
        throw new Error("Choose a range of at least 0.1 seconds.");
    }

    const args = ["-ss", decimal(range.start), "-i", inputPath, "-t", decimal(duration)];
    const isQuickTime = extension === "mp4" || extension === "mov";

    if (mode === "copy") {
        args.push(
            "-map",
            "0:v:0",
            "-map",
            "0:a?",
            "-c",
            "copy",
            "-avoid_negative_ts",
            "make_zero",
            "-map_metadata",
            "-1",
        );
        if (isQuickTime) {
            args.push("-movflags", "+faststart");
        }
        args.push(outputPath);
        return args;
    }

    args.push(
        "-map",
        "0:v:0",
        "-map",
        "0:a?",
        "-c:v",
        "libx264",
        "-preset",
        "ultrafast",
        "-crf",
        "23",
        "-pix_fmt",
        "yuv420p",
        "-c:a",
        "aac",
        "-b:a",
        "128k",
        "-map_metadata",
        "-1",
    );
    if (isQuickTime) {
        args.push("-movflags", "+faststart");
    }
    args.push(outputPath);
    return args;
}

export function getQuickTrimName(
    sourceName: string,
    start: number,
    end: number,
    extension: string,
): string {
    return getTrimmedDownloadName(replaceExtension(sourceName, extension), start, end);
}
