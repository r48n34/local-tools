import type { FFmpeg } from "@ffmpeg/ffmpeg";
import type {
    AudioExtractCallbacks,
    AudioExtractionResult,
    AudioFormatId,
} from "../types/audioExtractor.ts";
import {
    buildAudioExtractCommand,
    getAudioDownloadName,
    getAudioFormat,
    parseDurationFromLogs,
    parseLastTimeFromLogs,
} from "./audioExtractorUtils.ts";

const CORE_URL = "/ffmpeg/ffmpeg-core.js";
const WASM_URL = "/ffmpeg/ffmpeg-core.wasm";
const MAX_FILE_SIZE = 2 * 1024 ** 3 - 1;
const MAX_LOG_LINES = 300;

function abortError() {
    return new DOMException("Audio extraction was cancelled", "AbortError");
}

function sourceExtension(file: File) {
    return file.name.match(/\.[a-zA-Z0-9]+$/)?.[0].toLowerCase() || ".media";
}

function clampProgress(progress: number) {
    if (!Number.isFinite(progress)) {
        return 0;
    }
    return Math.min(1, Math.max(0, progress));
}

interface AudioProbeOutcome {
    hasAudio: boolean;
    duration: number | null;
    message: string | null;
}

/**
 * The bundled ffprobe returns -1 for real media, so audio is probed by decoding
 * the first 0.1s of the first audio stream to the null muxer instead.
 */
async function probeAudio(
    ffmpeg: FFmpeg,
    inputPath: string,
    logs: string[],
    signal: AbortSignal,
): Promise<AudioProbeOutcome> {
    logs.length = 0;
    let exitCode = 1;
    try {
        exitCode = await ffmpeg.exec(
            ["-i", inputPath, "-map", "0:a:0", "-t", "0.1", "-c:a", "pcm_s16le", "-f", "null", "-"],
            -1,
            { signal },
        );
    } catch {
        if (signal.aborted) {
            throw abortError();
        }
        exitCode = 1;
    }

    const duration = parseDurationFromLogs(logs);
    if (exitCode === 0) {
        return { hasAudio: true, duration, message: null };
    }

    const hasNoAudio = logs.some((line) =>
        /matches no streams|does not contain any stream|no stream matching/i.test(line),
    );
    return {
        hasAudio: false,
        duration,
        message: hasNoAudio
            ? "This file has no audio track."
            : "This file could not be analyzed by the local media engine.",
    };
}

export async function extractAudio(
    files: File[],
    formatId: AudioFormatId,
    quality: string,
    callbacks: AudioExtractCallbacks,
    signal: AbortSignal,
): Promise<AudioExtractionResult[]> {
    if (files.length === 0) {
        return [];
    }

    const format = getAudioFormat(formatId);
    // Validate the settings before paying for the 31 MB engine load.
    buildAudioExtractCommand({
        formatId,
        quality,
        inputPath: "/input/input-0",
        outputPath: `/output-0.${format.extension}`,
    });

    const { FFmpeg: FFmpegConstructor, FFFSType } = await import("@ffmpeg/ffmpeg");
    const ffmpeg = new FFmpegConstructor();
    const results: AudioExtractionResult[] = [];
    const logs: string[] = [];
    let mounted = false;
    const handleAbort = () => ffmpeg.terminate();
    const handleLog = (event: { message: string }) => {
        logs.push(event.message);
        if (logs.length > MAX_LOG_LINES) {
            logs.shift();
        }
    };
    const handleProgress = (event: { progress: number }) => {
        callbacks.onProgress(clampProgress(event.progress));
    };
    signal.addEventListener("abort", handleAbort, { once: true });

    try {
        callbacks.onPhase("loading");
        await ffmpeg.load({ coreURL: CORE_URL, wasmURL: WASM_URL }, { signal });
        if (signal.aborted) {
            throw abortError();
        }

        callbacks.onPhase("preparing");
        ffmpeg.on("log", handleLog);
        await ffmpeg.createDir("/input");
        const mountedFiles = files.map(
            (file, index) =>
                new File([file], `input-${index}${sourceExtension(file)}`, {
                    type: file.type,
                }),
        );
        await ffmpeg.mount(FFFSType.WORKERFS, { files: mountedFiles }, "/input");
        mounted = true;

        ffmpeg.on("progress", handleProgress);
        callbacks.onPhase("converting");

        for (const [index, file] of files.entries()) {
            callbacks.onFileStart(index);
            callbacks.onProgress(0);
            const record = (result: AudioExtractionResult) => {
                results.push(result);
                callbacks.onFileResult(index, result);
                callbacks.onProgress(1);
            };

            if (file.size >= MAX_FILE_SIZE) {
                record({
                    status: "error",
                    sourceName: file.name,
                    message: "This file exceeds the browser's 2 GB limit.",
                });
                continue;
            }

            const inputPath = `/input/${mountedFiles[index].name}`;
            const probe = await probeAudio(ffmpeg, inputPath, logs, signal);
            if (signal.aborted) {
                throw abortError();
            }

            if (!probe.hasAudio) {
                record({
                    status: "error",
                    sourceName: file.name,
                    message:
                        probe.message ??
                        "This file could not be analyzed by the local media engine.",
                });
                continue;
            }

            const outputPath = `/output-${index}.${format.extension}`;
            logs.length = 0;
            let exitCode = 1;
            try {
                exitCode = await ffmpeg.exec(
                    buildAudioExtractCommand({
                        formatId,
                        quality,
                        inputPath,
                        outputPath,
                    }),
                    -1,
                    { signal },
                );
            } catch {
                if (signal.aborted) {
                    throw abortError();
                }
                exitCode = 1;
            }

            if (signal.aborted) {
                throw abortError();
            }

            if (exitCode !== 0) {
                await ffmpeg.deleteFile(outputPath).catch(() => undefined);
                record({
                    status: "error",
                    sourceName: file.name,
                    message: "FFmpeg could not extract audio from this file.",
                });
                continue;
            }

            const duration = probe.duration ?? parseLastTimeFromLogs(logs) ?? 0;
            const data = await ffmpeg.readFile(outputPath).catch(() => null);
            await ffmpeg.deleteFile(outputPath).catch(() => undefined);
            if (signal.aborted) {
                throw abortError();
            }
            if (data === null) {
                record({
                    status: "error",
                    sourceName: file.name,
                    message: "FFmpeg could not read the extracted audio.",
                });
                continue;
            }
            if (typeof data === "string" || data.length === 0) {
                record({
                    status: "error",
                    sourceName: file.name,
                    message: "FFmpeg returned an empty audio file.",
                });
                continue;
            }

            record({
                status: "done",
                sourceName: file.name,
                fileName: getAudioDownloadName(file.name, format.extension),
                blob: new Blob([data.slice().buffer], { type: format.mimeType }),
                duration,
                mimeType: format.mimeType,
                formatId,
                quality,
            });
        }

        return results;
    } finally {
        signal.removeEventListener("abort", handleAbort);
        ffmpeg.off("log", handleLog);
        ffmpeg.off("progress", handleProgress);
        if (!signal.aborted) {
            if (mounted) {
                await ffmpeg.unmount("/input").catch(() => undefined);
            }
            ffmpeg.terminate();
        }
    }
}
