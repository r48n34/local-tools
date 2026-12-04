import type { AudioExtractionSuccess, AudioTrimPhase } from "../types/audioExtractor.ts";
import { buildAudioTrimCommand, getAudioFormat } from "./audioExtractorUtils.ts";

const CORE_URL = "/ffmpeg/ffmpeg-core.js";
const WASM_URL = "/ffmpeg/ffmpeg-core.wasm";
const MIN_TRIM_DURATION = 0.1;

function abortError() {
    return new DOMException("Audio trimming was cancelled", "AbortError");
}

export async function trimAudio(
    result: AudioExtractionSuccess,
    start: number,
    end: number,
    onPhase: (phase: AudioTrimPhase) => void,
    signal: AbortSignal,
): Promise<Blob> {
    if (!Number.isFinite(start) || !Number.isFinite(end) || start < 0 || end <= start) {
        throw new Error("A valid trim range is required");
    }

    const duration = result.duration > 0 ? result.duration : end;
    const safeStart = Math.min(Math.max(0, start), duration);
    const safeEnd = Math.min(Math.max(safeStart, end), duration);
    if (safeEnd - safeStart < MIN_TRIM_DURATION) {
        throw new Error("Choose a range of at least 0.1 seconds");
    }

    // Nothing to encode when the full track is selected.
    if (result.duration > 0 && safeStart <= 0.01 && safeEnd >= result.duration - 0.05) {
        return result.blob;
    }

    const format = getAudioFormat(result.formatId);
    const { FFmpeg, FFFSType } = await import("@ffmpeg/ffmpeg");
    const ffmpeg = new FFmpeg();
    let mounted = false;
    const handleAbort = () => ffmpeg.terminate();
    signal.addEventListener("abort", handleAbort, { once: true });

    try {
        onPhase("loading");
        await ffmpeg.load({ coreURL: CORE_URL, wasmURL: WASM_URL }, { signal });
        if (signal.aborted) {
            throw abortError();
        }

        onPhase("trimming");
        await ffmpeg.createDir("/input");
        const inputFile = new File([result.blob], `input.${format.extension}`, {
            type: result.mimeType,
        });
        await ffmpeg.mount(FFFSType.WORKERFS, { files: [inputFile] }, "/input");
        mounted = true;

        const inputPath = `/input/${inputFile.name}`;
        const outputPath = `/trimmed.${format.extension}`;
        const exitCode = await ffmpeg.exec(
            buildAudioTrimCommand({
                formatId: result.formatId,
                quality: result.quality,
                inputPath,
                outputPath,
                start: safeStart,
                end: safeEnd,
            }),
            -1,
            { signal },
        );

        if (signal.aborted) {
            throw abortError();
        }
        if (exitCode !== 0) {
            throw new Error("FFmpeg could not trim this audio");
        }

        const data = await ffmpeg.readFile(outputPath);
        await ffmpeg.deleteFile(outputPath).catch(() => undefined);
        if (typeof data === "string" || data.length === 0) {
            throw new Error("FFmpeg returned an empty audio file");
        }

        return new Blob([data.slice().buffer], { type: result.mimeType });
    } finally {
        signal.removeEventListener("abort", handleAbort);
        if (!signal.aborted) {
            if (mounted) {
                await ffmpeg.unmount("/input").catch(() => undefined);
            }
            ffmpeg.terminate();
        }
    }
}
