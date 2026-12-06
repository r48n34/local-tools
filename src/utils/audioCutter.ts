import type {
    AudioCutterCallbacks,
    AudioCutterExportOptions,
    AudioCutterSegmentResult,
    AudioSegment,
    SilenceDetectOptions,
} from "../types/audioCutter.ts";
import { getAudioFormat } from "./audioExtractorUtils.ts";
import {
    buildKeepCutCommand,
    buildRemoveMiddleCommand,
    buildSilenceDetectCommand,
    getCutterOutputName,
    getSegmentFileName,
    parseSilenceDetectLogs,
} from "./audioCutterUtils.ts";
import { createMediaEngine } from "./ffmpegEngine.ts";
import { MAX_MEDIA_FILE_SIZE } from "./mediaFiles.ts";
import { describeFfmpegFailure, probeMedia } from "./mediaProbe.ts";

function abortError() {
    return new DOMException("Audio cutting was cancelled", "AbortError");
}

function resolveDownloadExtension(
    options: AudioCutterExportOptions,
    baseExtension: string,
): string {
    if (options.formatId === "m4a" && options.ringtoneM4r) {
        return "m4r";
    }
    return baseExtension;
}

export async function detectAudioSilences(
    file: File,
    knownDuration: number | null,
    options: SilenceDetectOptions,
    callbacks: AudioCutterCallbacks,
    signal: AbortSignal,
): Promise<{ duration: number; segments: AudioSegment[] }> {
    if (file.size >= MAX_MEDIA_FILE_SIZE) {
        throw new Error("This file exceeds the browser's 2 GB limit.");
    }

    callbacks.onPhase("loading");
    callbacks.onProgress(5);
    const silenceLogs: string[] = [];
    let collectingSilence = false;
    const engine = await createMediaEngine({
        files: [file],
        signal,
        onLog: (line) => {
            if (
                collectingSilence &&
                (line.includes("silence_start:") || line.includes("silence_end:"))
            ) {
                silenceLogs.push(line);
            }
        },
    });

    try {
        const inputPath = engine.inputPaths[0];
        if (!inputPath) {
            throw new Error("Could not mount the audio file.");
        }

        let duration = knownDuration ?? 0;
        if (duration <= 0) {
            callbacks.onPhase("analyzing");
            const info = await probeMedia(engine, inputPath);
            if (!info.audio) {
                throw new Error("This file has no audio stream.");
            }
            duration = info.duration ?? 0;
        }

        if (duration <= 0) {
            throw new Error("Could not determine audio duration.");
        }

        callbacks.onPhase("analyzing");
        callbacks.onDetail?.("Scanning audio for silent gaps…");
        engine.clearLogs();
        silenceLogs.length = 0;
        collectingSilence = true;

        const command = buildSilenceDetectCommand(inputPath, options);
        const exitCode = await engine.run(command, {
            duration,
            onProgress: (ratio) => callbacks.onProgress(10 + ratio * 85),
        });
        collectingSilence = false;

        if (signal.aborted) {
            throw abortError();
        }
        if (exitCode !== 0) {
            const reason = describeFfmpegFailure(engine.logs);
            throw new Error(reason ?? "Could not analyze silence in this audio file.");
        }

        const segments = parseSilenceDetectLogs(
            silenceLogs.length > 0 ? silenceLogs : engine.logs,
            duration,
            options.minSegmentSec,
        );
        callbacks.onProgress(100);
        return { duration, segments };
    } finally {
        await engine.dispose();
    }
}

export async function exportCutAudio(
    file: File,
    mode: "keep" | "remove",
    start: number,
    end: number,
    totalDuration: number,
    options: AudioCutterExportOptions,
    callbacks: AudioCutterCallbacks,
    signal: AbortSignal,
): Promise<AudioCutterSegmentResult> {
    if (file.size >= MAX_MEDIA_FILE_SIZE) {
        throw new Error("This file exceeds the browser's 2 GB limit.");
    }

    const format = getAudioFormat(options.formatId);
    const outputPath = `/cut.${format.extension}`;
    const downloadExt = resolveDownloadExtension(options, format.extension);

    // Pre-validate before loading WASM.
    if (mode === "keep") {
        buildKeepCutCommand({
            inputPath: "/input/input-0",
            outputPath,
            start,
            end,
            fadeInSec: options.fadeInSec,
            fadeOutSec: options.fadeOutSec,
            formatId: options.formatId,
            quality: options.quality,
        });
    } else {
        buildRemoveMiddleCommand({
            inputPath: "/input/input-0",
            outputPath,
            cutStart: start,
            cutEnd: end,
            totalDuration,
            fadeInSec: options.fadeInSec,
            fadeOutSec: options.fadeOutSec,
            formatId: options.formatId,
            quality: options.quality,
        });
    }

    callbacks.onPhase("loading");
    callbacks.onProgress(0);
    const engine = await createMediaEngine({ files: [file], signal });

    try {
        const inputPath = engine.inputPaths[0];
        if (!inputPath) {
            throw new Error("Could not prepare the audio file.");
        }

        const expectedDuration = mode === "keep" ? end - start : totalDuration - (end - start);
        callbacks.onPhase("processing");
        callbacks.onDetail?.(
            mode === "keep" ? "Trimming selection…" : "Removing middle section and rejoining…",
        );
        engine.clearLogs();

        const command =
            mode === "keep"
                ? buildKeepCutCommand({
                      inputPath,
                      outputPath,
                      start,
                      end,
                      fadeInSec: options.fadeInSec,
                      fadeOutSec: options.fadeOutSec,
                      formatId: options.formatId,
                      quality: options.quality,
                  })
                : buildRemoveMiddleCommand({
                      inputPath,
                      outputPath,
                      cutStart: start,
                      cutEnd: end,
                      totalDuration,
                      fadeInSec: options.fadeInSec,
                      fadeOutSec: options.fadeOutSec,
                      formatId: options.formatId,
                      quality: options.quality,
                  });

        const exitCode = await engine.run(command, {
            duration: expectedDuration > 0 ? expectedDuration : undefined,
            onProgress: (ratio) => callbacks.onProgress(5 + ratio * 88),
        });

        if (signal.aborted) {
            throw abortError();
        }
        if (exitCode !== 0) {
            await engine.deleteFile(outputPath);
            const reason = describeFfmpegFailure(engine.logs);
            throw new Error(reason ?? "FFmpeg could not process this audio clip.");
        }

        callbacks.onPhase("finishing");
        const bytes = await engine.readBytes(outputPath).catch(() => null);
        await engine.deleteFile(outputPath);
        if (signal.aborted) {
            throw abortError();
        }
        if (!bytes || bytes.length === 0) {
            throw new Error("FFmpeg produced an empty audio file.");
        }

        callbacks.onProgress(100);
        return {
            id: crypto.randomUUID(),
            index: 0,
            start: mode === "keep" ? start : 0,
            end: mode === "keep" ? end : expectedDuration,
            duration: Math.max(0, expectedDuration),
            fileName: getCutterOutputName(
                file.name,
                mode === "keep" ? "trimmed" : "cut",
                downloadExt,
            ),
            mimeType: format.mimeType,
            blob: new Blob([bytes.slice().buffer], { type: format.mimeType }),
        };
    } finally {
        await engine.dispose();
    }
}

export async function exportSplitAudio(
    file: File,
    segments: AudioSegment[],
    options: AudioCutterExportOptions,
    callbacks: AudioCutterCallbacks,
    signal: AbortSignal,
): Promise<AudioCutterSegmentResult[]> {
    if (segments.length === 0) {
        throw new Error("Add at least one valid segment to split.");
    }
    if (file.size >= MAX_MEDIA_FILE_SIZE) {
        throw new Error("This file exceeds the browser's 2 GB limit.");
    }

    const format = getAudioFormat(options.formatId);
    const downloadExt = resolveDownloadExtension(options, format.extension);

    callbacks.onPhase("loading");
    callbacks.onProgress(0);
    const engine = await createMediaEngine({ files: [file], signal });

    try {
        const inputPath = engine.inputPaths[0];
        if (!inputPath) {
            throw new Error("Could not prepare the audio file.");
        }

        callbacks.onPhase("processing");
        const results: AudioCutterSegmentResult[] = [];
        const total = segments.length;

        for (const [idx, segment] of segments.entries()) {
            if (signal.aborted) {
                throw abortError();
            }

            const outputPath = `/part-${idx}.${format.extension}`;
            const basePercent = (idx / total) * 94;
            const slicePercent = 94 / total;
            callbacks.onDetail?.(`Exporting part ${idx + 1} of ${total}…`);
            engine.clearLogs();

            const command = buildKeepCutCommand({
                inputPath,
                outputPath,
                start: segment.start,
                end: segment.end,
                fadeInSec: options.fadeInSec,
                fadeOutSec: options.fadeOutSec,
                formatId: options.formatId,
                quality: options.quality,
            });

            const segDuration = segment.end - segment.start;
            const exitCode = await engine.run(command, {
                duration: segDuration > 0 ? segDuration : undefined,
                onProgress: (ratio) => callbacks.onProgress(basePercent + ratio * slicePercent),
            });

            if (signal.aborted) {
                throw abortError();
            }
            if (exitCode !== 0) {
                await engine.deleteFile(outputPath);
                const reason = describeFfmpegFailure(engine.logs);
                throw new Error(reason ?? `FFmpeg failed while exporting part ${idx + 1}.`);
            }

            const bytes = await engine.readBytes(outputPath).catch(() => null);
            await engine.deleteFile(outputPath);
            if (signal.aborted) {
                throw abortError();
            }
            if (!bytes || bytes.length === 0) {
                throw new Error(`Part ${idx + 1} produced an empty audio file.`);
            }

            results.push({
                id: crypto.randomUUID(),
                index: idx,
                start: segment.start,
                end: segment.end,
                duration: segDuration,
                fileName: getSegmentFileName(file.name, idx, total, downloadExt),
                mimeType: format.mimeType,
                blob: new Blob([bytes.slice().buffer], { type: format.mimeType }),
            });

            callbacks.onProgress(Math.round(((idx + 1) / total) * 94));
        }

        callbacks.onPhase("finishing");
        callbacks.onProgress(100);
        return results;
    } finally {
        await engine.dispose();
    }
}
