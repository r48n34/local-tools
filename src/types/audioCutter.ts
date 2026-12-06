import type { AudioFormatId } from "./audioExtractor.ts";

export type AudioCutterMode = "keep" | "remove" | "split";

export type AudioSplitStrategy = "equal-duration" | "equal-parts" | "markers" | "silence";

export interface AudioSegment {
    index: number;
    start: number;
    end: number;
}

export interface SilenceDetectOptions {
    noiseDb: number;
    minSilenceSec: number;
    minSegmentSec: number;
}

export interface AudioCutterExportOptions {
    formatId: AudioFormatId;
    quality: string;
    fadeInSec: number;
    fadeOutSec: number;
    ringtoneM4r: boolean;
}

export type AudioCutterPhase = "loading" | "analyzing" | "processing" | "finishing";

export interface AudioCutterCallbacks {
    onPhase: (phase: AudioCutterPhase) => void;
    onProgress: (percent: number) => void;
    onDetail?: (detail: string) => void;
}

export interface AudioCutterSegmentResult {
    id: string;
    index: number;
    start: number;
    end: number;
    duration: number;
    fileName: string;
    mimeType: string;
    blob: Blob;
}
