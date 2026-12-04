export type GifOutputFormat = "gif" | "webp";
export type GifDither = "bayer" | "floyd_steinberg" | "none";
export type GifPhase = "loading" | "palette" | "encoding";

export interface GifSettings {
    format: GifOutputFormat;
    start: number;
    end: number;
    fps: number;
    width: number;
    loop: boolean;
    /** GIF palette size, ignored for WebP. */
    colors: number;
    /** GIF dithering, ignored for WebP. */
    dither: GifDither;
    /** WebP quality, ignored for GIF. */
    webpQuality: number;
}

export interface GifResult {
    blob: Blob;
    fileName: string;
    mimeType: string;
    duration: number;
}

export interface GifCallbacks {
    onPhase: (phase: GifPhase) => void;
    /** 0 - 100 */
    onProgress: (percent: number) => void;
}
