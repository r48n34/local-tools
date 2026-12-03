export type ImageOutputFormat = "jpeg" | "png" | "bmp" | "webp";

export interface ImageConvertSettings {
    /** Output image format */
    format: ImageOutputFormat;
    /** 1 - 100, only used by jpeg and webp */
    quality: number;
    /** Multiplier applied when no explicit target size is set */
    scale: number;
    /** Explicit target width in px, null keeps the source width */
    width: number | null;
    /** Explicit target height in px, ignored while keepAspectRatio is on */
    height: number | null;
    /** Derive the height from the width instead of stretching the image */
    keepAspectRatio: boolean;
}

export interface ConvertedImage {
    /** Output name with the new extension, e.g. "holiday.jpeg" */
    fileName: string;
    blob: Blob;
    /** Small preview encoded while the full canvas is still in memory */
    previewBlob: Blob;
    width: number;
    height: number;
    /** Size of the converted blob in bytes */
    size: number;
    /** Size of the original file in bytes */
    sourceSize: number;
}

export interface ConvertedImageOutput extends ConvertedImage {
    /** Object URL of previewBlob, used for the carousel */
    previewUrl: string;
    /** Object URL of blob, used for downloads */
    fileUrl: string;
}

export interface ImageConvertFailure {
    fileName: string;
    message: string;
}

export interface ImageConvertProgress {
    completed: number;
    total: number;
}

export interface ZipFileEntry {
    name: string;
    blob: Blob;
}
