export type WatermarkPosition =
    | "top-left"
    | "top-center"
    | "top-right"
    | "center-left"
    | "center"
    | "center-right"
    | "bottom-left"
    | "bottom-center"
    | "bottom-right"
    | "tile";

export type WatermarkFormat = "jpeg" | "png" | "webp";

export interface WatermarkSettings {
    text: string;
    fontFamily: string;
    /** Font size as a percentage of the image short side, 1 - 30 */
    fontSizePct: number;
    /** Hex color */
    color: string;
    /** 0 - 100 */
    opacity: number;
    /** Degrees, -90 - 90 */
    rotation: number;
    position: WatermarkPosition;
    /** Tile gap as a percentage of the image short side, 5 - 100 */
    tileSpacingPct: number;
    outline: boolean;
    shadow: boolean;
    format: WatermarkFormat;
    /** 1 - 100, ignored by PNG */
    quality: number;
}

export interface WatermarkedImage {
    fileName: string;
    blob: Blob;
    previewBlob: Blob;
    width: number;
    height: number;
    size: number;
    sourceSize: number;
}

export interface WatermarkFailure {
    fileName: string;
    message: string;
}

export interface WatermarkBatchOptions {
    signal?: AbortSignal;
    concurrency?: number;
    onProgress?: (completed: number, total: number) => void;
}

export interface WatermarkBatchResult {
    images: WatermarkedImage[];
    failures: WatermarkFailure[];
    aborted: boolean;
}
