import type { VoiceExportOptions } from "../types/voiceRecorder";
import {
    buildAudioExtractCommand,
    buildAudioTrimCommand,
    getAudioFormat,
} from "./audioExtractorUtils";
import { createMediaEngine } from "./ffmpegEngine";
import {
    clampTrimRange,
    encodePcmToWav,
    recordingExtensionFromMime,
    sliceAudioBufferData,
} from "./voiceRecorderUtils";

function isFullRange(start: number, end: number, duration: number): boolean {
    if (duration <= 0) {
        return true;
    }
    return start <= 0.02 && end >= duration - 0.05;
}

/**
 * Exports a recorded voice clip to the requested format and trim range.
 * WAV exports run directly in JavaScript when decoded PCM channels are present;
 * MP3, M4A, OGG, and FLAC reuse the local ffmpeg.wasm media engine.
 */
export async function exportRecordedVoice({
    clip,
    formatId,
    quality,
    trimRange,
    onPhase,
    onProgress,
    signal,
}: VoiceExportOptions): Promise<Blob> {
    const format = getAudioFormat(formatId);
    const clamped = clampTrimRange(trimRange.start, trimRange.end, clip.duration);

    if (formatId === "wav" && clip.channels && clip.channels.length > 0 && clip.sampleRate > 0) {
        onPhase("encoding");
        onProgress?.(0.5);
        const sliced = isFullRange(clamped.start, clamped.end, clip.duration)
            ? clip.channels
            : sliceAudioBufferData(clip.channels, clip.sampleRate, clamped.start, clamped.end);
        const wavBytes = encodePcmToWav(sliced, clip.sampleRate);
        onProgress?.(1);
        return new Blob([wavBytes], { type: format.mimeType });
    }

    const inputExtension = recordingExtensionFromMime(clip.mimeType);
    const sourceFile = new File([clip.blob], `recording.${inputExtension}`, {
        type: clip.mimeType || "audio/webm",
    });

    onPhase("loading");
    const engine = await createMediaEngine({ files: [sourceFile], signal });

    try {
        onPhase("encoding");
        const inputPath = engine.inputPaths[0];
        const outputPath = `/voice-export.${format.extension}`;
        const fullRange = isFullRange(clamped.start, clamped.end, clip.duration);

        const args = fullRange
            ? buildAudioExtractCommand({
                  formatId,
                  quality,
                  inputPath,
                  outputPath,
              })
            : buildAudioTrimCommand({
                  formatId,
                  quality,
                  inputPath,
                  outputPath,
                  start: clamped.start,
                  end: clamped.end,
              });

        const targetDuration = fullRange ? clip.duration : clamped.end - clamped.start;
        const exitCode = await engine.run(args, {
            duration: targetDuration,
            onProgress,
        });

        if (signal.aborted) {
            throw new DOMException("Export was cancelled", "AbortError");
        }
        if (exitCode !== 0) {
            throw new Error(`FFmpeg could not encode this recording as ${format.label}`);
        }

        const bytes = await engine.readBytes(outputPath).catch(() => null);
        await engine.deleteFile(outputPath);

        if (signal.aborted) {
            throw new DOMException("Export was cancelled", "AbortError");
        }
        if (!bytes || bytes.length === 0) {
            throw new Error("Export produced an empty audio file");
        }

        onProgress?.(1);
        return new Blob([bytes.slice().buffer], { type: format.mimeType });
    } finally {
        await engine.dispose();
    }
}
