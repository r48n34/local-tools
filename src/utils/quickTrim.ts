import type {
    QuickTrimCallbacks,
    QuickTrimContainer,
    QuickTrimMode,
    QuickTrimRange,
    QuickTrimResult,
} from "../types/quickTrim.ts";
import { createMediaEngine } from "./ffmpegEngine.ts";
import { describeFfmpegFailure, probeMedia } from "./mediaProbe.ts";
import {
    buildQuickTrimCommand,
    getQuickTrimName,
    resolveQuickTrimOutput,
    validateQuickTrimRange,
} from "./quickTrimUtils.ts";

export class CopyNotSupportedError extends Error {
    constructor(message: string) {
        super(message);
        this.name = "CopyNotSupportedError";
    }
}

function abortError() {
    return new DOMException("Video trimming was cancelled", "AbortError");
}

export async function quickTrimVideo(
    file: File,
    range: QuickTrimRange,
    duration: number,
    mode: QuickTrimMode,
    container: QuickTrimContainer,
    callbacks: QuickTrimCallbacks,
    signal: AbortSignal,
): Promise<QuickTrimResult> {
    const safeRange = validateQuickTrimRange(range, duration);
    const output = resolveQuickTrimOutput(container, file.name, mode);
    const outputPath = `/trimmed.${output.extension}`;

    callbacks.onPhase("loading");
    callbacks.onProgress(0);
    const engine = await createMediaEngine({ files: [file], signal });

    try {
        callbacks.onPhase("preparing");
        const inputPath = engine.inputPaths[0];
        if (!inputPath) {
            throw new Error("The video could not be prepared.");
        }

        callbacks.onPhase("cutting");
        const exitCode = await engine.run(
            buildQuickTrimCommand({
                range: safeRange,
                mode,
                extension: output.extension,
                inputPath,
                outputPath,
            }),
            {
                duration: safeRange.end - safeRange.start,
                onProgress: (ratio) => callbacks.onProgress(ratio * 90),
            },
        );

        if (signal.aborted) {
            throw abortError();
        }

        if (exitCode !== 0) {
            const reason = describeFfmpegFailure(engine.logs);
            if (mode === "copy") {
                throw new CopyNotSupportedError(
                    reason ??
                        "This video cannot be copied without re-encoding. Use the precise cut instead.",
                );
            }
            throw new Error(reason ?? "FFmpeg could not trim this video.");
        }

        const bytes = await engine.readBytes(outputPath).catch(() => null);
        if (signal.aborted) {
            throw abortError();
        }
        if (!bytes || bytes.length === 0) {
            throw new Error("FFmpeg returned an empty video file.");
        }

        callbacks.onPhase("probing");
        let actualDuration: number | null = null;
        try {
            const info = await probeMedia(engine, outputPath);
            actualDuration = info.duration;
        } catch {
            actualDuration = null;
        }
        if (signal.aborted) {
            throw abortError();
        }

        await engine.deleteFile(outputPath);
        callbacks.onProgress(100);

        return {
            blob: new Blob([bytes.slice().buffer], { type: output.mimeType }),
            fileName: getQuickTrimName(file.name, safeRange.start, safeRange.end, output.extension),
            mimeType: output.mimeType,
            requestedDuration: safeRange.end - safeRange.start,
            actualDuration,
        };
    } finally {
        await engine.dispose();
    }
}
