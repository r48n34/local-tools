import type {
    AudioCombineInputClip,
    AudioCombinerChannels,
    AudioCombinerClip,
    AudioCombinerSampleRate,
    AudioCombinerSettings,
} from "../types/audioCombiner.ts";
import type { AudioFormatId } from "../types/audioExtractor.ts";
import { getAudioFormat } from "./audioExtractorUtils.ts";

export const MIN_CLIP_TRIM_DURATION = 0.1;
export const MAX_GAP_SECONDS = 10;
export const MIN_CROSSFADE_SECONDS = 0.2;
export const MAX_CROSSFADE_SECONDS = 5;
export const DEFAULT_OUTPUT_NAME = "combined-audio";

const METADATA_TIMEOUT_MS = 4000;
const INVALID_FILE_NAME_CHARACTERS = /[<>:"/\\|?*\p{Cc}]/gu;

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

function probeBrowserAudioDuration(objectUrl: string): Promise<number | null> {
    if (typeof document === "undefined") {
        return Promise.resolve(null);
    }

    return new Promise((resolve) => {
        const audio = document.createElement("audio");
        audio.preload = "metadata";

        let settled = false;
        const finish = (duration: number | null) => {
            if (settled) {
                return;
            }
            settled = true;
            window.clearTimeout(timer);
            audio.removeEventListener("loadedmetadata", handleLoaded);
            audio.removeEventListener("error", handleError);
            audio.removeAttribute("src");
            audio.load();
            resolve(duration);
        };

        const handleLoaded = () => {
            const value = audio.duration;
            finish(Number.isFinite(value) && value > 0 ? value : null);
        };
        const handleError = () => finish(null);

        const timer = window.setTimeout(() => finish(null), METADATA_TIMEOUT_MS);
        audio.addEventListener("loadedmetadata", handleLoaded, { once: true });
        audio.addEventListener("error", handleError, { once: true });
        audio.src = objectUrl;
    });
}

/**
 * Wraps a user-selected audio file into a combiner clip with a preview URL and
 * browser-detected duration (falling back to null when only FFmpeg can decode it).
 */
export async function createAudioCombinerClip(file: File): Promise<AudioCombinerClip> {
    const objectUrl = URL.createObjectURL(file);
    const duration = await probeBrowserAudioDuration(objectUrl);

    return {
        id: crypto.randomUUID(),
        file,
        name: file.name,
        objectUrl,
        duration,
        trimStart: 0,
        trimEnd: duration,
    };
}

export function disposeAudioCombinerClip(clip: Pick<AudioCombinerClip, "objectUrl">): void {
    if (clip.objectUrl) {
        URL.revokeObjectURL(clip.objectUrl);
    }
}

export function getEffectiveClipDuration(
    clip: Pick<AudioCombineInputClip, "duration" | "trimStart" | "trimEnd">,
): number | null {
    const start = Math.max(0, Number.isFinite(clip.trimStart) ? clip.trimStart : 0);
    if (clip.trimEnd !== null && Number.isFinite(clip.trimEnd)) {
        const effectiveEnd =
            clip.duration !== null && Number.isFinite(clip.duration)
                ? Math.min(clip.trimEnd, clip.duration)
                : clip.trimEnd;
        return Math.max(0, effectiveEnd - start);
    }
    if (clip.duration !== null && Number.isFinite(clip.duration)) {
        return Math.max(0, clip.duration - start);
    }
    return null;
}

export function isClipTrimmed(
    clip: Pick<AudioCombineInputClip, "duration" | "trimStart" | "trimEnd">,
): boolean {
    if (clip.trimStart > 0.005) {
        return true;
    }
    if (clip.trimEnd !== null && clip.duration !== null && clip.trimEnd < clip.duration - 0.005) {
        return true;
    }
    if (clip.trimEnd !== null && clip.duration === null) {
        return true;
    }
    return false;
}

export function clampGapSeconds(value: number): number {
    if (!Number.isFinite(value) || value <= 0) {
        return 0;
    }
    return Math.min(MAX_GAP_SECONDS, Math.max(0, Number(value.toFixed(2))));
}

/**
 * Clamps crossfade duration so every junction has enough audio on both sides
 * for FFmpeg's `acrossfade` filter to succeed. Returns 0 when clips are too short.
 */
export function clampCrossfadeDuration(
    requestedSeconds: number,
    clipDurations: Array<number | null>,
): number {
    if (!Number.isFinite(requestedSeconds) || requestedSeconds <= 0 || clipDurations.length < 2) {
        return 0;
    }

    let limit = Math.min(MAX_CROSSFADE_SECONDS, requestedSeconds);
    for (const duration of clipDurations) {
        if (duration !== null && Number.isFinite(duration)) {
            limit = Math.min(limit, duration * 0.45);
        }
    }

    if (limit < MIN_CROSSFADE_SECONDS) {
        return 0;
    }
    return Number(limit.toFixed(3));
}

export function estimateCombinedDuration(
    clips: Array<Pick<AudioCombineInputClip, "duration" | "trimStart" | "trimEnd">>,
    settings: Pick<AudioCombinerSettings, "transition" | "gapSeconds" | "crossfadeSeconds">,
): number | null {
    if (clips.length === 0) {
        return 0;
    }

    const durations = clips.map((clip) => getEffectiveClipDuration(clip));
    if (durations.some((duration) => duration === null)) {
        return null;
    }

    const numericDurations = durations as number[];
    const sum = numericDurations.reduce((total, value) => total + value, 0);

    if (clips.length === 1) {
        return sum;
    }

    if (settings.transition === "crossfade") {
        const fade = clampCrossfadeDuration(settings.crossfadeSeconds, numericDurations);
        return Math.max(0, sum - fade * (clips.length - 1));
    }

    const gap = clampGapSeconds(settings.gapSeconds);
    return sum + gap * (clips.length - 1);
}

export function getCombinedAudioFileName(outputName: string, extension: string): string {
    const trimmed = outputName.trim();
    const safeExtension = extension.replace(/^\./, "").trim();
    const withoutSameExt =
        safeExtension && trimmed.toLowerCase().endsWith(`.${safeExtension.toLowerCase()}`)
            ? trimmed.slice(0, -(safeExtension.length + 1))
            : trimmed;
    const safeName = withoutSameExt
        .replace(INVALID_FILE_NAME_CHARACTERS, "_")
        .replace(/[. ]+$/g, "")
        .trim();
    return `${safeName || DEFAULT_OUTPUT_NAME}${safeExtension ? `.${safeExtension}` : ""}`;
}

function codecArgs(
    formatId: AudioFormatId,
    quality: string,
    sampleRate: AudioCombinerSampleRate,
    channels: AudioCombinerChannels,
): string[] {
    const channelCount = channels === "mono" ? "1" : "2";
    const rate = String(sampleRate);

    switch (formatId) {
        case "mp3":
            return ["-c:a", "libmp3lame", "-b:a", `${quality}k`, "-ar", rate, "-ac", channelCount];
        case "m4a":
            return [
                "-c:a",
                "aac",
                "-b:a",
                `${quality}k`,
                "-ar",
                rate,
                "-ac",
                channelCount,
                "-movflags",
                "+faststart",
            ];
        case "wav":
            return ["-c:a", "pcm_s16le", "-ar", rate, "-ac", channelCount];
        case "ogg":
            return ["-c:a", "libvorbis", "-q:a", quality, "-ar", rate, "-ac", channelCount];
        case "flac":
            return [
                "-c:a",
                "flac",
                "-compression_level",
                quality,
                "-ar",
                rate,
                "-ac",
                channelCount,
            ];
    }
}

export function buildAudioCombineCommand(
    clips: AudioCombineInputClip[],
    settings: AudioCombinerSettings,
    outputPath: string,
): string[] {
    if (clips.length === 0) {
        throw new Error("At least one audio clip is required");
    }
    if (!outputPath) {
        throw new Error("An output path is required");
    }

    const format = getAudioFormat(settings.formatId);
    if (!isValidQuality(settings.formatId, settings.quality)) {
        throw new Error(`Unsupported ${format.label} quality: ${settings.quality}`);
    }

    const args: string[] = [];
    for (const clip of clips) {
        if (!clip.inputPath) {
            throw new Error("Every audio clip must have an input path");
        }
        const start = Number.isFinite(clip.trimStart) ? clip.trimStart : 0;
        if (start < 0) {
            throw new Error("Clip trim start cannot be negative");
        }
        if (clip.trimEnd !== null && isClipTrimmed(clip)) {
            if (!Number.isFinite(clip.trimEnd) || clip.trimEnd - start < MIN_CLIP_TRIM_DURATION) {
                throw new Error("A trim range of at least 0.1 seconds is required");
            }
        }
        args.push("-i", clip.inputPath);
    }

    const channelLayout = settings.channels === "mono" ? "mono" : "stereo";
    const normalizeFilter = `aresample=${settings.sampleRate},aformat=sample_fmts=fltp:sample_rates=${settings.sampleRate}:channel_layouts=${channelLayout}`;
    const gap = settings.transition === "gap" ? clampGapSeconds(settings.gapSeconds) : 0;
    const effectiveDurations = clips.map((clip) => getEffectiveClipDuration(clip));
    const crossfade =
        settings.transition === "crossfade"
            ? clampCrossfadeDuration(settings.crossfadeSeconds, effectiveDurations)
            : 0;

    const filters: string[] = [];

    clips.forEach((clip, index) => {
        const parts: string[] = [];
        const trimmed = isClipTrimmed(clip);
        if (trimmed) {
            const start = Math.max(0, clip.trimStart);
            const hasEnd =
                clip.trimEnd !== null &&
                (clip.duration === null || clip.trimEnd < clip.duration - 0.005);
            const trimExpr = hasEnd
                ? `atrim=start=${decimal(start)}:end=${decimal(clip.trimEnd!)}`
                : `atrim=start=${decimal(start)}`;
            parts.push(trimExpr);
        }
        parts.push("asetpts=PTS-STARTPTS", normalizeFilter);

        if (
            clips.length > 1 &&
            settings.transition === "gap" &&
            gap > 0 &&
            index < clips.length - 1
        ) {
            parts.push(`apad=pad_dur=${decimal(gap)}`);
        }

        const outLabel = clips.length === 1 ? "aout" : `a${index}`;
        filters.push(`[${index}:a:0]${parts.join(",")}[${outLabel}]`);
    });

    if (clips.length > 1) {
        if (crossfade > 0) {
            const fadeDur = decimal(crossfade);
            let currentLabel = "a0";
            for (let index = 1; index < clips.length; index += 1) {
                const nextLabel = index === clips.length - 1 ? "aout" : `cf${index}`;
                filters.push(
                    `[${currentLabel}][a${index}]acrossfade=d=${fadeDur}:c1=tri:c2=tri[${nextLabel}]`,
                );
                currentLabel = nextLabel;
            }
        } else {
            const concatInputs = clips.map((_, index) => `[a${index}]`).join("");
            filters.push(`${concatInputs}concat=n=${clips.length}:v=0:a=1[aout]`);
        }
    }

    args.push(
        "-filter_complex",
        filters.join(";"),
        "-map",
        "[aout]",
        "-vn",
        ...codecArgs(settings.formatId, settings.quality, settings.sampleRate, settings.channels),
        outputPath,
    );

    return args;
}
