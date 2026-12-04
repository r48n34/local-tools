import type { FFmpeg } from "@ffmpeg/ffmpeg";

export type MediaContainer = "mp4" | "mov" | "mkv" | "webm";

export interface MediaStreamInfo {
    index: number;
    kind: "video" | "audio" | "subtitle" | "data";
    codec: string | null;
    width: number | null;
    height: number | null;
    fps: number | null;
    sampleRate: number | null;
    channels: number | null;
}

export interface MediaInfo {
    container: string | null;
    duration: number | null;
    bitrateKbps: number | null;
    /** Display matrix rotation in degrees, informational only. */
    rotation: number;
    video: MediaStreamInfo | null;
    audio: MediaStreamInfo | null;
}

export interface MediaEngineRunOptions {
    /** Enables ratio based progress reporting when the expected duration is known. */
    duration?: number;
    onProgress?: (ratio: number) => void;
}

export interface MediaEngine {
    ffmpeg: FFmpeg;
    /** Mounted input paths, in the same order as the files passed to the engine. */
    inputPaths: string[];
    logs: string[];
    clearLogs(): void;
    run(args: string[], options?: MediaEngineRunOptions): Promise<number>;
    readBytes(path: string): Promise<Uint8Array>;
    deleteFile(path: string): Promise<void>;
    listDir(path: string): Promise<{ name: string; isDir: boolean }[]>;
    dispose(): Promise<void>;
}
