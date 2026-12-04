import type { MediaInfo } from "../types/media.ts";
import type {
    CompressCallbacks,
    CompressResult,
    CompressSettings,
} from "../types/videoCompress.ts";
import { createMediaEngine } from "./ffmpegEngine.ts";
import { containerOutput } from "./mediaFiles.ts";
import { describeFfmpegFailure, probeMedia } from "./mediaProbe.ts";
import {
    buildCompressCommand,
    getCompressedName,
    resolveCompressContainer,
    validateCompressSettings,
} from "./videoCompressUtils.ts";

function abortError() {
    return new DOMException("Video compression was cancelled", "AbortError");
}

export async function compressVideo(
    file: File,
    settings: CompressSettings,
    info: MediaInfo,
    callbacks: CompressCallbacks,
    signal: AbortSignal,
): Promise<CompressResult> {
    const target = resolveCompressContainer(settings.container, file.name, settings.mode);
    validateCompressSettings(settings, info, target);

    const output = containerOutput(target);
    const outputPath = `/compressed.${output.extension}`;
    const duration = settings.trim ? settings.trim.end - settings.trim.start : info.duration;

    callbacks.onPhase("loading");
    callbacks.onProgress(0);
    const engine = await createMediaEngine({ files: [file], signal });

    try {
        callbacks.onPhase("preparing");
        const inputPath = engine.inputPaths[0];
        if (!inputPath) {
            throw new Error("The video could not be prepared.");
        }

        const args = buildCompressCommand({
            settings,
            info,
            target,
            extension: output.extension,
            inputPath,
            outputPath,
        });

        callbacks.onPhase("encoding");
        const exitCode = await engine.run(
            args,
            duration !== null && duration > 0
                ? { duration, onProgress: (ratio) => callbacks.onProgress(ratio * 95) }
                : undefined,
        );

        if (signal.aborted) {
            throw abortError();
        }
        if (exitCode !== 0) {
            throw new Error(
                describeFfmpegFailure(engine.logs) ??
                    "FFmpeg could not finish this compression.",
            );
        }

        callbacks.onPhase("finishing");
        const bytes = await engine.readBytes(outputPath).catch(() => null);
        if (signal.aborted) {
            throw abortError();
        }
        if (!bytes || bytes.length === 0) {
            throw new Error("FFmpeg returned an empty video file.");
        }

        let outputDuration: number | null = null;
        try {
            outputDuration = (await probeMedia(engine, outputPath)).duration;
        } catch {
            outputDuration = null;
        }
        await engine.deleteFile(outputPath);

        if (signal.aborted) {
            throw abortError();
        }
        callbacks.onProgress(100);

        return {
            blob: new Blob([bytes.slice().buffer], { type: output.mimeType }),
            fileName: getCompressedName(file.name, output.extension),
            mimeType: output.mimeType,
            duration: outputDuration,
        };
    } finally {
        await engine.dispose();
    }
}
