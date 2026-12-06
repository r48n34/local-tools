import type {
    PodcastVideoCallbacks,
    PodcastVideoResult,
    PodcastVideoSettings,
} from "../types/podcastVideo.ts";
import { parseLastTimeFromLogs } from "./audioExtractorUtils.ts";
import { createMediaEngine } from "./ffmpegEngine.ts";
import { MAX_MEDIA_FILE_SIZE } from "./mediaFiles.ts";
import { describeFfmpegFailure, probeMedia } from "./mediaProbe.ts";
import { buildPodcastVideoCommand, getPodcastVideoFileName } from "./podcastVideoUtils.ts";

function abortError() {
    return new DOMException("Podcast video rendering was cancelled", "AbortError");
}

export async function renderPodcastVideo(
    backgroundPng: File,
    audioFile: File,
    settings: PodcastVideoSettings,
    hasCover: boolean,
    callbacks: PodcastVideoCallbacks,
    signal: AbortSignal,
): Promise<PodcastVideoResult> {
    if (audioFile.size >= MAX_MEDIA_FILE_SIZE) {
        throw new Error("This audio file exceeds the browser's 2 GB limit.");
    }

    const outputPath = "/podcast-video.mp4";

    // Pre-validate settings before loading FFmpeg WASM.
    buildPodcastVideoCommand({
        backgroundPath: "/input/input-0.png",
        audioPath: "/input/input-1.mp3",
        outputPath,
        settings,
        hasCover,
    });

    callbacks.onPhase("loading");
    callbacks.onProgress(0);
    const engine = await createMediaEngine({ files: [backgroundPng, audioFile], signal });

    try {
        const bgPath = engine.inputPaths[0];
        const audioPath = engine.inputPaths[1];
        if (!bgPath || !audioPath) {
            throw new Error("Could not mount background and audio files.");
        }

        callbacks.onPhase("probing");
        callbacks.onDetail?.(`Analyzing ${audioFile.name}…`);
        let sourceDuration: number | null = null;
        try {
            const info = await probeMedia(engine, audioPath);
            if (!info.audio) {
                throw new Error("The selected audio file contains no audio track.");
            }
            sourceDuration = info.duration;
        } catch (error) {
            if (signal.aborted) {
                throw abortError();
            }
            if (error instanceof Error && error.message.includes("no audio track")) {
                throw error;
            }
        }

        const expectedDuration =
            settings.trimStart !== null &&
            settings.trimEnd !== null &&
            settings.trimEnd > settings.trimStart
                ? settings.trimEnd - settings.trimStart
                : sourceDuration;

        callbacks.onProgress(10);
        callbacks.onPhase("rendering");
        callbacks.onDetail?.(
            settings.visualizer === "none"
                ? "Encoding static cover MP4…"
                : `Rendering ${settings.visualizer} visualizer video…`,
        );
        engine.clearLogs();

        const command = buildPodcastVideoCommand({
            backgroundPath: bgPath,
            audioPath,
            outputPath,
            settings,
            hasCover,
            duration: expectedDuration && expectedDuration > 0 ? expectedDuration : undefined,
        });

        const exitCode = await engine.run(command, {
            duration: expectedDuration && expectedDuration > 0 ? expectedDuration : undefined,
            onProgress: (ratio) => callbacks.onProgress(10 + ratio * 84),
        });

        if (signal.aborted) {
            throw abortError();
        }
        if (exitCode !== 0) {
            await engine.deleteFile(outputPath);
            const reason = describeFfmpegFailure(engine.logs);
            throw new Error(reason ?? "FFmpeg could not render the podcast video.");
        }

        const encodedDuration = parseLastTimeFromLogs(engine.logs);
        callbacks.onPhase("finishing");
        callbacks.onDetail?.("Preparing MP4 file…");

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
            fileName: getPodcastVideoFileName(audioFile.name, settings.aspect),
            mimeType: "video/mp4",
            duration: encodedDuration ?? expectedDuration ?? null,
        };
    } finally {
        await engine.dispose();
    }
}
