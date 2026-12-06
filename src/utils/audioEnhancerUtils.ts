import type {
    AudioEnhancerSettings,
    EnhancerPresetId,
    NoiseReductionLevel,
} from "../types/audioEnhancer.ts";
import type { AudioFormatId } from "../types/audioExtractor.ts";
import { getAudioFormat } from "./audioExtractorUtils.ts";

const INVALID_FILE_NAME_CHARACTERS = /[<>:"/\\|?*\p{Cc}]/gu;

export const DEFAULT_ENHANCER_SETTINGS: AudioEnhancerSettings = {
    gainDb: 0,
    normalizeMode: "off",
    limiter: false,
    highpassHz: 0,
    lowpassHz: 0,
    noiseReduction: "off",
    compressor: false,
    removeSilence: false,
    silenceThresholdDb: -40,
    silenceMinSec: 0.7,
    speed: 1,
    bassDb: 0,
    midDb: 0,
    trebleDb: 0,
    reverse: false,
    formatId: "mp3",
    quality: "192",
};

export interface EnhancerPresetDefinition {
    id: Exclude<EnhancerPresetId, "custom">;
    label: string;
    description: string;
    patch: Partial<AudioEnhancerSettings>;
}

export const ENHANCER_PRESETS: EnhancerPresetDefinition[] = [
    {
        id: "podcast",
        label: "Podcast Voice",
        description: "Rumble cut, light denoise, speech compression, and EBU R128 loudness",
        patch: {
            gainDb: 0,
            normalizeMode: "loudnorm",
            limiter: true,
            highpassHz: 85,
            lowpassHz: 14000,
            noiseReduction: "light",
            compressor: true,
            removeSilence: false,
            speed: 1,
            bassDb: 1.5,
            midDb: 2,
            trebleDb: 1.5,
            reverse: false,
        },
    },
    {
        id: "voice-memo",
        label: "Clean Voice Memo",
        description: "Stronger noise reduction, high-pass hum removal, and silence trim",
        patch: {
            gainDb: 3,
            normalizeMode: "dynaudnorm",
            limiter: true,
            highpassHz: 110,
            lowpassHz: 10000,
            noiseReduction: "medium",
            compressor: true,
            removeSilence: true,
            silenceThresholdDb: -38,
            silenceMinSec: 0.7,
            speed: 1,
            bassDb: -1,
            midDb: 2.5,
            trebleDb: 1,
            reverse: false,
        },
    },
    {
        id: "loud-clear",
        label: "Loud & Clear",
        description: "Boost quiet audio safely with dynamic normalization and soft limiter",
        patch: {
            gainDb: 6,
            normalizeMode: "loudnorm",
            limiter: true,
            highpassHz: 60,
            lowpassHz: 0,
            noiseReduction: "off",
            compressor: true,
            removeSilence: false,
            speed: 1,
            bassDb: 0,
            midDb: 1.5,
            trebleDb: 1.5,
            reverse: false,
        },
    },
    {
        id: "fast-listen",
        label: "1.25× Lecture / Study",
        description: "Speed up playback without changing pitch and trim long pauses",
        patch: {
            gainDb: 0,
            normalizeMode: "loudnorm",
            limiter: false,
            highpassHz: 80,
            lowpassHz: 0,
            noiseReduction: "light",
            compressor: false,
            removeSilence: true,
            silenceThresholdDb: -40,
            silenceMinSec: 0.6,
            speed: 1.25,
            bassDb: 0,
            midDb: 1,
            trebleDb: 0,
            reverse: false,
        },
    },
];

const NOISE_REDUCTION_DB: Record<Exclude<NoiseReductionLevel, "off">, number> = {
    light: 10,
    medium: 18,
    strong: 28,
};

function decimal(value: number): string {
    return Number(value.toFixed(3)).toString();
}

function isValidQuality(formatId: AudioFormatId, quality: string): boolean {
    const format = getAudioFormat(formatId);
    if (format.qualities.length === 0) {
        return quality === "";
    }
    return format.qualities.some((option) => option.value === quality);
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

/**
 * FFmpeg's `atempo` accepts [0.5, 2.0] per stage, so speeds outside that range
 * are split into chained `atempo` filters.
 */
export function buildAtempoFilters(speed: number): string[] {
    if (!Number.isFinite(speed) || speed <= 0) {
        throw new Error("Playback speed must be a positive number.");
    }
    const clamped = Math.min(4, Math.max(0.25, speed));
    if (Math.abs(clamped - 1) < 0.005) {
        return [];
    }

    const stages: string[] = [];
    let remaining = clamped;

    while (remaining > 2) {
        stages.push("atempo=2");
        remaining /= 2;
    }
    while (remaining < 0.5) {
        stages.push("atempo=0.5");
        remaining /= 0.5;
    }

    if (Math.abs(remaining - 1) >= 0.005) {
        stages.push(`atempo=${decimal(remaining)}`);
    }

    return stages;
}

export function buildEnhancerFilterChain(settings: AudioEnhancerSettings): string[] {
    const filters: string[] = [];

    if (settings.highpassHz > 0) {
        const freq = Math.min(500, Math.max(20, Math.round(settings.highpassHz)));
        filters.push(`highpass=f=${freq}`);
    }

    if (settings.lowpassHz > 0) {
        const freq = Math.min(20000, Math.max(2000, Math.round(settings.lowpassHz)));
        filters.push(`lowpass=f=${freq}`);
    }

    if (settings.noiseReduction !== "off") {
        const nr = NOISE_REDUCTION_DB[settings.noiseReduction];
        filters.push(`afftdn=nr=${nr}:nf=-30:tn=1`);
    }

    if (Math.abs(settings.bassDb) >= 0.25) {
        const gain = Math.min(12, Math.max(-12, settings.bassDb));
        filters.push(`equalizer=f=120:t=q:w=1:g=${decimal(gain)}`);
    }
    if (Math.abs(settings.midDb) >= 0.25) {
        const gain = Math.min(12, Math.max(-12, settings.midDb));
        filters.push(`equalizer=f=1000:t=q:w=1:g=${decimal(gain)}`);
    }
    if (Math.abs(settings.trebleDb) >= 0.25) {
        const gain = Math.min(12, Math.max(-12, settings.trebleDb));
        filters.push(`equalizer=f=6000:t=q:w=1:g=${decimal(gain)}`);
    }

    if (settings.compressor) {
        filters.push("acompressor=threshold=-18dB:ratio=3:attack=15:release=180:makeup=2");
    }

    if (settings.removeSilence) {
        const thresh = Math.min(-10, Math.max(-70, Math.round(settings.silenceThresholdDb)));
        const minSec = Math.min(5, Math.max(0.2, settings.silenceMinSec));
        filters.push(
            `silenceremove=stop_periods=-1:stop_duration=${decimal(minSec)}:stop_threshold=${thresh}dB`,
        );
    }

    if (settings.normalizeMode === "loudnorm") {
        // loudnorm internally upsamples to 192 kHz; resample back to 48 kHz to avoid bloated WAV/FLAC files.
        filters.push("loudnorm=I=-16:TP=-1.5:LRA=11", "aresample=48000");
    } else if (settings.normalizeMode === "dynaudnorm") {
        filters.push("dynaudnorm=f=150:g=15");
    }

    // Apply manual gain after loudness normalization so the gain slider still takes effect.
    if (Math.abs(settings.gainDb) >= 0.25) {
        const gain = Math.min(24, Math.max(-18, settings.gainDb));
        filters.push(`volume=${decimal(gain)}dB`);
    }

    if (settings.limiter) {
        filters.push("alimiter=limit=0.95:attack=5:release=50");
    }

    filters.push(...buildAtempoFilters(settings.speed));

    if (settings.reverse) {
        filters.push("areverse");
    }

    return filters;
}

export interface EnhanceCommandOptions {
    inputPath: string;
    outputPath: string;
    settings: AudioEnhancerSettings;
}

export function buildAudioEnhanceCommand(options: EnhanceCommandOptions): {
    args: string[];
    filters: string[];
} {
    const { inputPath, outputPath, settings } = options;
    if (!inputPath || !outputPath) {
        throw new Error("Input and output paths are required");
    }

    const format = getAudioFormat(settings.formatId);
    if (!isValidQuality(settings.formatId, settings.quality)) {
        throw new Error(`Unsupported ${format.label} quality: ${settings.quality}`);
    }

    const filters = buildEnhancerFilterChain(settings);
    const args = ["-i", inputPath, "-map", "0:a:0", "-vn"];
    if (filters.length > 0) {
        args.push("-af", filters.join(","));
    }
    args.push(...codecArgs(settings.formatId, settings.quality), outputPath);

    return { args, filters };
}

export function getEnhancedFileName(sourceName: string, extension: string): string {
    const baseName = sourceName.replace(/\.[^/.]+$/, "").trim();
    const safeName = baseName.replace(INVALID_FILE_NAME_CHARACTERS, "_").replace(/[. ]+$/g, "");
    const safeExtension = extension.replace(/^\./, "").trim();
    return `${safeName || "audio"}-enhanced${safeExtension ? `.${safeExtension}` : ""}`;
}
