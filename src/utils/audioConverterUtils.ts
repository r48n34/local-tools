import type {
    AudioConvertCommandOptions,
    AudioConverterChannels,
    AudioConverterFormat,
    AudioConverterFormatId,
    AudioConverterSampleRate,
    AudioConverterSettings,
} from "../types/audioConverter.ts";

const INVALID_FILE_NAME_CHARACTERS = /[<>:"/\\|?*\p{Cc}]/gu;

export const CONVERTER_FORMATS: AudioConverterFormat[] = [
    {
        id: "mp3",
        label: "MP3 — best compatibility",
        shortLabel: "MP3",
        extension: "mp3",
        mimeType: "audio/mpeg",
        qualityLabel: "Bitrate",
        qualities: [
            { value: "64", label: "64 kbps (speech / small)" },
            { value: "96", label: "96 kbps (voice)" },
            { value: "128", label: "128 kbps (standard)" },
            { value: "192", label: "192 kbps (recommended)" },
            { value: "256", label: "256 kbps (high)" },
            { value: "320", label: "320 kbps (maximum)" },
        ],
        defaultQuality: "192",
    },
    {
        id: "m4a",
        label: "M4A (AAC) — compact & modern",
        shortLabel: "M4A",
        extension: "m4a",
        mimeType: "audio/mp4",
        qualityLabel: "Bitrate",
        qualities: [
            { value: "64", label: "64 kbps (speech)" },
            { value: "96", label: "96 kbps (compact)" },
            { value: "128", label: "128 kbps (recommended)" },
            { value: "192", label: "192 kbps (high)" },
            { value: "256", label: "256 kbps (maximum)" },
        ],
        defaultQuality: "128",
    },
    {
        id: "opus",
        label: "Opus — smallest file size",
        shortLabel: "OPUS",
        extension: "opus",
        mimeType: "audio/opus",
        qualityLabel: "Bitrate",
        qualities: [
            { value: "32", label: "32 kbps (ultra-small voice)" },
            { value: "64", label: "64 kbps (voice / podcast)" },
            { value: "96", label: "96 kbps (recommended)" },
            { value: "128", label: "128 kbps (music)" },
            { value: "192", label: "192 kbps (high)" },
        ],
        defaultQuality: "96",
    },
    {
        id: "ogg",
        label: "OGG (Vorbis) — open format",
        shortLabel: "OGG",
        extension: "ogg",
        mimeType: "audio/ogg",
        qualityLabel: "Vorbis quality",
        qualities: [
            { value: "2", label: "Quality 2 (~96 kbps)" },
            { value: "4", label: "Quality 4 (~128 kbps)" },
            { value: "5", label: "Quality 5 (~160 kbps)" },
            { value: "7", label: "Quality 7 (~224 kbps)" },
        ],
        defaultQuality: "5",
    },
    {
        id: "wav",
        label: "WAV — uncompressed PCM",
        shortLabel: "WAV",
        extension: "wav",
        mimeType: "audio/wav",
        qualityLabel: "Quality",
        qualities: [],
        defaultQuality: "",
    },
    {
        id: "flac",
        label: "FLAC — lossless compression",
        shortLabel: "FLAC",
        extension: "flac",
        mimeType: "audio/flac",
        qualityLabel: "Compression level",
        qualities: [
            { value: "0", label: "Level 0 (fastest)" },
            { value: "5", label: "Level 5 (balanced)" },
            { value: "8", label: "Level 8 (smallest)" },
        ],
        defaultQuality: "5",
    },
];

export const CONVERTER_SAMPLE_RATE_OPTIONS: Array<{
    value: string;
    label: string;
    numericValue: AudioConverterSampleRate;
}> = [
    { value: "source", label: "Keep original sample rate", numericValue: "source" },
    { value: "48000", label: "48 kHz (video & Opus standard)", numericValue: 48000 },
    { value: "44100", label: "44.1 kHz (CD quality)", numericValue: 44100 },
    { value: "32000", label: "32 kHz (podcast / voice)", numericValue: 32000 },
    { value: "22050", label: "22.05 kHz (compact speech)", numericValue: 22050 },
];

export const CONVERTER_CHANNEL_OPTIONS: Array<{
    value: AudioConverterChannels;
    label: string;
}> = [
    { value: "source", label: "Keep original channels" },
    { value: "stereo", label: "Stereo (2 channels)" },
    { value: "mono", label: "Mono (1 channel — smaller voice files)" },
];

export function getConverterFormat(id: AudioConverterFormatId): AudioConverterFormat {
    const format = CONVERTER_FORMATS.find((item) => item.id === id);
    if (!format) {
        throw new Error(`Unknown audio format: ${id}`);
    }
    return format;
}

export function isValidConverterQuality(
    formatId: AudioConverterFormatId,
    quality: string,
): boolean {
    const format = getConverterFormat(formatId);
    if (format.qualities.length === 0) {
        return quality === "";
    }
    return format.qualities.some((option) => option.value === quality);
}

export function getConvertedAudioName(sourceName: string, extension: string): string {
    const baseName = sourceName.replace(/\.[^/.]+$/, "").trim();
    const safeName = baseName.replace(INVALID_FILE_NAME_CHARACTERS, "_").replace(/[. ]+$/g, "");
    const safeExtension = extension.replace(/^\./, "").trim();
    return `${safeName || "audio"}${safeExtension ? `.${safeExtension}` : ""}`;
}

export function computeSizeSavings(
    originalBytes: number,
    convertedBytes: number,
): { deltaBytes: number; percentSaved: number } {
    if (!Number.isFinite(originalBytes) || originalBytes <= 0 || !Number.isFinite(convertedBytes)) {
        return { deltaBytes: 0, percentSaved: 0 };
    }
    const deltaBytes = originalBytes - convertedBytes;
    const percentSaved = Math.round((deltaBytes / originalBytes) * 100);
    return { deltaBytes, percentSaved };
}

function buildCodecArgs(settings: AudioConverterSettings): string[] {
    const { formatId, quality } = settings;
    switch (formatId) {
        case "mp3":
            return ["-c:a", "libmp3lame", "-b:a", `${quality}k`];
        case "m4a":
            return ["-c:a", "aac", "-b:a", `${quality}k`, "-movflags", "+faststart"];
        case "opus":
            // Use FFmpeg's native opus encoder: libopus in @ffmpeg/core@0.12.10 traps WASM on stereo input.
            return ["-c:a", "opus", "-strict", "-2", "-b:a", `${quality}k`];
        case "ogg":
            return ["-c:a", "libvorbis", "-q:a", quality];
        case "wav":
            return ["-c:a", "pcm_s16le"];
        case "flac":
            return ["-c:a", "flac", "-compression_level", quality];
    }
}

export function buildAudioConvertCommand(options: AudioConvertCommandOptions): string[] {
    const { inputPath, outputPath, settings } = options;
    if (!inputPath || !outputPath) {
        throw new Error("Input and output paths are required");
    }

    const format = getConverterFormat(settings.formatId);
    if (!isValidConverterQuality(settings.formatId, settings.quality)) {
        throw new Error(`Unsupported ${format.shortLabel} quality: ${settings.quality}`);
    }

    const args = ["-i", inputPath, "-map", "0:a:0", "-vn", ...buildCodecArgs(settings)];

    // Opus only supports specific sample rates (8/12/16/24/48 kHz); 48 kHz is safest when resampling.
    if (settings.sampleRate !== "source") {
        const rate = settings.formatId === "opus" ? 48000 : settings.sampleRate;
        args.push("-ar", String(rate));
    } else if (settings.formatId === "opus") {
        args.push("-ar", "48000");
    }

    if (settings.channels === "mono") {
        args.push("-ac", "1");
    } else if (settings.channels === "stereo") {
        args.push("-ac", "2");
    }

    if (settings.stripMetadata) {
        args.push("-map_metadata", "-1");
    }

    args.push(outputPath);
    return args;
}
