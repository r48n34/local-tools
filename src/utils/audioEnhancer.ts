import type {
    AudioEnhancerCallbacks,
    AudioEnhancerResult,
    AudioEnhancerSettings,
} from "../types/audioEnhancer.ts";
import { getAudioFormat, parseLastTimeFromLogs } from "./audioExtractorUtils.ts";
import { buildAudioEnhanceCommand, getEnhancedFileName } from "./audioEnhancerUtils.ts";
import { createMediaEngine } from "./ffmpegEngine.ts";
import { MAX_MEDIA_FILE_SIZE } from "./mediaFiles.ts";
import { describeFfmpegFailure, probeMedia } from "./mediaProbe.ts";

function abortError() {
    return new DOMException("Audio enhancement was cancelled", "AbortError");
}

export async function enhanceAudioFile(
    file: File,
    settings: AudioEnhancerSettings,
    callbacks: AudioEnhancerCallbacks,
    signal: AbortSignal,
): Promise<AudioEnhancerResult> {
    if (file.size >= MAX_MEDIA_FILE_SIZE) {
        throw new Error("This file exceeds the browser's 2 GB limit.");
    }

    const format = getAudioFormat(settings.formatId);
    const outputPath = `/enhanced.${format.extension}`;

    // Validate before loading FFmpeg WASM.
    buildAudioEnhanceCommand({
        inputPath: "/input/input-0",
        outputPath,
        settings,
    });

    callbacks.onPhase("loading");
    callbacks.onProgress(0);
    const engine = await createMediaEngine({ files: [file], signal });

    try {
        const inputPath = engine.inputPaths[0];
        if (!inputPath) {
            throw new Error("Could not mount the audio file.");
        }

        callbacks.onPhase("probing");
        callbacks.onDetail?.(`Analyzing ${file.name}`);
        let sourceDuration: number | null = null;
        try {
            const info = await probeMedia(engine, inputPath);
            if (!info.audio) {
                throw new Error("This file does not contain an audio stream.");
            }
            sourceDuration = info.duration;
        } catch (error) {
            if (signal.aborted) {
                throw abortError();
            }
            if (error instanceof Error && error.message.includes("does not contain")) {
                throw error;
            }
        }

        callbacks.onProgress(10);
        callbacks.onPhase("processing");
        const { args, filters } = buildAudioEnhanceCommand({
            inputPath,
            outputPath,
            settings,
        });
        callbacks.onDetail?.(
            filters.length > 0
                ? `Applying ${filters.length} audio filter${filters.length === 1 ? "" : "s"}…`
                : `Re-encoding to ${format.label}…`,
        );

        const expectedDuration =
            sourceDuration && sourceDuration > 0 ? sourceDuration / settings.speed : undefined;
        engine.clearLogs();

        const exitCode = await engine.run(args, {
            duration: expectedDuration,
            onProgress: (ratio) => callbacks.onProgress(10 + ratio * 84),
        });

        if (signal.aborted) {
            throw abortError();
        }
        if (exitCode !== 0) {
            await engine.deleteFile(outputPath);
            const reason = describeFfmpegFailure(engine.logs);
            throw new Error(reason ?? "FFmpeg could not enhance this audio file.");
        }

        const encodedDuration = parseLastTimeFromLogs(engine.logs);
        callbacks.onPhase("finishing");
        callbacks.onDetail?.("Preparing enhanced audio…");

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
            blob: new Blob([bytes.slice().buffer], { type: format.mimeType }),
            fileName: getEnhancedFileName(file.name, format.extension),
            mimeType: format.mimeType,
            duration: encodedDuration ?? expectedDuration ?? null,
            appliedFilters: filters,
        };
    } finally {
        await engine.dispose();
    }
}
