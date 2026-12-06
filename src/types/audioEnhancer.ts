import type { AudioFormatId } from "./audioExtractor.ts";

export type EnhancerPresetId = "custom" | "podcast" | "voice-memo" | "loud-clear" | "fast-listen";

export type LoudnessNormalizeMode = "off" | "loudnorm" | "dynaudnorm";

export type NoiseReductionLevel = "off" | "light" | "medium" | "strong";

export interface AudioEnhancerSettings {
    gainDb: number;
    normalizeMode: LoudnessNormalizeMode;
    limiter: boolean;
    highpassHz: number;
    lowpassHz: number;
    noiseReduction: NoiseReductionLevel;
    compressor: boolean;
    removeSilence: boolean;
    silenceThresholdDb: number;
    silenceMinSec: number;
    speed: number;
    bassDb: number;
    midDb: number;
    trebleDb: number;
    reverse: boolean;
    formatId: AudioFormatId;
    quality: string;
}

export type AudioEnhancerPhase = "loading" | "probing" | "processing" | "finishing";

export interface AudioEnhancerCallbacks {
    onPhase: (phase: AudioEnhancerPhase) => void;
    onProgress: (percent: number) => void;
    onDetail?: (detail: string) => void;
}

export interface AudioEnhancerResult {
    blob: Blob;
    fileName: string;
    mimeType: string;
    duration: number | null;
    appliedFilters: string[];
}
