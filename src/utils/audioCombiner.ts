import type {
    AudioCombineCallbacks,
    AudioCombineInputClip,
    AudioCombineResult,
    AudioCombinerClip,
    AudioCombinerSettings,
} from "../types/audioCombiner.ts";
import { getAudioFormat, parseLastTimeFromLogs } from "./audioExtractorUtils.ts";
import {
    buildAudioCombineCommand,
    estimateCombinedDuration,
    getCombinedAudioFileName,
    isClipTrimmed,
    MIN_CLIP_TRIM_DURATION,
} from "./audioCombinerUtils.ts";
import { createMediaEngine } from "./ffmpegEngine.ts";
import { MAX_MEDIA_FILE_SIZE } from "./mediaFiles.ts";
import { describeFfmpegFailure, probeMedia } from "./mediaProbe.ts";

function abortError() {
    return new DOMException("Audio combining was cancelled", "AbortError");
}

export async function combineAudioClips(
    clips: AudioCombinerClip[],
    settings: AudioCombinerSettings,
    callbacks: AudioCombineCallbacks,
    signal: AbortSignal,
): Promise<AudioCombineResult> {
    if (clips.length === 0) {
        throw new Error("Add at least one audio file before combining.");
    }

    for (const clip of clips) {
        if (clip.file.size >= MAX_MEDIA_FILE_SIZE) {
            throw new Error(`"${clip.name}" exceeds the browser's 2 GB limit.`);
        }
    }

    const format = getAudioFormat(settings.formatId);
    const outputPath = `/combined.${format.extension}`;

    // Validate settings and trim ranges before paying for the 31 MB engine load.
    buildAudioCombineCommand(
        clips.map((clip, index) => ({
            inputPath: `/input/input-${index}`,
            duration: clip.duration,
            trimStart: clip.trimStart,
            trimEnd: clip.trimEnd,
        })),
        settings,
        outputPath,
    );

    callbacks.onPhase("loading");
    callbacks.onProgress(0);
    const engine = await createMediaEngine({
        files: clips.map((clip) => clip.file),
        signal,
    });

    try {
        callbacks.onPhase("probing");
        const inputClips: AudioCombineInputClip[] = [];

        for (const [index, clip] of clips.entries()) {
            const inputPath = engine.inputPaths[index];
            if (!inputPath) {
                throw new Error(`Could not prepare "${clip.name}".`);
            }

            callbacks.onDetail?.(`Analyzing track ${index + 1} of ${clips.length}: ${clip.name}`);
            let info;
            try {
                info = await probeMedia(engine, inputPath);
            } catch {
                if (signal.aborted) {
                    throw abortError();
                }
                throw new Error(`"${clip.name}" could not be read by the local audio engine.`);
            }

            if (signal.aborted) {
                throw abortError();
            }

            if (!info.audio) {
                throw new Error(`"${clip.name}" does not contain an audio track.`);
            }

            const probedDuration = info.duration ?? clip.duration;
            let trimStart = clip.trimStart;
            let trimEnd =
                clip.trimEnd !== null && probedDuration !== null
                    ? Math.min(clip.trimEnd, probedDuration)
                    : clip.trimEnd;

            if (probedDuration !== null && trimEnd !== null) {
                if (!isClipTrimmed(clip)) {
                    trimStart = 0;
                    trimEnd = probedDuration;
                } else if (trimEnd - trimStart < MIN_CLIP_TRIM_DURATION) {
                    trimStart = Math.max(0, trimEnd - MIN_CLIP_TRIM_DURATION);
                }
            }

            inputClips.push({
                inputPath,
                duration: probedDuration,
                trimStart,
                trimEnd,
            });
            callbacks.onProgress(Math.round(((index + 1) / clips.length) * 15));
        }

        const expectedDuration = estimateCombinedDuration(inputClips, settings) ?? 0;

        callbacks.onPhase("combining");
        callbacks.onDetail?.(
            `Merging ${clips.length} track${clips.length === 1 ? "" : "s"} into ${format.label}`,
        );
        engine.clearLogs();

        const command = buildAudioCombineCommand(inputClips, settings, outputPath);
        const exitCode = await engine.run(command, {
            duration: expectedDuration > 0 ? expectedDuration : undefined,
            onProgress: (ratio) => callbacks.onProgress(15 + ratio * 80),
        });

        if (signal.aborted) {
            throw abortError();
        }

        if (exitCode !== 0) {
            await engine.deleteFile(outputPath);
            const reason = describeFfmpegFailure(engine.logs);
            throw new Error(reason ?? "FFmpeg could not combine these audio files.");
        }

        const encodedDuration = parseLastTimeFromLogs(engine.logs);

        callbacks.onPhase("finishing");
        callbacks.onDetail?.("Reading merged audio file");
        const bytes = await engine.readBytes(outputPath).catch(() => null);
        if (signal.aborted) {
            throw abortError();
        }
        if (!bytes || bytes.length === 0) {
            await engine.deleteFile(outputPath);
            throw new Error("FFmpeg produced an empty audio file.");
        }

        let finalDuration = encodedDuration ?? expectedDuration;
        try {
            const outputInfo = await probeMedia(engine, outputPath);
            if (outputInfo.duration !== null && outputInfo.duration > 0) {
                finalDuration = outputInfo.duration;
            }
        } catch {
            // Keep encoded/estimated duration if probing the output fails.
        }

        await engine.deleteFile(outputPath);
        if (signal.aborted) {
            throw abortError();
        }

        callbacks.onProgress(100);

        return {
            blob: new Blob([bytes.slice().buffer], { type: format.mimeType }),
            fileName: getCombinedAudioFileName(settings.outputName, format.extension),
            mimeType: format.mimeType,
            duration: finalDuration,
            formatId: settings.formatId,
            trackCount: clips.length,
        };
    } finally {
        await engine.dispose();
    }
}
