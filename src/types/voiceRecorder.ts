import type { AudioFormatId } from "./audioExtractor";

export type RecordingStatus = "idle" | "recording" | "paused" | "recorded";

export type VoiceExportPhase = "idle" | "loading" | "encoding";

export interface RecordedClip {
    blob: Blob;
    url: string;
    mimeType: string;
    duration: number;
    peaks: number[];
    sampleRate: number;
    channelCount: number;
    channels: Float32Array[] | null;
}

export interface VoiceTrimRange {
    start: number;
    end: number;
}

export interface VoiceExportOptions {
    clip: RecordedClip;
    formatId: AudioFormatId;
    quality: string;
    trimRange: VoiceTrimRange;
    onPhase: (phase: VoiceExportPhase) => void;
    onProgress?: (progress: number) => void;
    signal: AbortSignal;
}

export interface MicrophoneDevice {
    deviceId: string;
    label: string;
}
