import type { AudioSegment, SilenceDetectOptions } from "../types/audioCutter.ts";
import type { AudioFormatId } from "../types/audioExtractor.ts";
import { getAudioFormat } from "./audioExtractorUtils.ts";

export const MIN_CUT_DURATION = 0.1;
export const MAX_SPLIT_PARTS = 50;

const INVALID_FILE_NAME_CHARACTERS = /[<>:"/\\|?*\p{Cc}]/gu;
const SILENCE_START_RE = /silence_start:\s*(-?\d+(?:\.\d+)?)/;
const SILENCE_END_RE = /silence_end:\s*(-?\d+(?:\.\d+)?)/;

function decimal(value: number): string {
    return Number(value.toFixed(3)).toString();
}

function isValidQuality(formatId: AudioFormatId, quality: string): boolean {
    const format = getAudioFormat(formatId);
    if (format.qualities.length === 0) {
        return quality === "";
    }
    return format.qualities.some((option) => option.value === quality);
}

function codecArgs(formatId: AudioFormatId, quality: string): string[] {
    switch (formatId) {
        case "mp3":
            return ["-c:a", "libmp3lame", "-b:a", `${quality}k`, "-ar", "48000", "-ac", "2"];
        case "m4a":
            return [
                "-c:a",
                "aac",
                "-b:a",
                `${quality}k`,
                "-ar",
                "48000",
                "-ac",
                "2",
                "-movflags",
                "+faststart",
            ];
        case "wav":
            return ["-c:a", "pcm_s16le"];
        case "ogg":
            return ["-c:a", "libvorbis", "-q:a", quality, "-ar", "48000", "-ac", "2"];
        case "flac":
            return ["-c:a", "flac", "-compression_level", quality];
    }
}

export function buildEqualDurationSegments(
    totalDuration: number,
    chunkSeconds: number,
): AudioSegment[] {
    if (
        !Number.isFinite(totalDuration) ||
        totalDuration < MIN_CUT_DURATION ||
        !Number.isFinite(chunkSeconds) ||
        chunkSeconds < MIN_CUT_DURATION
    ) {
        return [];
    }

    const segments: AudioSegment[] = [];
    let cursor = 0;
    let index = 0;

    while (cursor < totalDuration - 0.01 && segments.length < MAX_SPLIT_PARTS) {
        const end = Math.min(totalDuration, cursor + chunkSeconds);
        if (end - cursor >= MIN_CUT_DURATION) {
            segments.push({
                index,
                start: Number(cursor.toFixed(3)),
                end: Number(end.toFixed(3)),
            });
            index += 1;
        }
        cursor = end;
    }

    return segments;
}

export function buildEqualPartsSegments(totalDuration: number, partCount: number): AudioSegment[] {
    if (!Number.isFinite(totalDuration) || totalDuration < MIN_CUT_DURATION) {
        return [];
    }
    const clampedParts = Math.min(MAX_SPLIT_PARTS, Math.max(1, Math.floor(partCount)));
    const chunk = totalDuration / clampedParts;
    if (chunk < MIN_CUT_DURATION) {
        return [];
    }

    const segments: AudioSegment[] = [];
    for (let index = 0; index < clampedParts; index += 1) {
        const start = index * chunk;
        const end = index === clampedParts - 1 ? totalDuration : (index + 1) * chunk;
        segments.push({
            index,
            start: Number(start.toFixed(3)),
            end: Number(end.toFixed(3)),
        });
    }
    return segments;
}

export function buildMarkerSegments(totalDuration: number, markers: number[]): AudioSegment[] {
    if (!Number.isFinite(totalDuration) || totalDuration < MIN_CUT_DURATION) {
        return [];
    }

    const sorted = [...markers]
        .filter((value) => Number.isFinite(value) && value > 0.05 && value < totalDuration - 0.05)
        .sort((a, b) => a - b);

    const boundaries: number[] = [0];
    for (const marker of sorted) {
        const last = boundaries[boundaries.length - 1];
        if (marker - last >= MIN_CUT_DURATION) {
            boundaries.push(Number(marker.toFixed(3)));
        }
    }
    if (totalDuration - boundaries[boundaries.length - 1] >= MIN_CUT_DURATION) {
        boundaries.push(Number(totalDuration.toFixed(3)));
    } else if (boundaries.length > 1) {
        boundaries[boundaries.length - 1] = Number(totalDuration.toFixed(3));
    }

    const segments: AudioSegment[] = [];
    for (let index = 0; index < boundaries.length - 1; index += 1) {
        const start = boundaries[index];
        const end = boundaries[index + 1];
        if (end - start >= MIN_CUT_DURATION) {
            segments.push({ index: segments.length, start, end });
        }
    }

    return segments.slice(0, MAX_SPLIT_PARTS);
}

/**
 * Parses FFmpeg `silencedetect` logs into non-silent audio segments.
 */
export function parseSilenceDetectLogs(
    lines: string[],
    totalDuration: number,
    minSegmentSec = 0.5,
): AudioSegment[] {
    if (!Number.isFinite(totalDuration) || totalDuration < MIN_CUT_DURATION) {
        return [];
    }

    const silences: Array<{ start: number; end: number }> = [];
    let pendingStart: number | null = null;

    for (const line of lines) {
        const startMatch = SILENCE_START_RE.exec(line);
        if (startMatch) {
            pendingStart = Math.max(0, Number(startMatch[1]));
            continue;
        }
        const endMatch = SILENCE_END_RE.exec(line);
        if (endMatch) {
            const end = Math.min(totalDuration, Math.max(0, Number(endMatch[1])));
            const start = pendingStart ?? 0;
            if (end > start) {
                silences.push({ start, end });
            }
            pendingStart = null;
        }
    }

    if (pendingStart !== null && pendingStart < totalDuration) {
        silences.push({ start: pendingStart, end: totalDuration });
    }

    const minDur = Math.max(MIN_CUT_DURATION, minSegmentSec);
    if (silences.length === 0) {
        return [{ index: 0, start: 0, end: Number(totalDuration.toFixed(3)) }];
    }

    const segments: AudioSegment[] = [];
    let cursor = 0;

    for (const silence of silences) {
        if (silence.start - cursor >= minDur) {
            segments.push({
                index: segments.length,
                start: Number(cursor.toFixed(3)),
                end: Number(silence.start.toFixed(3)),
            });
        }
        cursor = Math.max(cursor, silence.end);
    }

    if (totalDuration - cursor >= minDur) {
        segments.push({
            index: segments.length,
            start: Number(cursor.toFixed(3)),
            end: Number(totalDuration.toFixed(3)),
        });
    }

    return segments.slice(0, MAX_SPLIT_PARTS);
}

export function buildSilenceDetectCommand(
    inputPath: string,
    options: SilenceDetectOptions,
): string[] {
    if (!inputPath) {
        throw new Error("Input path is required");
    }
    const noise = Math.min(-5, Math.max(-70, Math.round(options.noiseDb)));
    const minSilence = Math.min(10, Math.max(0.1, options.minSilenceSec));
    return [
        "-i",
        inputPath,
        "-af",
        `silencedetect=noise=${noise}dB:d=${decimal(minSilence)}`,
        "-f",
        "null",
        "-",
    ];
}

export interface KeepCutCommandOptions {
    inputPath: string;
    outputPath: string;
    start: number;
    end: number;
    fadeInSec: number;
    fadeOutSec: number;
    formatId: AudioFormatId;
    quality: string;
}

export function buildKeepCutCommand(options: KeepCutCommandOptions): string[] {
    const { inputPath, outputPath, start, end, fadeInSec, fadeOutSec, formatId, quality } = options;
    if (!inputPath || !outputPath) {
        throw new Error("Input and output paths are required");
    }
    if (
        !Number.isFinite(start) ||
        !Number.isFinite(end) ||
        start < 0 ||
        end - start < MIN_CUT_DURATION
    ) {
        throw new Error("Choose a selection of at least 0.1 seconds.");
    }

    const format = getAudioFormat(formatId);
    if (!isValidQuality(formatId, quality)) {
        throw new Error(`Unsupported ${format.label} quality: ${quality}`);
    }

    const duration = end - start;
    const filters: string[] = [];
    const safeFadeIn = Math.min(Math.max(0, fadeInSec), duration / 2);
    const safeFadeOut = Math.min(Math.max(0, fadeOutSec), duration / 2);

    if (safeFadeIn > 0.01) {
        filters.push(`afade=t=in:st=0:d=${decimal(safeFadeIn)}`);
    }
    if (safeFadeOut > 0.01) {
        const fadeOutStart = Math.max(0, duration - safeFadeOut);
        filters.push(`afade=t=out:st=${decimal(fadeOutStart)}:d=${decimal(safeFadeOut)}`);
    }

    const args = [
        "-ss",
        decimal(start),
        "-i",
        inputPath,
        "-t",
        decimal(duration),
        "-map",
        "0:a:0",
        "-vn",
    ];

    if (filters.length > 0) {
        args.push("-af", filters.join(","));
    }

    args.push(...codecArgs(formatId, quality), outputPath);
    return args;
}

export interface RemoveMiddleCommandOptions {
    inputPath: string;
    outputPath: string;
    cutStart: number;
    cutEnd: number;
    totalDuration: number;
    fadeInSec: number;
    fadeOutSec: number;
    formatId: AudioFormatId;
    quality: string;
}

export function buildRemoveMiddleCommand(options: RemoveMiddleCommandOptions): string[] {
    const {
        inputPath,
        outputPath,
        cutStart,
        cutEnd,
        totalDuration,
        fadeInSec,
        fadeOutSec,
        formatId,
        quality,
    } = options;

    if (!inputPath || !outputPath) {
        throw new Error("Input and output paths are required");
    }
    if (
        !Number.isFinite(cutStart) ||
        !Number.isFinite(cutEnd) ||
        !Number.isFinite(totalDuration) ||
        cutStart < 0 ||
        cutEnd <= cutStart
    ) {
        throw new Error("Choose a valid range to remove.");
    }

    const hasBefore = cutStart >= MIN_CUT_DURATION;
    const hasAfter = totalDuration - cutEnd >= MIN_CUT_DURATION;

    if (!hasBefore && !hasAfter) {
        throw new Error("Cannot remove the entire audio clip — leave at least 0.1 seconds.");
    }

    if (!hasBefore) {
        return buildKeepCutCommand({
            inputPath,
            outputPath,
            start: cutEnd,
            end: totalDuration,
            fadeInSec,
            fadeOutSec,
            formatId,
            quality,
        });
    }

    if (!hasAfter) {
        return buildKeepCutCommand({
            inputPath,
            outputPath,
            start: 0,
            end: cutStart,
            fadeInSec,
            fadeOutSec,
            formatId,
            quality,
        });
    }

    const format = getAudioFormat(formatId);
    if (!isValidQuality(formatId, quality)) {
        throw new Error(`Unsupported ${format.label} quality: ${quality}`);
    }

    const remainingDuration = cutStart + (totalDuration - cutEnd);
    const safeFadeIn = Math.min(Math.max(0, fadeInSec), remainingDuration / 2);
    const safeFadeOut = Math.min(Math.max(0, fadeOutSec), remainingDuration / 2);

    const postFilters: string[] = [];
    if (safeFadeIn > 0.01) {
        postFilters.push(`afade=t=in:st=0:d=${decimal(safeFadeIn)}`);
    }
    if (safeFadeOut > 0.01) {
        postFilters.push(
            `afade=t=out:st=${decimal(Math.max(0, remainingDuration - safeFadeOut))}:d=${decimal(safeFadeOut)}`,
        );
    }

    const graphParts = [
        `[0:a:0]atrim=start=0:end=${decimal(cutStart)},asetpts=PTS-STARTPTS[a0]`,
        `[0:a:0]atrim=start=${decimal(cutEnd)}:end=${decimal(totalDuration)},asetpts=PTS-STARTPTS[a1]`,
        postFilters.length > 0
            ? `[a0][a1]concat=n=2:v=0:a=1,${postFilters.join(",")}[aout]`
            : "[a0][a1]concat=n=2:v=0:a=1[aout]",
    ];

    return [
        "-i",
        inputPath,
        "-filter_complex",
        graphParts.join(";"),
        "-map",
        "[aout]",
        "-vn",
        ...codecArgs(formatId, quality),
        outputPath,
    ];
}

export function getCutterOutputName(sourceName: string, suffix: string, extension: string): string {
    const baseName = sourceName.replace(/\.[^/.]+$/, "").trim();
    const safeName = baseName.replace(INVALID_FILE_NAME_CHARACTERS, "_").replace(/[. ]+$/g, "");
    const safeExtension = extension.replace(/^\./, "").trim();
    return `${safeName || "audio"}-${suffix}${safeExtension ? `.${safeExtension}` : ""}`;
}

export function getSegmentFileName(
    sourceName: string,
    index: number,
    total: number,
    extension: string,
): string {
    const width = Math.max(2, String(total).length);
    const partLabel = `part-${String(index + 1).padStart(width, "0")}`;
    return getCutterOutputName(sourceName, partLabel, extension);
}
