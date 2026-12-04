export type CompressMode = "target-size" | "quality";

export type CompressFormat = "jpeg" | "webp" | "png";

export interface CompressSettings {
    mode: CompressMode;
    format: CompressFormat;
    /** 1 - 100, used by quality mode */
    quality: number;
    /** Target size in KB, used by target-size mode */
    targetSizeKb: number;
    /** Longest edge cap, null keeps the source resolution */
    maxEdge: number | null;
}

export interface CompressedImage {
    fileName: string;
    blob: Blob;
    previewBlob: Blob;
    width: number;
    height: number;
    size: number;
    sourceSize: number;
    /** Encoder quality that was actually used, 1 - 100 */
    quality: number;
    metTarget: boolean;
}

export interface CompressFailure {
    fileName: string;
    message: string;
}

export interface CompressBatchOptions {
    signal?: AbortSignal;
    concurrency?: number;
    onProgress?: (completed: number, total: number) => void;
}

export interface CompressBatchResult {
    images: CompressedImage[];
    failures: CompressFailure[];
    aborted: boolean;
}
