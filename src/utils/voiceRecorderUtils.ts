import type { MicrophoneDevice, VoiceTrimRange } from "../types/voiceRecorder";

const RECORDING_MIME_CANDIDATES = [
    "audio/webm;codecs=opus",
    "audio/webm",
    "audio/mp4;codecs=mp4a.40.2",
    "audio/mp4",
    "audio/ogg;codecs=opus",
    "audio/ogg",
] as const;

export const MIN_VOICE_TRIM_DURATION = 0.1;

/**
 * Chooses the best MediaRecorder MIME type supported by the current browser.
 * Returns an empty string when the browser prefers choosing its own default.
 */
export function pickSupportedRecordingMimeType(
    isTypeSupported?: (mimeType: string) => boolean,
): string {
    if (!isTypeSupported) {
        return "";
    }

    for (const candidate of RECORDING_MIME_CANDIDATES) {
        try {
            if (isTypeSupported(candidate)) {
                return candidate;
            }
        } catch {
            // Some browsers throw on unrecognized codec strings.
        }
    }

    return "";
}

/** Maps a recorded MIME type to a clean file extension for FFmpeg mounting. */
export function recordingExtensionFromMime(mimeType: string): string {
    const normalized = mimeType.toLowerCase();
    if (normalized.includes("ogg")) {
        return "ogg";
    }
    if (normalized.includes("mp4") || normalized.includes("m4a")) {
        return "m4a";
    }
    if (normalized.includes("wav")) {
        return "wav";
    }
    if (normalized.includes("mpeg") || normalized.includes("mp3")) {
        return "mp3";
    }
    return "webm";
}

/** Clamps and validates a trim range against the clip duration. */
export function clampTrimRange(start: number, end: number, duration: number): VoiceTrimRange {
    const safeDuration = Number.isFinite(duration) && duration > 0 ? duration : 0;
    if (safeDuration === 0) {
        return { start: 0, end: 0 };
    }

    const safeStart = Math.min(Math.max(0, Number.isFinite(start) ? start : 0), safeDuration);
    const safeEnd = Math.min(
        Math.max(safeStart, Number.isFinite(end) ? end : safeDuration),
        safeDuration,
    );

    if (safeEnd - safeStart < MIN_VOICE_TRIM_DURATION) {
        const expandedEnd = Math.min(safeDuration, safeStart + MIN_VOICE_TRIM_DURATION);
        const adjustedStart = Math.max(0, expandedEnd - MIN_VOICE_TRIM_DURATION);
        return { start: adjustedStart, end: expandedEnd };
    }

    return { start: safeStart, end: safeEnd };
}

/**
 * Slices raw float32 PCM channel arrays to the requested [startSec, endSec] range.
 */
export function sliceAudioBufferData(
    channels: readonly Float32Array[],
    sampleRate: number,
    startSec: number,
    endSec: number,
): Float32Array[] {
    if (channels.length === 0 || !Number.isFinite(sampleRate) || sampleRate <= 0) {
        return [];
    }

    const totalFrames = channels[0].length;
    const startFrame = Math.min(totalFrames, Math.max(0, Math.floor(startSec * sampleRate)));
    const endFrame = Math.min(totalFrames, Math.max(startFrame, Math.ceil(endSec * sampleRate)));

    return channels.map((channel) => channel.slice(startFrame, endFrame));
}

function writeAscii(view: DataView, offset: number, text: string): void {
    for (let index = 0; index < text.length; index += 1) {
        view.setUint8(offset + index, text.charCodeAt(index));
    }
}

/**
 * Encodes float32 PCM channels in [-1, 1] into a standard 16-bit PCM WAV buffer.
 */
export function encodePcmToWav(
    channels: readonly Float32Array[],
    sampleRate: number,
): Uint8Array<ArrayBuffer> {
    if (channels.length === 0) {
        throw new Error("At least one audio channel is required");
    }
    if (!Number.isFinite(sampleRate) || sampleRate <= 0) {
        throw new Error("A positive sample rate is required");
    }

    const channelCount = channels.length;
    const frameCount = channels[0].length;
    const bytesPerSample = 2;
    const blockAlign = channelCount * bytesPerSample;
    const byteRate = Math.round(sampleRate) * blockAlign;
    const dataSize = frameCount * blockAlign;
    const headerSize = 44;

    const buffer = new ArrayBuffer(headerSize + dataSize);
    const view = new DataView(buffer);

    writeAscii(view, 0, "RIFF");
    view.setUint32(4, 36 + dataSize, true);
    writeAscii(view, 8, "WAVE");

    writeAscii(view, 12, "fmt ");
    view.setUint32(16, 16, true); // PCM fmt chunk size
    view.setUint16(20, 1, true); // PCM linear quantization
    view.setUint16(22, channelCount, true);
    view.setUint32(24, Math.round(sampleRate), true);
    view.setUint32(28, byteRate, true);
    view.setUint16(32, blockAlign, true);
    view.setUint16(34, bytesPerSample * 8, true);

    writeAscii(view, 36, "data");
    view.setUint32(40, dataSize, true);

    let offset = headerSize;
    for (let frame = 0; frame < frameCount; frame += 1) {
        for (let channelIndex = 0; channelIndex < channelCount; channelIndex += 1) {
            const sample = channels[channelIndex][frame] ?? 0;
            const clamped = Math.max(-1, Math.min(1, sample));
            const int16 = clamped < 0 ? Math.round(clamped * 0x8000) : Math.round(clamped * 0x7fff);
            view.setInt16(offset, int16, true);
            offset += bytesPerSample;
        }
    }

    return new Uint8Array(buffer);
}

/**
 * Downsamples a PCM sample array into normalized [0, 1] peak values for waveform bars.
 */
export function extractWaveformPeaks(samples: Float32Array, barCount: number): number[] {
    const safeBars = Math.max(1, Math.floor(barCount));
    if (samples.length === 0) {
        return Array.from({ length: safeBars }, () => 0);
    }

    const peaks: number[] = [];
    const blockSize = samples.length / safeBars;
    let maxPeak = 0;

    for (let bar = 0; bar < safeBars; bar += 1) {
        const start = Math.floor(bar * blockSize);
        const end = Math.min(
            samples.length,
            Math.max(start + 1, Math.floor((bar + 1) * blockSize)),
        );
        let peak = 0;

        for (let index = start; index < end; index += 1) {
            const magnitude = Math.abs(samples[index]);
            if (magnitude > peak) {
                peak = magnitude;
            }
        }

        peaks.push(peak);
        if (peak > maxPeak) {
            maxPeak = peak;
        }
    }

    if (maxPeak <= 0) {
        return peaks;
    }

    return peaks.map((peak) => Math.min(1, peak / maxPeak));
}

/** Formats elapsed recording seconds as MM:SS.d (or HH:MM:SS.d for long recordings). */
export function formatRecordingClock(seconds: number): string {
    if (!Number.isFinite(seconds) || seconds <= 0) {
        return "00:00.0";
    }

    const tenths = Math.floor(seconds * 10);
    const decimal = tenths % 10;
    const totalSeconds = Math.floor(tenths / 10);
    const hours = Math.floor(totalSeconds / 3600);
    const minutes = Math.floor((totalSeconds % 3600) / 60);
    const secs = totalSeconds % 60;

    const mm = String(minutes).padStart(2, "0");
    const ss = String(secs).padStart(2, "0");

    if (hours > 0) {
        return `${String(hours).padStart(2, "0")}:${mm}:${ss}.${decimal}`;
    }

    return `${mm}:${ss}.${decimal}`;
}

/**
 * Filters enumerated browser media devices to a specific kind, skipping entries
 * without a usable deviceId (which browsers return before permission is granted)
 * and deduplicating repeated deviceIds so Mantine Select never receives duplicates.
 */
export function normalizeMediaDevices(
    devices: readonly Pick<MediaDeviceInfo, "kind" | "deviceId" | "label">[],
    kind: "audioinput" | "videoinput",
    fallbackPrefix: string,
): MicrophoneDevice[] {
    const seen = new Set<string>();
    const options: MicrophoneDevice[] = [];

    for (const device of devices) {
        if (device.kind !== kind) {
            continue;
        }
        const deviceId = device.deviceId;
        if (!deviceId || !deviceId.trim() || seen.has(deviceId)) {
            continue;
        }
        seen.add(deviceId);
        options.push({
            deviceId,
            label: device.label.trim() || `${fallbackPrefix} ${options.length + 1}`,
        });
    }

    return options;
}

/** Generates a timestamped filename for downloaded voice clips. */
export function buildRecordingFileName(extension: string, date = new Date()): string {
    const pad = (value: number) => String(value).padStart(2, "0");
    const stamp = `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}-${pad(
        date.getHours(),
    )}${pad(date.getMinutes())}${pad(date.getSeconds())}`;
    const safeExtension = extension.replace(/^\./, "").trim() || "wav";
    return `voice-${stamp}.${safeExtension}`;
}
