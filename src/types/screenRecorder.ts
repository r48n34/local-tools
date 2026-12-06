export type ScreenCaptureMode = "screen" | "screen-webcam" | "webcam";

export type PipCorner = "bottom-right" | "bottom-left" | "top-right" | "top-left";

export type PipSize = "small" | "medium" | "large";

export type PipShape = "rounded" | "circle";

export type VideoQualityPreset = "standard" | "high" | "ultra";

export type ScreenRecordingStatus = "idle" | "countdown" | "recording" | "paused" | "recorded";

export type ScreenExportPhase = "loading" | "converting" | "finishing";

export interface MediaDeviceOption {
    deviceId: string;
    label: string;
}

export interface PipRect {
    x: number;
    y: number;
    width: number;
    height: number;
    radius: number;
}

export interface RecordedVideoClip {
    blob: Blob;
    url: string;
    mimeType: string;
    extension: string;
    durationSec: number;
}

export interface ScreenExportCallbacks {
    onPhase: (phase: ScreenExportPhase) => void;
    onProgress: (percent: number) => void;
    onDetail?: (detail: string) => void;
}
