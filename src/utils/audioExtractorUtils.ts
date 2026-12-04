import type {
    AudioCommandOptions,
    AudioFormat,
    AudioFormatId,
    AudioTrimCommandOptions,
} from "../types/audioExtractor.ts";

export const AUDIO_FORMATS: AudioFormat[] = [
    {
        id: "mp3",
        label: "MP3",
        extension: "mp3",
        mimeType: "audio/mpeg",
        qualityLabel: "Bitrate",
        qualities: [
            { value: "128", label: "128 kbps" },
            { value: "192", label: "192 kbps (recommended)" },
            { value: "256", label: "256 kbps" },
            { value: "320", label: "320 kbps" },
        ],
        defaultQuality: "192",
    },
    {
        id: "m4a",
        label: "M4A (AAC)",
        extension: "m4a",
        mimeType: "audio/mp4",
        qualityLabel: "Bitrate",
        qualities: [
            { value: "128", label: "128 kbps" },
            { value: "192", label: "192 kbps (recommended)" },
            { value: "256", label: "256 kbps" },
        ],
        defaultQuality: "192",
    },
    {
        id: "wav",
        label: "WAV (PCM)",
        extension: "wav",
        mimeType: "audio/wav",
        qualityLabel: "Quality",
        qualities: [],
        defaultQuality: "",
    },
    {
        id: "ogg",
        label: "OGG (Vorbis)",
        extension: "ogg",
        mimeType: "audio/ogg",
        qualityLabel: "Vorbis quality",
        qualities: [
            { value: "3", label: "Quality 3 (~112 kbps)" },
            { value: "5", label: "Quality 5 (~160 kbps)" },
            { value: "7", label: "Quality 7 (~224 kbps)" },
        ],
        defaultQuality: "5",
    },
    {
        id: "flac",
        label: "FLAC",
        extension: "flac",
        mimeType: "audio/flac",
        qualityLabel: "Compression",
        qualities: [
            { value: "0", label: "Fastest (level 0)" },
            { value: "5", label: "Balanced (level 5)" },
            { value: "8", label: "Smallest (level 8)" },
        ],
        defaultQuality: "5",
    },
];

export function getAudioFormat(id: AudioFormatId): AudioFormat {
    const format = AUDIO_FORMATS.find((item) => item.id === id);
    if (!format) {
        throw new Error(`Unknown audio format: ${id}`);
    }
    return format;
}

function isValidQuality(format: AudioFormat, quality: string) {
    if (format.qualities.length === 0) {
        return quality === "";
    }
    return format.qualities.some((option) => option.value === quality);
}

function decimal(value: number) {
    return Number(value.toFixed(3)).toString();
}

function codecArgs(formatId: AudioFormatId, quality: string): string[] {
    switch (formatId) {
        case "mp3":
            return ["-c:a", "libmp3lame", "-b:a", `${quality}k`, "-ar", "48000", "-ac", "2"];
        case "m4a":
            return [
                "-c:a",
                "aac",
                "-b:a",
                `${quality}k`,
                "-ar",
                "48000",
                "-ac",
                "2",
                "-movflags",
                "+faststart",
            ];
        case "wav":
            return ["-c:a", "pcm_s16le"];
        case "ogg":
            return ["-c:a", "libvorbis", "-q:a", quality, "-ar", "48000", "-ac", "2"];
        case "flac":
            return ["-c:a", "flac", "-compression_level", quality];
    }
}

export function buildAudioExtractCommand(options: AudioCommandOptions): string[] {
    const { formatId, quality, inputPath, outputPath } = options;
    if (!inputPath || !outputPath) {
        throw new Error("Input and output paths are required");
    }

    const format = getAudioFormat(formatId);
    if (!isValidQuality(format, quality)) {
        throw new Error(`Unsupported ${format.label} quality: ${quality}`);
    }

    return ["-i", inputPath, "-map", "0:a:0", "-vn", ...codecArgs(formatId, quality), outputPath];
}

export function buildAudioTrimCommand(options: AudioTrimCommandOptions): string[] {
    const { formatId, quality, inputPath, outputPath, start, end } = options;
    if (!inputPath || !outputPath) {
        throw new Error("Input and output paths are required");
    }
    if (!Number.isFinite(start) || !Number.isFinite(end) || start < 0 || end - start < 0.1) {
        throw new Error("A trim range of at least 0.1 seconds is required");
    }

    const format = getAudioFormat(formatId);
    if (!isValidQuality(format, quality)) {
        throw new Error(`Unsupported ${format.label} quality: ${quality}`);
    }

    return [
        "-ss",
        decimal(start),
        "-i",
        inputPath,
        "-t",
        decimal(end - start),
        "-map",
        "0:a:0",
        "-vn",
        ...codecArgs(formatId, quality),
        outputPath,
    ];
}

const INPUT_DURATION_PATTERN = /Duration:\s*(\d+):(\d+):(\d+(?:\.\d+)?)/;
const PROGRESS_TIME_PATTERN = /time=(\d+):(\d+):(\d+(?:\.\d+)?)/g;

function clockToSeconds(hours: string, minutes: string, seconds: string) {
    return Number(hours) * 3600 + Number(minutes) * 60 + Number(seconds);
}

/**
 * ffprobe returns -1 for real media in the bundled ffmpeg-core, so the engine
 * reads the duration from ffmpeg's own log output instead.
 */
export function parseDurationFromLogs(lines: string[]): number | null {
    for (const line of lines) {
        const match = INPUT_DURATION_PATTERN.exec(line);
        if (match) {
            return clockToSeconds(match[1], match[2], match[3]);
        }
    }
    return null;
}

export function parseLastTimeFromLogs(lines: string[]): number | null {
    let last: number | null = null;
    for (const line of lines) {
        for (const match of line.matchAll(PROGRESS_TIME_PATTERN)) {
            last = clockToSeconds(match[1], match[2], match[3]);
        }
    }
    return last;
}

const INVALID_FILE_NAME_CHARACTERS = /[<>:"/\\|?*\p{Cc}]/gu;

export function getAudioDownloadName(sourceName: string, extension: string): string {
    const baseName = sourceName.replace(/\.[^/.]+$/, "").trim();
    const safeName = baseName.replace(INVALID_FILE_NAME_CHARACTERS, "_").replace(/[. ]+$/g, "");
    const safeExtension = extension.replace(/^\./, "").trim();
    return `${safeName || "audio"}${safeExtension ? `.${safeExtension}` : ""}`;
}

function fileTimeTag(seconds: number) {
    const total = Math.max(0, Math.round(seconds));
    const minutes = Math.floor(total / 60);
    const remaining = total % 60;
    return `${minutes}m${String(remaining).padStart(2, "0")}s`;
}

export function getTrimmedDownloadName(fileName: string, start: number, end: number): string {
    const dot = fileName.lastIndexOf(".");
    const stem = dot > 0 ? fileName.slice(0, dot) : fileName;
    const extension = dot > 0 ? fileName.slice(dot) : "";
    return `${stem || "audio"}_trim_${fileTimeTag(start)}-${fileTimeTag(end)}${extension}`;
}

export function formatAudioTimestamp(seconds: number): string {
    if (!Number.isFinite(seconds) || seconds < 0) {
        return "0:00.0";
    }

    const rounded = Math.round(seconds * 10) / 10;
    const hours = Math.floor(rounded / 3600);
    const minutes = Math.floor((rounded % 3600) / 60);
    const remaining = rounded % 60;
    const secondsText = remaining.toFixed(1).padStart(4, "0");

    if (hours > 0) {
        return `${hours}:${String(minutes).padStart(2, "0")}:${secondsText}`;
    }
    return `${minutes}:${secondsText}`;
}

export function parseAudioTimestamp(value: string): number | null {
    const trimmed = value.trim();
    if (!trimmed) {
        return null;
    }

    const parts = trimmed.split(":");
    if (parts.length > 3 || parts.some((part) => part.trim() === "")) {
        return null;
    }

    let total = 0;
    for (const part of parts) {
        const number = Number(part);
        if (!Number.isFinite(number) || number < 0) {
            return null;
        }
        total = total * 60 + number;
    }

    return total;
}

export function formatAudioDuration(seconds: number): string {
    if (!Number.isFinite(seconds) || seconds <= 0) {
        return "0:00";
    }

    const totalSeconds = Math.round(seconds);
    const hours = Math.floor(totalSeconds / 3600);
    const minutes = Math.floor((totalSeconds % 3600) / 60);
    const remainingSeconds = totalSeconds % 60;

    if (hours > 0) {
        return `${hours}:${String(minutes).padStart(2, "0")}:${String(remainingSeconds).padStart(2, "0")}`;
    }

    return `${minutes}:${String(remainingSeconds).padStart(2, "0")}`;
}

export function formatFileSize(bytes: number): string {
    if (!Number.isFinite(bytes) || bytes < 0) {
        return "—";
    }
    if (bytes < 1024) {
        return `${Math.round(bytes)} B`;
    }

    const units = ["KB", "MB", "GB", "TB"];
    let value = bytes / 1024;
    let unitIndex = 0;
    while (value >= 1024 && unitIndex < units.length - 1) {
        value /= 1024;
        unitIndex += 1;
    }

    return `${value.toFixed(value >= 10 ? 0 : 1)} ${units[unitIndex]}`;
}
