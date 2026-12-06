import type { ScreenExportCallbacks } from "../types/screenRecorder.ts";
import { createMediaEngine } from "./ffmpegEngine.ts";
import { describeFfmpegFailure } from "./mediaProbe.ts";
import {
    buildScreenMp4Command,
    buildScreenRecordingFileName,
    videoExtensionFromMime,
} from "./screenRecorderUtils.ts";

function abortError() {
    return new DOMException("MP4 conversion was cancelled", "AbortError");
}

export interface ScreenMp4ExportOptions {
    blob: Blob;
    mimeType: string;
    durationSec: number;
    trimStart?: number;
    trimEnd?: number;
}

export async function exportScreenRecordingToMp4(
    options: ScreenMp4ExportOptions,
    callbacks: ScreenExportCallbacks,
    signal: AbortSignal,
): Promise<{ blob: Blob; fileName: string }> {
    const ext = videoExtensionFromMime(options.mimeType);
    const inputFile = new File([options.blob], `recording.${ext}`, {
        type: options.mimeType || "video/webm",
    });

    const outputPath = "/screen-recording.mp4";

    callbacks.onPhase("loading");
    callbacks.onProgress(0);
    const engine = await createMediaEngine({ files: [inputFile], signal });

    try {
        const inputPath = engine.inputPaths[0];
        if (!inputPath) {
            throw new Error("Could not mount the recorded video.");
        }

        const expectedDuration =
            typeof options.trimStart === "number" &&
            typeof options.trimEnd === "number" &&
            options.trimEnd - options.trimStart >= 0.1
                ? options.trimEnd - options.trimStart
                : options.durationSec;

        callbacks.onPhase("converting");
        callbacks.onDetail?.("Encoding H.264 MP4 for universal playback…");
        engine.clearLogs();

        const command = buildScreenMp4Command({
            inputPath,
            outputPath,
            trimStart: options.trimStart,
            trimEnd: options.trimEnd,
        });

        const exitCode = await engine.run(command, {
            duration: expectedDuration > 0 ? expectedDuration : undefined,
            onProgress: (ratio) => callbacks.onProgress(5 + ratio * 90),
        });

        if (signal.aborted) {
            throw abortError();
        }
        if (exitCode !== 0) {
            await engine.deleteFile(outputPath);
            const reason = describeFfmpegFailure(engine.logs);
            throw new Error(reason ?? "FFmpeg could not convert the recording to MP4.");
        }

        callbacks.onPhase("finishing");
        const bytes = await engine.readBytes(outputPath).catch(() => null);
        await engine.deleteFile(outputPath);

        if (signal.aborted) {
            throw abortError();
        }
        if (!bytes || bytes.length === 0) {
            throw new Error("FFmpeg produced an empty MP4 file.");
        }

        callbacks.onProgress(100);
        return {
            blob: new Blob([bytes.slice().buffer], { type: "video/mp4" }),
            fileName: buildScreenRecordingFileName("mp4"),
        };
    } finally {
        await engine.dispose();
    }
}
