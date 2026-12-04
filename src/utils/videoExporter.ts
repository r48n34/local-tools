import type {
    VideoClip,
    VideoExportClip,
    VideoExportPhase,
    VideoExportProgress,
    VideoExportSettings,
} from "../types/videoEditor.ts";
import { buildVideoExportCommand } from "./videoEditorUtils.ts";

const CORE_URL = "/ffmpeg/ffmpeg-core.js";
const WASM_URL = "/ffmpeg/ffmpeg-core.wasm";

function extensionFor(file: File) {
    const extension = file.name.match(/\.[a-zA-Z0-9]+$/)?.[0];
    return extension || ".video";
}

function abortError() {
    return new DOMException("Video export was cancelled", "AbortError");
}

function clamp01(value: number) {
    if (!Number.isFinite(value)) {
        return 0;
    }
    return Math.min(1, Math.max(0, value));
}

function timelineDuration(clips: VideoClip[]) {
    return clips.reduce((total, clip) => total + Math.max(0, clip.trimEnd - clip.trimStart), 0);
}

export async function exportVideo(
    clips: VideoClip[],
    settings: VideoExportSettings,
    onPhase: (phase: VideoExportPhase) => void,
    signal: AbortSignal,
    onProgress?: (progress: VideoExportProgress) => void,
) {
    const { FFmpeg, FFFSType } = await import("@ffmpeg/ffmpeg");
    const ffmpeg = new FFmpeg();
    let mounted = false;
    const outputPath = "/output.mp4";
    const totalClips = clips.length;
    const duration = timelineDuration(clips);
    const report = (ratio: number, preparedClips: number) =>
        onProgress?.({ ratio: clamp01(ratio), preparedClips, totalClips });
    const handleAbort = () => ffmpeg.terminate();
    signal.addEventListener("abort", handleAbort, { once: true });

    try {
        onPhase("loading");
        report(0, 0);
        await ffmpeg.load({ coreURL: CORE_URL, wasmURL: WASM_URL }, { signal });
        if (signal.aborted) {
            throw abortError();
        }

        onPhase("preparing");
        report(0, 0);
        await ffmpeg.createDir("/input");
        const mountedFiles = clips.map(
            (clip, index) =>
                new File([clip.file], `clip-${index}${extensionFor(clip.file)}`, {
                    type: clip.file.type,
                }),
        );
        await ffmpeg.mount(FFFSType.WORKERFS, { files: mountedFiles }, "/input");
        mounted = true;

        const exportClips: VideoExportClip[] = [];
        for (const [index, clip] of clips.entries()) {
            const inputPath = `/input/${mountedFiles[index].name}`;
            const probePath = `/probe-${index}.json`;
            const exitCode = await ffmpeg.ffprobe(
                [
                    "-v",
                    "error",
                    "-select_streams",
                    "a",
                    "-show_entries",
                    "stream=codec_type",
                    "-of",
                    "json",
                    inputPath,
                    "-o",
                    probePath,
                ],
                -1,
                { signal },
            );
            const probeData = exitCode === 0 ? await ffmpeg.readFile(probePath, "utf8") : "";
            const hasAudio =
                typeof probeData === "string" &&
                probeData.length > 0 &&
                ((JSON.parse(probeData) as { streams?: unknown[] }).streams?.length ?? 0) > 0;
            await ffmpeg.deleteFile(probePath).catch(() => undefined);
            exportClips.push({
                inputPath,
                duration: clip.duration,
                trimStart: clip.trimStart,
                trimEnd: clip.trimEnd,
                rotation: clip.rotation,
                muted: clip.muted,
                hasAudio,
            });
            report((index + 1) / totalClips, index + 1);
        }

        onPhase("encoding");
        report(0, totalClips);
        let handleProgress: ((event: { progress: number; time: number }) => void) | null = null;
        if (onProgress && duration > 0) {
            handleProgress = (event) => {
                // ffmpeg.wasm reports the encoded timeline in microseconds.
                const ratio = event.time > 0 ? event.time / 1_000_000 / duration : event.progress;
                report(ratio, totalClips);
            };
            ffmpeg.on("progress", handleProgress);
        }

        let exitCode: number;
        try {
            exitCode = await ffmpeg.exec(
                buildVideoExportCommand(exportClips, settings, outputPath),
                -1,
                { signal },
            );
        } finally {
            if (handleProgress) {
                ffmpeg.off("progress", handleProgress);
            }
        }

        if (signal.aborted) {
            throw abortError();
        }
        if (exitCode !== 0) {
            throw new Error("FFmpeg could not export this timeline");
        }

        onPhase("finishing");
        report(1, totalClips);
        const data = await ffmpeg.readFile(outputPath);
        if (typeof data === "string") {
            throw new Error("FFmpeg returned an invalid video file");
        }
        return new Blob([data.slice().buffer], { type: "video/mp4" });
    } finally {
        signal.removeEventListener("abort", handleAbort);
        if (!signal.aborted) {
            await ffmpeg.deleteFile(outputPath).catch(() => undefined);
            if (mounted) {
                await ffmpeg.unmount("/input").catch(() => undefined);
            }
            ffmpeg.terminate();
        }
    }
}
