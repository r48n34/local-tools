import type {
    AudioConvertCallbacks,
    AudioConvertedItemResult,
    AudioConverterItem,
    AudioConverterSettings,
} from "../types/audioConverter.ts";
import { parseLastTimeFromLogs } from "./audioExtractorUtils.ts";
import {
    buildAudioConvertCommand,
    getConvertedAudioName,
    getConverterFormat,
} from "./audioConverterUtils.ts";
import { createMediaEngine } from "./ffmpegEngine.ts";
import { MAX_MEDIA_FILE_SIZE } from "./mediaFiles.ts";
import { describeFfmpegFailure, probeMedia } from "./mediaProbe.ts";

function abortError() {
    return new DOMException("Audio conversion was cancelled", "AbortError");
}

export async function convertAudioBatch(
    items: AudioConverterItem[],
    settings: AudioConverterSettings,
    callbacks: AudioConvertCallbacks,
    signal: AbortSignal,
): Promise<AudioConvertedItemResult[]> {
    if (items.length === 0) {
        throw new Error("Add at least one audio file before converting.");
    }

    for (const item of items) {
        if (item.file.size >= MAX_MEDIA_FILE_SIZE) {
            throw new Error(`"${item.name}" exceeds the browser's 2 GB limit.`);
        }
    }

    const format = getConverterFormat(settings.formatId);

    // Validate settings before loading the 31 MB FFmpeg WASM binary.
    buildAudioConvertCommand({
        inputPath: "/input/input-0",
        outputPath: `/out.${format.extension}`,
        settings,
    });

    callbacks.onPhase("loading");
    callbacks.onProgress(0);

    const engine = await createMediaEngine({
        files: items.map((item) => item.file),
        signal,
    });

    try {
        callbacks.onPhase("converting");
        const results: AudioConvertedItemResult[] = [];
        const total = items.length;

        for (const [index, item] of items.entries()) {
            if (signal.aborted) {
                throw abortError();
            }

            const inputPath = engine.inputPaths[index];
            if (!inputPath) {
                throw new Error(`Could not prepare "${item.name}".`);
            }

            const basePercent = (index / total) * 95;
            const slicePercent = 95 / total;
            callbacks.onDetail?.(`Converting ${index + 1} of ${total}: ${item.name}`);

            let duration: number | null = null;
            try {
                const info = await probeMedia(engine, inputPath);
                if (!info.audio) {
                    throw new Error(`"${item.name}" has no audio stream.`);
                }
                duration = info.duration;
            } catch (error) {
                if (signal.aborted) {
                    throw abortError();
                }
                if (error instanceof Error && error.message.includes("no audio stream")) {
                    throw error;
                }
                // Fall back to direct conversion if probing failed.
            }

            const outputPath = `/converted-${index}.${format.extension}`;
            engine.clearLogs();

            const command = buildAudioConvertCommand({
                inputPath,
                outputPath,
                settings,
            });

            const exitCode = await engine.run(command, {
                duration: duration && duration > 0 ? duration : undefined,
                onProgress: (ratio) => {
                    callbacks.onProgress(basePercent + ratio * slicePercent);
                },
            });

            if (signal.aborted) {
                throw abortError();
            }

            if (exitCode !== 0) {
                await engine.deleteFile(outputPath);
                const reason = describeFfmpegFailure(engine.logs);
                throw new Error(reason ?? `FFmpeg could not convert "${item.name}".`);
            }

            const encodedDuration = parseLastTimeFromLogs(engine.logs) ?? duration;
            const bytes = await engine.readBytes(outputPath).catch(() => null);
            await engine.deleteFile(outputPath);

            if (signal.aborted) {
                throw abortError();
            }
            if (!bytes || bytes.length === 0) {
                throw new Error(`FFmpeg produced an empty file for "${item.name}".`);
            }

            results.push({
                id: item.id,
                sourceName: item.name,
                originalSize: item.size,
                fileName: getConvertedAudioName(item.name, format.extension),
                mimeType: format.mimeType,
                blob: new Blob([bytes.slice().buffer], { type: format.mimeType }),
                duration: encodedDuration,
            });

            callbacks.onProgress(Math.round(((index + 1) / total) * 95));
        }

        callbacks.onPhase("finishing");
        callbacks.onDetail?.("Preparing converted files");
        callbacks.onProgress(100);
        return results;
    } finally {
        await engine.dispose();
    }
}
