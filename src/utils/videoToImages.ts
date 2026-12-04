import type {
    ExtractedFrame,
    FrameCallbacks,
    FrameExtractionResult,
    FrameSettings,
} from "../types/videoToImages.ts";
import { createMediaEngine } from "./ffmpegEngine.ts";
import { describeFfmpegFailure } from "./mediaProbe.ts";
import {
    MAX_FRAMES,
    buildFrameCommand,
    buildSheetCommand,
    getFrameMimeType,
    getSheetName,
    sortFrameNames,
    validateFrameSettings,
} from "./videoToImagesUtils.ts";

function abortError() {
    return new DOMException("Frame extraction was cancelled", "AbortError");
}

export async function extractFrames(
    file: File,
    settings: FrameSettings,
    duration: number,
    callbacks: FrameCallbacks,
    signal: AbortSignal,
): Promise<FrameExtractionResult> {
    validateFrameSettings(settings, duration);

    const mimeType = getFrameMimeType(settings.format);
    const isSheet = settings.outputMode === "sheet";
    const outputPath = `/contact-sheet.${settings.format}`;
    const outputPattern = `/frame-%04d.${settings.format}`;

    callbacks.onPhase("loading");
    callbacks.onProgress(0);
    const engine = await createMediaEngine({ files: [file], signal });

    try {
        const inputPath = engine.inputPaths[0];
        if (!inputPath) {
            throw new Error("The video could not be prepared.");
        }

        callbacks.onPhase("extracting");
        const exitCode = await engine.run(
            isSheet
                ? buildSheetCommand(settings, duration, inputPath, outputPath)
                : buildFrameCommand(settings, duration, inputPath, outputPattern),
            {
                duration: settings.end - settings.start,
                onProgress: (ratio) => callbacks.onProgress(ratio * 85),
            },
        );

        if (signal.aborted) {
            throw abortError();
        }
        if (exitCode !== 0) {
            throw new Error(
                describeFfmpegFailure(engine.logs) ??
                    "FFmpeg could not extract frames from this video.",
            );
        }

        callbacks.onPhase("collecting");

        if (isSheet) {
            const bytes = await engine.readBytes(outputPath).catch(() => null);
            await engine.deleteFile(outputPath);
            if (signal.aborted) {
                throw abortError();
            }
            if (!bytes || bytes.length === 0) {
                throw new Error("FFmpeg returned an empty contact sheet.");
            }
            callbacks.onProgress(100);
            return {
                frames: [],
                sheet: {
                    name: getSheetName(file.name, settings.format),
                    blob: new Blob([bytes.slice().buffer], { type: mimeType }),
                },
            };
        }

        const entries = await engine.listDir("/");
        const names = sortFrameNames(
            entries
                .filter((entry) => !entry.isDir && entry.name.startsWith("frame-"))
                .map((entry) => entry.name),
        ).slice(0, MAX_FRAMES);

        const frames: ExtractedFrame[] = [];
        for (const [index, name] of names.entries()) {
            const bytes = await engine.readBytes(name).catch(() => null);
            await engine.deleteFile(name);
            if (bytes && bytes.length > 0) {
                frames.push({ name, blob: new Blob([bytes.slice().buffer], { type: mimeType }) });
            }
            callbacks.onProgress(85 + ((index + 1) / Math.max(1, names.length)) * 15);
        }

        if (signal.aborted) {
            throw abortError();
        }
        if (frames.length === 0) {
            throw new Error("No frames were extracted. Try a wider range or a longer interval.");
        }

        callbacks.onProgress(100);
        return { frames, sheet: null };
    } finally {
        await engine.dispose();
    }
}
