import type { MediaContainer, MediaEngine, MediaInfo, MediaStreamInfo } from "../types/media.ts";
import { parseDurationFromLogs } from "./audioExtractorUtils.ts";

const CONTAINER_PATTERN = /Input #0,\s*(.+?),\s*from '/;
const BITRATE_PATTERN = /bitrate:\s*(\d+) kb\/s/;
const STREAM_PATTERN =
    /Stream #0:(\d+)(?:\[[^\]]*\])?(?:\([^)]*\))?: (Video|Audio|Subtitle|Data): ([a-zA-Z0-9_]+)/;
const DIMENSION_PATTERN = /\b(\d{2,5})x(\d{2,5})\b/;
const FPS_PATTERN = /(\d+(?:\.\d+)?) fps/;
const SAMPLE_RATE_PATTERN = /(\d+) Hz/;
const CHANNEL_PATTERN = /\b(mono|stereo)\b|(\d+) channels/;
const ROTATION_PATTERN = /displaymatrix: rotation of (-?\d+(?:\.\d+)?) degrees/;

const KIND_LABELS: Record<string, MediaStreamInfo["kind"]> = {
    Video: "video",
    Audio: "audio",
    Subtitle: "subtitle",
    Data: "data",
};

const CODEC_LABELS: Record<string, string> = {
    h264: "H.264",
    hevc: "HEVC",
    mpeg4: "MPEG-4",
    av1: "AV1",
    vp8: "VP8",
    vp9: "VP9",
    aac: "AAC",
    mp3: "MP3",
    opus: "Opus",
    vorbis: "Vorbis",
    flac: "FLAC",
    ac3: "AC-3",
    eac3: "E-AC-3",
    alac: "ALAC",
    pcm_s16le: "PCM",
    pcm_s24le: "PCM",
};

const COPY_VIDEO_CODECS: Record<MediaContainer, Set<string>> = {
    mp4: new Set(["h264", "hevc", "mpeg4", "av1"]),
    mov: new Set(["h264", "hevc", "mpeg4", "av1"]),
    mkv: new Set(),
    webm: new Set(["vp8", "vp9", "av1"]),
};

const COPY_AUDIO_CODECS: Record<MediaContainer, Set<string>> = {
    mp4: new Set(["aac", "mp3", "ac3", "eac3", "alac", "opus"]),
    mov: new Set(["aac", "mp3", "ac3", "eac3", "alac", "opus"]),
    mkv: new Set(),
    webm: new Set(["opus", "vorbis"]),
};

function parseStreamLine(line: string): MediaStreamInfo | null {
    const match = STREAM_PATTERN.exec(line);
    if (!match) {
        return null;
    }

    const kind = KIND_LABELS[match[2]];
    if (!kind) {
        return null;
    }

    const dimensions = kind === "video" ? DIMENSION_PATTERN.exec(line) : null;
    const fps = kind === "video" ? FPS_PATTERN.exec(line) : null;
    const sampleRate = kind === "audio" ? SAMPLE_RATE_PATTERN.exec(line) : null;
    const channels = kind === "audio" ? CHANNEL_PATTERN.exec(line) : null;

    let channelCount: number | null = null;
    if (channels) {
        if (channels[1] === "mono") {
            channelCount = 1;
        } else if (channels[1] === "stereo") {
            channelCount = 2;
        } else if (channels[2]) {
            channelCount = Number(channels[2]);
        }
    }

    return {
        index: Number(match[1]),
        kind,
        codec: match[3] || null,
        width: dimensions ? Number(dimensions[1]) : null,
        height: dimensions ? Number(dimensions[2]) : null,
        fps: fps ? Number(fps[1]) : null,
        sampleRate: sampleRate ? Number(sampleRate[1]) : null,
        channels: channelCount,
    };
}

function normalizeRotation(degrees: number): number {
    return (Math.round(Math.abs(degrees) / 90) * 90) % 360;
}

function formatCodec(codec: string | null): string {
    if (!codec) {
        return "Unknown";
    }
    return CODEC_LABELS[codec.toLowerCase()] ?? codec.toUpperCase();
}

export function parseMediaInfo(lines: string[]): MediaInfo {
    let container: string | null = null;
    let video: MediaStreamInfo | null = null;
    let audio: MediaStreamInfo | null = null;
    let rotation = 0;

    for (const line of lines) {
        if (container === null) {
            const containerMatch = CONTAINER_PATTERN.exec(line);
            if (containerMatch) {
                container = containerMatch[1].trim();
            }
        }

        const stream = parseStreamLine(line);
        if (stream) {
            if (stream.kind === "video" && video === null) {
                video = stream;
            } else if (stream.kind === "audio" && audio === null) {
                audio = stream;
            }
        }

        if (rotation === 0) {
            const rotationMatch = ROTATION_PATTERN.exec(line);
            if (rotationMatch) {
                rotation = normalizeRotation(Number(rotationMatch[1]));
            }
        }
    }

    let bitrateKbps: number | null = null;
    const durationLine = lines.find((line) => line.includes("Duration:"));
    if (durationLine) {
        const bitrateMatch = BITRATE_PATTERN.exec(durationLine);
        if (bitrateMatch) {
            bitrateKbps = Number(bitrateMatch[1]);
        }
    }

    return {
        container,
        duration: parseDurationFromLogs(lines),
        bitrateKbps,
        rotation,
        video,
        audio,
    };
}

export async function probeMedia(engine: MediaEngine, inputPath: string): Promise<MediaInfo> {
    engine.clearLogs();
    await engine.run(["-hide_banner", "-i", inputPath]);
    const info = parseMediaInfo(engine.logs);
    if (!info.container) {
        throw new Error("The local media engine could not read this file.");
    }
    return info;
}

export function canCopyToContainer(
    info: MediaInfo,
    container: MediaContainer,
): { ok: boolean; reason: string | null } {
    if (!info.video) {
        return { ok: false, reason: "This file has no video stream to copy." };
    }

    if (container === "mkv") {
        return { ok: true, reason: null };
    }

    const videoCodec = info.video.codec?.toLowerCase() ?? "";
    if (!COPY_VIDEO_CODECS[container].has(videoCodec)) {
        return {
            ok: false,
            reason: `${formatCodec(info.video.codec)} video cannot be copied into ${container.toUpperCase()} without re-encoding.`,
        };
    }

    if (info.audio) {
        const audioCodec = info.audio.codec?.toLowerCase() ?? "";
        if (!COPY_AUDIO_CODECS[container].has(audioCodec)) {
            return {
                ok: false,
                reason: `${formatCodec(info.audio.codec)} audio cannot be copied into ${container.toUpperCase()} without re-encoding.`,
            };
        }
    }

    return { ok: true, reason: null };
}

export function describeFfmpegFailure(lines: string[]): string | null {
    let fallback: string | null = null;

    for (let index = lines.length - 1; index >= 0; index -= 1) {
        const line = lines[index].trim();
        if (!line) {
            continue;
        }

        const cleaned = line.replace(/^\[[^\]]+\]\s*/, "").slice(0, 240);
        // "Conversion failed!" is the generic trailer, not the actual reason.
        if (/^Conversion failed!?$/i.test(cleaned)) {
            fallback ??= cleaned;
            continue;
        }

        if (/(^|\s)(error|fatal)(:|\s)/i.test(line) || /Invalid data/i.test(line)) {
            return cleaned;
        }
    }

    return fallback;
}
