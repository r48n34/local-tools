import assert from "node:assert/strict";
import { test } from "vitest";
import { parseImageMetadata } from "../src/utils/exifParser.ts";
import { scrubImageMetadataBytes } from "../src/utils/metadataScrubber.ts";

function ascii(text: string): number[] {
    return [...text].map((character) => character.charCodeAt(0));
}

function u16be(value: number): number[] {
    return [(value >> 8) & 0xff, value & 0xff];
}

function u32be(value: number): number[] {
    return [(value >>> 24) & 0xff, (value >> 16) & 0xff, (value >> 8) & 0xff, value & 0xff];
}

function u32le(value: number): number[] {
    return [value & 0xff, (value >> 8) & 0xff, (value >> 16) & 0xff, (value >>> 24) & 0xff];
}

function u24le(value: number): number[] {
    return [value & 0xff, (value >> 8) & 0xff, (value >> 16) & 0xff];
}

function jpegSegment(marker: number, payload: number[]): number[] {
    const length = payload.length + 2;
    return [0xff, marker, ...u16be(length), ...payload];
}

function pngChunk(type: string, data: number[]): number[] {
    return [...u32be(data.length), ...ascii(type), ...data, 0, 0, 0, 0];
}

function webpChunk(fourCC: string, data: number[]): number[] {
    const padded = data.length % 2 === 0 ? data : [...data, 0];
    return [...ascii(fourCC), ...u32le(data.length), ...padded];
}

test("drops JPEG metadata segments but keeps the scan data", () => {
    const scan = [0x11, 0x22, 0x33, 0xff, 0xd9];
    const jpeg = Uint8Array.from([
        0xff,
        0xd8,
        ...jpegSegment(0xe0, ascii("JFIF\0")),
        ...jpegSegment(0xe2, [...ascii("ICC_PROFILE\0"), 1, 2, 3]),
        ...jpegSegment(0xfe, ascii("secret comment")),
        ...jpegSegment(0xdb, [1, 2, 3]),
        ...jpegSegment(0xc0, [8, 0, 10, 0, 10, 3, 1, 0x11, 0, 2, 0x11, 1, 3, 0x11, 1]),
        0xff,
        0xda,
        0,
        2,
        ...scan,
    ]);

    const before = parseImageMetadata(jpeg);
    assert.equal(before.hasIcc, true);
    assert.equal(before.hasComment, true);

    const scrubbed = scrubImageMetadataBytes(jpeg, "jpeg");
    const after = parseImageMetadata(scrubbed);

    assert.equal(after.format, "jpeg");
    assert.equal(after.hasIcc, false);
    assert.equal(after.hasComment, false);
    assert.equal(after.width, 10);
    assert.equal(after.height, 10);
    assert.deepEqual([...scrubbed.slice(-scan.length)], scan);
    assert.ok(scrubbed.length < jpeg.length);
});

test("drops PNG text and ICC chunks but keeps pixel chunks", () => {
    const png = Uint8Array.from([
        0x89,
        0x50,
        0x4e,
        0x47,
        0x0d,
        0x0a,
        0x1a,
        0x0a,
        ...pngChunk("IHDR", [...u32be(20), ...u32be(10), 8, 6, 0, 0, 0]),
        ...pngChunk("tEXt", [...ascii("Author"), 0, ...ascii("Alice")]),
        ...pngChunk("iCCP", [...ascii("profile"), 0, 0, 1, 2, 3]),
        ...pngChunk("IDAT", [9, 8, 7, 6]),
        ...pngChunk("IEND", []),
    ]);

    const before = parseImageMetadata(png);
    assert.equal(before.hasText, true);
    assert.equal(before.hasIcc, true);

    const scrubbed = scrubImageMetadataBytes(png, "png");
    const after = parseImageMetadata(scrubbed);

    assert.equal(after.format, "png");
    assert.equal(after.width, 20);
    assert.equal(after.height, 10);
    assert.equal(after.hasText, false);
    assert.equal(after.hasIcc, false);
    assert.ok(new TextDecoder().decode(scrubbed).includes("IDAT"));
});

test("drops WebP EXIF/XMP/ICC chunks and clears the VP8X flags", () => {
    const vp8x = [0x2c, 0, 0, 0, ...u24le(19), ...u24le(9)];
    const body = [
        ...webpChunk("VP8X", vp8x),
        ...webpChunk("EXIF", [1, 2, 3]),
        ...webpChunk("XMP ", [4, 5]),
        ...webpChunk("ICCP", [6, 7]),
        ...webpChunk("VP8L", [0x2f, 1, 2, 3, 4]),
    ];
    const webp = Uint8Array.from([
        ...ascii("RIFF"),
        ...u32le(body.length + 4),
        ...ascii("WEBP"),
        ...body,
    ]);

    const before = parseImageMetadata(webp);
    assert.equal(before.hasExif, true);
    assert.equal(before.hasXmp, true);
    assert.equal(before.hasIcc, true);

    const scrubbed = scrubImageMetadataBytes(webp, "webp");
    const after = parseImageMetadata(scrubbed);
    const riffSize = new DataView(scrubbed.buffer).getUint32(4, true);

    assert.equal(after.format, "webp");
    assert.equal(after.hasExif, false);
    assert.equal(after.hasXmp, false);
    assert.equal(after.hasIcc, false);
    assert.equal(after.width, 20);
    assert.equal(riffSize, scrubbed.length - 8);
});

test("returns bytes untouched when the container is not recognized", () => {
    const bytes = Uint8Array.from([1, 2, 3, 4]);

    assert.equal(scrubImageMetadataBytes(bytes, "jpeg"), bytes);
    assert.equal(scrubImageMetadataBytes(bytes, "png"), bytes);
    assert.equal(scrubImageMetadataBytes(bytes, "webp"), bytes);
});
