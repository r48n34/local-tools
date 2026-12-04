import type { MediaContainer } from "./media.ts";

export type CompressContainer = "source" | MediaContainer;
export type CompressMode = "reencode" | "copy";
export type CompressQuality = "high" | "balanced" | "small";
export type CompressSpeed = "fast" | "balanced";
export type CompressAudio = "keep" | "mute";
export type CompressPhase = "loading" | "analyzing" | "preparing" | "encoding" | "finishing";

export interface CompressRange {
    start: number;
    end: number;
}

export interface CompressSettings {
    container: CompressContainer;
    mode: CompressMode;
    /** Target height in pixels, 0 keeps the source height. */
    height: number;
    quality: CompressQuality;
    speed: CompressSpeed;
    audio: CompressAudio;
    trim: CompressRange | null;
}

export interface CompressResult {
    blob: Blob;
    fileName: string;
    mimeType: string;
    duration: number | null;
}

export interface CompressCallbacks {
    onPhase: (phase: CompressPhase) => void;
    /** 0 - 100 */
    onProgress: (percent: number) => void;
}
