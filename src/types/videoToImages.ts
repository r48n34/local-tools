export type FrameOutputMode = "frames" | "sheet";
export type FrameSamplingMode = "interval" | "count";
export type FrameFormat = "jpg" | "png" | "webp";
export type FramePhase = "loading" | "extracting" | "collecting";

export interface FrameSettings {
    outputMode: FrameOutputMode;
    sampling: FrameSamplingMode;
    /** Seconds between frames when sampling by interval. */
    interval: number;
    /** Number of frames or sheet tiles. */
    count: number;
    format: FrameFormat;
    /** Target frame width in pixels, null keeps the source resolution. */
    width: number | null;
    /** Per-tile width for contact sheets. */
    tileWidth: number;
    /** 1 - 100, used by JPEG and WebP only. */
    quality: number;
    start: number;
    end: number;
}

export interface ExtractedFrame {
    name: string;
    blob: Blob;
}

export interface ExtractedSheet {
    name: string;
    blob: Blob;
}

export interface FrameExtractionResult {
    frames: ExtractedFrame[];
    sheet: ExtractedSheet | null;
}

export interface FrameCallbacks {
    onPhase: (phase: FramePhase) => void;
    /** 0 - 100 */
    onProgress: (percent: number) => void;
}
