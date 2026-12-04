import type { MediaContainer } from "./media.ts";

export type QuickTrimMode = "copy" | "precise";
export type QuickTrimContainer = "source" | MediaContainer;
export type QuickTrimPhase = "loading" | "preparing" | "cutting" | "probing";

export interface QuickTrimRange {
    start: number;
    end: number;
}

export interface QuickTrimResult {
    blob: Blob;
    fileName: string;
    mimeType: string;
    requestedDuration: number;
    /** Duration reported by probing the output, when it could be read. */
    actualDuration: number | null;
}

export interface QuickTrimCallbacks {
    onPhase: (phase: QuickTrimPhase) => void;
    /** 0 - 100 */
    onProgress: (percent: number) => void;
}
