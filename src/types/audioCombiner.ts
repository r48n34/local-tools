import type { AudioFormatId } from "./audioExtractor.ts";

export type AudioCombinerTransition = "gap" | "crossfade";
export type AudioCombinerChannels = "stereo" | "mono";
export type AudioCombinerSampleRate = 44100 | 48000;

export interface AudioCombinerClip {
    id: string;
    file: File;
    name: string;
    objectUrl: string;
    /** Duration detected by the browser, or null when only FFmpeg can decode the format. */
    duration: number | null;
    trimStart: number;
    /** Null means play until the end of the clip. */
    trimEnd: number | null;
}

export interface AudioCombineInputClip {
    inputPath: string;
    duration: number | null;
    trimStart: number;
    trimEnd: number | null;
}

export interface AudioCombinerSettings {
    formatId: AudioFormatId;
    quality: string;
    outputName: string;
    transition: AudioCombinerTransition;
    /** Seconds of silence inserted between clips when transition is "gap". */
    gapSeconds: number;
    /** Overlap seconds when transition is "crossfade". */
    crossfadeSeconds: number;
    sampleRate: AudioCombinerSampleRate;
    channels: AudioCombinerChannels;
}

export type AudioCombinePhase = "loading" | "probing" | "combining" | "finishing";

export interface AudioCombineCallbacks {
    onPhase: (phase: AudioCombinePhase) => void;
    /** 0 - 100 */
    onProgress: (percent: number) => void;
    onDetail?: (detail: string) => void;
}

export interface AudioCombineResult {
    blob: Blob;
    fileName: string;
    mimeType: string;
    duration: number;
    formatId: AudioFormatId;
    trackCount: number;
}
