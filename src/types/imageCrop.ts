export interface CropPoint {
    x: number;
    y: number;
}

export interface CropRect {
    x: number;
    y: number;
    width: number;
    height: number;
}

export type CropHandle = "nw" | "n" | "ne" | "e" | "se" | "s" | "sw" | "w";

export type CropAnchor = "nw" | "ne" | "sw" | "se";

export type CropFormat = "jpeg" | "png" | "webp";

export interface CropExportSettings {
    format: CropFormat;
    quality: number;
    targetWidth: number | null;
    targetHeight: number | null;
    allowUpscale: boolean;
}

export interface FittedImageRect {
    scale: number;
    offsetX: number;
    offsetY: number;
    width: number;
    height: number;
}

export interface CroppedImage {
    fileName: string;
    blob: Blob;
    previewBlob: Blob;
    width: number;
    height: number;
    size: number;
    sourceSize: number;
}
