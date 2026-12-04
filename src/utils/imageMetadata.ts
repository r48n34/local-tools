import type { CleanableFormat, ImageMetadataReport, StrippedImage } from "../types/imageMetadata";
import { assertCanvasSize, decodeImageFile, encodeCanvas, renderToCanvas } from "./imageCore";
import type { DecodedImage } from "./imageCore";
import { parseImageMetadata } from "./exifParser";
import { scrubImageMetadataBytes } from "./metadataScrubber";

/** EXIF blocks are usually in the first few hundred kilobytes; 4 MiB is generous. */
export const MAX_METADATA_BYTES = 4 * 1024 * 1024;

const CLEAN_EXTENSION: Record<CleanableFormat, string> = {
    jpeg: "jpeg",
    png: "png",
    webp: "webp",
};

export interface StripCodecDeps {
    decodeImage?: (file: Blob) => Promise<DecodedImage>;
    encodeImage?: (
        canvas: HTMLCanvasElement,
        format: CleanableFormat,
        quality: number,
    ) => Promise<Blob>;
}

export function isCleanableFormat(format: string): format is CleanableFormat {
    return format === "jpeg" || format === "png" || format === "webp";
}

export function hasRemovableMetadata(report: ImageMetadataReport): boolean {
    return (
        report.hasExif ||
        report.hasXmp ||
        report.hasGps ||
        report.hasIcc ||
        report.hasText ||
        report.hasComment ||
        report.hasIptc
    );
}

/** Reads the metadata prefix of a file. Never throws for unrecognized formats. */
export async function readImageMetadata(file: Blob): Promise<ImageMetadataReport> {
    const prefixSize = Math.min(file.size, MAX_METADATA_BYTES);
    const bytes = new Uint8Array(await file.slice(0, prefixSize).arrayBuffer());
    const report = parseImageMetadata(bytes);

    return {
        ...report,
        byteLength: file.size,
        truncated: report.truncated || file.size > prefixSize,
    };
}

function cleanFileName(originalName: string, format: CleanableFormat): string {
    const dot = originalName.lastIndexOf(".");
    const base = (dot > 0 ? originalName.slice(0, dot) : originalName).trim() || "image";
    const extension = dot > 0 ? originalName.slice(dot + 1).toLowerCase() : "";
    const keepExtension =
        extension === CLEAN_EXTENSION[format] || (format === "jpeg" && extension === "jpg");

    return `${base}-clean.${keepExtension ? extension : CLEAN_EXTENSION[format]}`;
}

/**
 * Re-encodes the pixels through a canvas. Canvas output never carries EXIF,
 * XMP, PNG text chunks, or comments, so this is a reliable strip.
 */
export async function stripImageMetadata(
    file: File,
    report: ImageMetadataReport,
    deps: StripCodecDeps = {},
): Promise<StrippedImage> {
    if (!isCleanableFormat(report.format)) {
        throw new Error("This file type cannot be cleaned. Use JPEG, PNG, or WebP.");
    }
    if (report.animated) {
        throw new Error("Animated images are not supported. Export a single frame first.");
    }

    const decode = deps.decodeImage ?? decodeImageFile;
    const encode = deps.encodeImage ?? encodeCanvas;
    const decoded = await decode(file);
    let canvas: HTMLCanvasElement | undefined;

    try {
        assertCanvasSize(decoded.width, decoded.height, "Image");
        canvas = renderToCanvas(
            decoded,
            decoded.width,
            decoded.height,
            report.format === "jpeg" ? "#ffffff" : undefined,
        );
        const encoded = await encode(canvas, report.format, 95);
        const encodedBytes = new Uint8Array(await encoded.arrayBuffer());
        const scrubbedBytes = scrubImageMetadataBytes(encodedBytes, report.format);
        const blob =
            scrubbedBytes === encodedBytes
                ? encoded
                : new Blob(
                      [
                          scrubbedBytes.buffer.slice(
                              scrubbedBytes.byteOffset,
                              scrubbedBytes.byteOffset + scrubbedBytes.byteLength,
                          ) as ArrayBuffer,
                      ],
                      {
                          type: encoded.type || `image/${report.format}`,
                      },
                  );

        // Defense in depth: prove the encoder actually dropped the metadata.
        const verificationBytes = new Uint8Array(
            await blob.slice(0, Math.min(blob.size, MAX_METADATA_BYTES)).arrayBuffer(),
        );
        const verification = parseImageMetadata(verificationBytes);
        if (
            verification.hasExif ||
            verification.hasXmp ||
            verification.hasGps ||
            verification.hasIcc ||
            verification.hasText ||
            verification.hasComment ||
            verification.hasIptc
        ) {
            throw new Error(
                "Metadata could not be removed from this file. Try converting it first.",
            );
        }

        return {
            blob,
            fileName: cleanFileName(file.name, report.format),
            format: report.format,
            width: decoded.width,
            height: decoded.height,
            size: blob.size,
            sourceSize: file.size,
        };
    } finally {
        if (canvas) {
            canvas.width = 0;
            canvas.height = 0;
        }
        decoded.release();
    }
}
