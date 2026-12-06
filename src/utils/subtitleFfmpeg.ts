import type {
    EmbeddedSubtitleTrack,
    SubtitleCue,
    SubtitleFfmpegCallbacks,
    SubtitleMuxContainer,
} from "../types/subtitleEditor.ts";
import { createMediaEngine } from "./ffmpegEngine.ts";
import { MAX_MEDIA_FILE_SIZE, safeBaseName } from "./mediaFiles.ts";
import { describeFfmpegFailure } from "./mediaProbe.ts";
import { serializeSrt } from "./subtitleParser.ts";

const SUBTITLE_STREAM_RE =
    /Stream #0:(\d+)(?:\[[^\]]*\])?(?:\(([^)]*)\))?:\s*Subtitle:\s*([a-zA-Z0-9_]+)/;

function abortError() {
    return new DOMException("Subtitle operation was cancelled", "AbortError");
}

export function parseSubtitleStreams(lines: string[]): EmbeddedSubtitleTrack[] {
    const tracks: EmbeddedSubtitleTrack[] = [];
    for (const line of lines) {
        const match = SUBTITLE_STREAM_RE.exec(line);
        if (!match) {
            continue;
        }
        const streamIndex = Number(match[1]);
        const language = match[2] && match[2] !== "und" ? match[2] : null;
        const codec = match[3] || "unknown";
        const label = `Track #${streamIndex}${language ? ` (${language.toUpperCase()})` : ""} — ${codec.toUpperCase()}`;
        tracks.push({ streamIndex, language, codec, label });
    }
    return tracks;
}

export function buildExtractSubtitleCommand(
    inputPath: string,
    streamIndex: number,
    outputPath: string,
): string[] {
    if (!inputPath || !outputPath) {
        throw new Error("Input and output paths are required");
    }
    if (!Number.isInteger(streamIndex) || streamIndex < 0) {
        throw new Error("A valid subtitle stream index is required");
    }
    return ["-i", inputPath, "-map", `0:${streamIndex}`, "-c:s", "srt", outputPath];
}

export function buildMuxSubtitleCommand(
    videoInputPath: string,
    subtitleInputPath: string,
    container: SubtitleMuxContainer,
    outputPath: string,
): string[] {
    if (!videoInputPath || !subtitleInputPath || !outputPath) {
        throw new Error("Video, subtitle, and output paths are required");
    }
    const subCodec = container === "mp4" ? "mov_text" : "srt";
    const args = [
        "-i",
        videoInputPath,
        "-i",
        subtitleInputPath,
        "-map",
        "0:v:0",
        "-map",
        "0:a?",
        "-map",
        "1:0",
        "-c:v",
        "copy",
        "-c:a",
        "copy",
        "-c:s",
        subCodec,
    ];
    if (container === "mp4") {
        args.push("-movflags", "+faststart");
    }
    args.push(outputPath);
    return args;
}

export async function probeVideoSubtitles(
    videoFile: File,
    callbacks: SubtitleFfmpegCallbacks,
    signal: AbortSignal,
): Promise<EmbeddedSubtitleTrack[]> {
    if (videoFile.size >= MAX_MEDIA_FILE_SIZE) {
        throw new Error("This video exceeds the browser's 2 GB limit.");
    }

    callbacks.onPhase("loading");
    callbacks.onProgress(10);
    const engine = await createMediaEngine({ files: [videoFile], signal });

    try {
        const inputPath = engine.inputPaths[0];
        if (!inputPath) {
            throw new Error("Could not mount the video file.");
        }
        callbacks.onPhase("probing");
        callbacks.onDetail?.("Inspecting embedded subtitle tracks…");
        engine.clearLogs();
        await engine.run(["-hide_banner", "-i", inputPath]);
        if (signal.aborted) {
            throw abortError();
        }
        callbacks.onProgress(100);
        return parseSubtitleStreams(engine.logs);
    } finally {
        await engine.dispose();
    }
}

export async function extractVideoSubtitle(
    videoFile: File,
    streamIndex: number,
    callbacks: SubtitleFfmpegCallbacks,
    signal: AbortSignal,
): Promise<string> {
    if (videoFile.size >= MAX_MEDIA_FILE_SIZE) {
        throw new Error("This video exceeds the browser's 2 GB limit.");
    }

    const outputPath = "/extracted.srt";
    callbacks.onPhase("loading");
    callbacks.onProgress(10);
    const engine = await createMediaEngine({ files: [videoFile], signal });

    try {
        const inputPath = engine.inputPaths[0];
        if (!inputPath) {
            throw new Error("Could not mount the video file.");
        }

        callbacks.onPhase("processing");
        callbacks.onDetail?.(`Extracting subtitle track #${streamIndex}…`);
        engine.clearLogs();
        const command = buildExtractSubtitleCommand(inputPath, streamIndex, outputPath);
        const exitCode = await engine.run(command);

        if (signal.aborted) {
            throw abortError();
        }
        if (exitCode !== 0) {
            await engine.deleteFile(outputPath);
            const reason = describeFfmpegFailure(engine.logs);
            throw new Error(
                reason ??
                    "Could not extract this subtitle track (bitmap tracks like PGS/VobSub cannot be converted to text).",
            );
        }

        callbacks.onPhase("finishing");
        const bytes = await engine.readBytes(outputPath).catch(() => null);
        await engine.deleteFile(outputPath);
        if (signal.aborted) {
            throw abortError();
        }
        if (!bytes || bytes.length === 0) {
            throw new Error("Extracted subtitle track is empty.");
        }

        callbacks.onProgress(100);
        return new TextDecoder("utf-8").decode(bytes);
    } finally {
        await engine.dispose();
    }
}

export async function muxSubtitleIntoVideo(
    videoFile: File,
    cues: readonly SubtitleCue[],
    container: SubtitleMuxContainer,
    callbacks: SubtitleFfmpegCallbacks,
    signal: AbortSignal,
): Promise<{ blob: Blob; fileName: string }> {
    if (cues.length === 0) {
        throw new Error("Add at least one subtitle cue before muxing.");
    }
    if (videoFile.size >= MAX_MEDIA_FILE_SIZE) {
        throw new Error("This video exceeds the browser's 2 GB limit.");
    }

    const srtContent = serializeSrt(cues);
    const srtFile = new File([srtContent], "subtitles.srt", { type: "application/x-subrip" });
    const outputPath = `/muxed.${container}`;

    callbacks.onPhase("loading");
    callbacks.onProgress(10);
    const engine = await createMediaEngine({ files: [videoFile, srtFile], signal });

    try {
        const videoInputPath = engine.inputPaths[0];
        const subtitleInputPath = engine.inputPaths[1];
        if (!videoInputPath || !subtitleInputPath) {
            throw new Error("Could not mount input files.");
        }

        callbacks.onPhase("processing");
        callbacks.onDetail?.(`Embedding soft subtitles into ${container.toUpperCase()}…`);
        engine.clearLogs();

        const command = buildMuxSubtitleCommand(
            videoInputPath,
            subtitleInputPath,
            container,
            outputPath,
        );
        const exitCode = await engine.run(command);

        if (signal.aborted) {
            throw abortError();
        }
        if (exitCode !== 0) {
            await engine.deleteFile(outputPath);
            const reason = describeFfmpegFailure(engine.logs);
            throw new Error(
                reason ??
                    `Could not mux into ${container.toUpperCase()} without re-encoding. Try MKV for broad codec compatibility.`,
            );
        }

        callbacks.onPhase("finishing");
        const bytes = await engine.readBytes(outputPath).catch(() => null);
        await engine.deleteFile(outputPath);

        if (signal.aborted) {
            throw abortError();
        }
        if (!bytes || bytes.length === 0) {
            throw new Error("FFmpeg produced an empty video file.");
        }

        callbacks.onProgress(100);
        const mimeType = container === "mp4" ? "video/mp4" : "video/x-matroska";
        return {
            blob: new Blob([bytes.slice().buffer], { type: mimeType }),
            fileName: `${safeBaseName(videoFile.name)}-subtitled.${container}`,
        };
    } finally {
        await engine.dispose();
    }
}
