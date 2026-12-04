import type { CleanableFormat } from "../types/imageMetadata";

const PNG_METADATA_CHUNKS = new Set(["tEXt", "iTXt", "zTXt", "eXIf", "iCCP", "tIME"]);
const WEBP_METADATA_CHUNKS = new Set(["EXIF", "XMP ", "ICCP"]);
const WEBP_VPX_METADATA_FLAGS = 0x04 | 0x08 | 0x20;

function joinChunks(chunks: Uint8Array[]): Uint8Array {
    const total = chunks.reduce((sum, chunk) => sum + chunk.length, 0);
    const output = new Uint8Array(total);
    let offset = 0;

    for (const chunk of chunks) {
        output.set(chunk, offset);
        offset += chunk.length;
    }

    return output;
}

function readUint16BE(bytes: Uint8Array, offset: number): number | null {
    if (offset + 2 > bytes.length) {
        return null;
    }
    return (bytes[offset] << 8) | bytes[offset + 1];
}

function readUint32BE(bytes: Uint8Array, offset: number): number | null {
    if (offset + 4 > bytes.length) {
        return null;
    }
    return (
        ((bytes[offset] << 24) |
            (bytes[offset + 1] << 16) |
            (bytes[offset + 2] << 8) |
            bytes[offset + 3]) >>>
        0
    );
}

function readUint32LE(bytes: Uint8Array, offset: number): number | null {
    if (offset + 4 > bytes.length) {
        return null;
    }
    return (
        (bytes[offset] |
            (bytes[offset + 1] << 8) |
            (bytes[offset + 2] << 16) |
            (bytes[offset + 3] << 24)) >>>
        0
    );
}

function chunkType(bytes: Uint8Array, offset: number): string {
    return String.fromCharCode(
        bytes[offset],
        bytes[offset + 1],
        bytes[offset + 2],
        bytes[offset + 3],
    );
}

/**
 * Drops EXIF/XMP/ICC/IPTC/comment segments from a JPEG while keeping the
 * quantisation tables, frame header, and scan data untouched.
 */
function scrubJpeg(bytes: Uint8Array): Uint8Array {
    if (bytes[0] !== 0xff || bytes[1] !== 0xd8) {
        return bytes;
    }

    const chunks: Uint8Array[] = [bytes.subarray(0, 2)];
    let offset = 2;

    while (offset + 1 < bytes.length) {
        if (bytes[offset] !== 0xff) {
            chunks.push(bytes.subarray(offset));
            break;
        }

        const marker = bytes[offset + 1];

        // Start of scan or end of image: copy the compressed data untouched.
        if (marker === 0xda || marker === 0xd9) {
            chunks.push(bytes.subarray(offset));
            break;
        }

        if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
            chunks.push(bytes.subarray(offset, offset + 2));
            offset += 2;
            continue;
        }

        const length = readUint16BE(bytes, offset + 2);
        if (length === null || length < 2 || offset + 2 + length > bytes.length) {
            chunks.push(bytes.subarray(offset));
            break;
        }

        const segmentEnd = offset + 2 + length;
        const isMetadata =
            marker === 0xe1 || // EXIF / XMP
            marker === 0xe2 || // ICC profile
            marker === 0xed || // Photoshop / IPTC
            marker === 0xfe; // comment

        if (!isMetadata) {
            chunks.push(bytes.subarray(offset, segmentEnd));
        }

        offset = segmentEnd;
    }

    return joinChunks(chunks);
}

/** Removes text, EXIF, ICC, and timestamp chunks from a PNG. */
function scrubPng(bytes: Uint8Array): Uint8Array {
    const signature = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
    if (bytes.length < 8 || signature.some((value, index) => bytes[index] !== value)) {
        return bytes;
    }

    const chunks: Uint8Array[] = [bytes.subarray(0, 8)];
    let offset = 8;

    while (offset + 8 <= bytes.length) {
        const length = readUint32BE(bytes, offset);
        if (length === null || offset + 12 + length > bytes.length) {
            chunks.push(bytes.subarray(offset));
            return joinChunks(chunks);
        }

        const type = chunkType(bytes, offset + 4);
        const end = offset + 12 + length;

        if (!PNG_METADATA_CHUNKS.has(type)) {
            chunks.push(bytes.subarray(offset, end));
        }

        offset = end;

        if (type === "IEND") {
            break;
        }
    }

    if (offset < bytes.length) {
        chunks.push(bytes.subarray(offset));
    }

    return joinChunks(chunks);
}

/** Removes EXIF/XMP/ICC chunks and clears their VP8X flags in a WebP. */
function scrubWebp(bytes: Uint8Array): Uint8Array {
    if (bytes.length < 12 || chunkType(bytes, 0) !== "RIFF" || chunkType(bytes, 8) !== "WEBP") {
        return bytes;
    }

    const body: Uint8Array[] = [];
    let offset = 12;

    while (offset + 8 <= bytes.length) {
        const fourCC = chunkType(bytes, offset);
        const size = readUint32LE(bytes, offset + 4);
        if (size === null) {
            return bytes;
        }

        const dataEnd = offset + 8 + size;
        if (dataEnd > bytes.length) {
            return bytes;
        }

        const paddedEnd = dataEnd + (size % 2);
        if (paddedEnd > bytes.length) {
            return bytes;
        }

        if (!WEBP_METADATA_CHUNKS.has(fourCC)) {
            if (fourCC === "VP8X" && size >= 1) {
                const chunk = bytes.slice(offset, paddedEnd);
                chunk[8] &= ~WEBP_VPX_METADATA_FLAGS;
                body.push(chunk);
            } else {
                body.push(bytes.subarray(offset, paddedEnd));
            }
        }

        offset = paddedEnd;
    }

    if (offset < bytes.length) {
        body.push(bytes.subarray(offset));
    }

    const bodyLength = body.reduce((sum, chunk) => sum + chunk.length, 0);
    const header = new Uint8Array(12);
    header.set(bytes.subarray(0, 4), 0);
    new DataView(header.buffer).setUint32(4, bodyLength + 4, true);
    header.set(bytes.subarray(8, 12), 8);

    return joinChunks([header, ...body]);
}

/**
 * Post-processes an encoded image and removes any metadata container the
 * browser encoder added (Chrome, for example, writes an sRGB ICC profile).
 */
export function scrubImageMetadataBytes(bytes: Uint8Array, format: CleanableFormat): Uint8Array {
    if (format === "jpeg") {
        return scrubJpeg(bytes);
    }
    if (format === "png") {
        return scrubPng(bytes);
    }
    return scrubWebp(bytes);
}
