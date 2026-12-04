import type { GifCallbacks, GifResult, GifSettings } from "../types/gifMaker.ts";
import { createMediaEngine } from "./ffmpegEngine.ts";
import {
    buildGifCommand,
    buildPaletteCommand,
    buildWebpCommand,
    getGifExportName,
    getGifMimeType,
    validateGifSettings,
} from "./gifMakerUtils.ts";
import { describeFfmpegFailure } from "./mediaProbe.ts";

function abortError() {
    return new DOMException("GIF creation was cancelled", "AbortError");
}

export async function makeGif(
    file: File,
    settings: GifSettings,
    duration: number,
    callbacks: GifCallbacks,
    signal: AbortSignal,
): Promise<GifResult> {
    validateGifSettings(settings, duration);

    const length = settings.end - settings.start;
    const outputPath = `/animation.${settings.format}`;
    const palettePath = "/palette.png";

    callbacks.onPhase("loading");
    callbacks.onProgress(0);
    const engine = await createMediaEngine({ files: [file], signal });

    try {
        const inputPath = engine.inputPaths[0];
        if (!inputPath) {
            throw new Error("The video could not be prepared.");
        }

        if (settings.format === "gif") {
            callbacks.onPhase("palette");
            const paletteExit = await engine.run(
                buildPaletteCommand(settings, inputPath, palettePath),
                {
                    duration: length,
                    onProgress: (ratio) => callbacks.onProgress(ratio * 40),
                },
            );
            if (signal.aborted) {
                throw abortError();
            }
            if (paletteExit !== 0) {
                throw new Error(
                    describeFfmpegFailure(engine.logs) ?? "FFmpeg could not build the GIF palette.",
                );
            }

            callbacks.onProgress(40);
            callbacks.onPhase("encoding");
            const encodeExit = await engine.run(
                buildGifCommand(settings, inputPath, palettePath, outputPath),
                {
                    duration: length,
                    onProgress: (ratio) => callbacks.onProgress(40 + ratio * 60),
                },
            );
            if (signal.aborted) {
                throw abortError();
            }
            if (encodeExit !== 0) {
                throw new Error(
                    describeFfmpegFailure(engine.logs) ?? "FFmpeg could not encode this GIF.",
                );
            }
        } else {
            callbacks.onPhase("encoding");
            const exitCode = await engine.run(buildWebpCommand(settings, inputPath, outputPath), {
                duration: length,
                onProgress: (ratio) => callbacks.onProgress(ratio * 100),
            });
            if (signal.aborted) {
                throw abortError();
            }
            if (exitCode !== 0) {
                throw new Error(
                    describeFfmpegFailure(engine.logs) ?? "FFmpeg could not encode this WebP.",
                );
            }
        }

        const bytes = await engine.readBytes(outputPath).catch(() => null);
        await engine.deleteFile(outputPath);
        await engine.deleteFile(palettePath);
        if (signal.aborted) {
            throw abortError();
        }
        if (!bytes || bytes.length === 0) {
            throw new Error("FFmpeg returned an empty animation.");
        }

        callbacks.onProgress(100);

        return {
            blob: new Blob([bytes.slice().buffer], { type: getGifMimeType(settings.format) }),
            fileName: getGifExportName(file.name, settings.format),
            mimeType: getGifMimeType(settings.format),
            duration: length,
        };
    } finally {
        await engine.dispose();
    }
}
