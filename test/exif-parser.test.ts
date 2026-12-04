import assert from "node:assert/strict";
import { test } from "vitest";
import { parseImageMetadata } from "../src/utils/exifParser.ts";

type Entry =
    | { tag: number; kind: "ascii"; text: string }
    | { tag: number; kind: "short"; values: number[] }
    | { tag: number; kind: "long"; values: number[] }
    | { tag: number; kind: "rational"; values: [number, number][] }
    | { tag: number; kind: "double"; values: number[] };

function asciiCodes(text: string): number[] {
    return [...text].map((character) => character.charCodeAt(0));
}

function u16le(value: number): number[] {
    return [value & 0xff, (value >> 8) & 0xff];
}

function u32le(value: number): number[] {
    return [value & 0xff, (value >> 8) & 0xff, (value >> 16) & 0xff, (value >>> 24) & 0xff];
}

function u32be(value: number): number[] {
    return [(value >>> 24) & 0xff, (value >> 16) & 0xff, (value >> 8) & 0xff, value & 0xff];
}

function u24le(value: number): number[] {
    return [value & 0xff, (value >> 8) & 0xff, (value >> 16) & 0xff];
}

function f64le(value: number): number[] {
    const buffer = new ArrayBuffer(8);
    new DataView(buffer).setFloat64(0, value, true);
    return [...new Uint8Array(buffer)];
}

function encodeEntry(entry: Entry): { type: number; count: number; bytes: number[] } {
    if (entry.kind === "ascii") {
        const bytes = [...asciiCodes(entry.text), 0];
        return { type: 2, count: bytes.length, bytes };
    }
    if (entry.kind === "short") {
        return {
            type: 3,
            count: entry.values.length,
            bytes: entry.values.flatMap((value) => u16le(value)),
        };
    }
    if (entry.kind === "long") {
        return {
            type: 4,
            count: entry.values.length,
            bytes: entry.values.flatMap((value) => u32le(value)),
        };
    }
    if (entry.kind === "double") {
        return {
            type: 12,
            count: entry.values.length,
            bytes: entry.values.flatMap((value) => f64le(value)),
        };
    }
    return {
        type: 5,
        count: entry.values.length,
        bytes: entry.values.flatMap(([numerator, denominator]) => [
            ...u32le(numerator),
            ...u32le(denominator),
        ]),
    };
}

/** Builds a little-endian TIFF/EXIF block with optional Exif and GPS IFDs. */
function buildTiff(
    ifd0Input: Entry[],
    exifInput: Entry[] = [],
    gpsInput: Entry[] = [],
): Uint8Array {
    const ifd0Count = ifd0Input.length + (exifInput.length ? 1 : 0) + (gpsInput.length ? 1 : 0);
    const ifd0Size = 2 + ifd0Count * 12 + 4;
    const exifSize = 2 + exifInput.length * 12 + 4;
    const gpsSize = 2 + gpsInput.length * 12 + 4;
    const exifOffset = 8 + ifd0Size;
    const gpsOffset = exifOffset + (exifInput.length ? exifSize : 0);
    const dataStart = gpsOffset + (gpsInput.length ? gpsSize : 0);

    const ifd0 = [...ifd0Input];
    if (exifInput.length > 0) {
        ifd0.push({ tag: 0x8769, kind: "long", values: [exifOffset] });
    }
    if (gpsInput.length > 0) {
        ifd0.push({ tag: 0x8825, kind: "long", values: [gpsOffset] });
    }

    const data: number[] = [];
    let dataCursor = dataStart;

    function buildIfd(entries: Entry[]): number[] {
        const output: number[] = [...u16le(entries.length)];

        for (const entry of entries) {
            const encoded = encodeEntry(entry);
            output.push(...u16le(entry.tag), ...u16le(encoded.type), ...u32le(encoded.count));
            if (encoded.bytes.length <= 4) {
                output.push(...[...encoded.bytes, 0, 0, 0, 0].slice(0, 4));
            } else {
                output.push(...u32le(dataCursor));
                data.push(...encoded.bytes);
                dataCursor += encoded.bytes.length;
            }
        }

        output.push(0, 0, 0, 0);
        return output;
    }

    const ifd0Bytes = buildIfd(ifd0);
    const exifBytes = exifInput.length ? buildIfd(exifInput) : [];
    const gpsBytes = gpsInput.length ? buildIfd(gpsInput) : [];

    return Uint8Array.from([
        // "II", magic 42, IFD0 offset 8
        0x49,
        0x49,
        0x2a,
        0x00,
        8,
        0,
        0,
        0,
        ...ifd0Bytes,
        ...exifBytes,
        ...gpsBytes,
        ...data,
    ]);
}

function jpegSegment(marker: number, payload: number[]): number[] {
    const length = payload.length + 2;
    return [0xff, marker, (length >> 8) & 0xff, length & 0xff, ...payload];
}

function buildJpeg(tiff?: Uint8Array): Uint8Array {
    const parts: number[] = [0xff, 0xd8];
    if (tiff) {
        parts.push(...jpegSegment(0xe1, [0x45, 0x78, 0x69, 0x66, 0, 0, ...Array.from(tiff)]));
    }
    // SOF0 announces a 200×100 image.
    parts.push(...jpegSegment(0xc0, [8, 0, 100, 0, 200, 3, 1, 0x11, 0, 2, 0x11, 1, 3, 0x11, 1]));
    parts.push(...jpegSegment(0xda, [3, 1, 0, 2, 0, 3, 0, 0, 0x3f, 0]));
    parts.push(0xff, 0xd9);
    return Uint8Array.from(parts);
}

function pngChunk(type: string, data: number[]): number[] {
    return [...u32be(data.length), ...asciiCodes(type), ...data, 0, 0, 0, 0];
}

function buildPng(): Uint8Array {
    const signature = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
    const ihdr = [...u32be(300), ...u32be(200), 8, 6, 0, 0, 0];
    const text = [...asciiCodes("Author"), 0, ...asciiCodes("Alice")];
    return Uint8Array.from([
        ...signature,
        ...pngChunk("IHDR", ihdr),
        ...pngChunk("tEXt", text),
        ...pngChunk("IEND", []),
    ]);
}

function riffChunk(fourCC: string, data: number[]): number[] {
    const padded = data.length % 2 === 0 ? data : [...data, 0];
    return [...asciiCodes(fourCC), ...u32le(data.length), ...padded];
}

function buildWebp(tiff: Uint8Array): Uint8Array {
    const vp8x = [0x08, 0, 0, 0, ...u24le(299), ...u24le(199)];
    const body = [...riffChunk("VP8X", vp8x), ...riffChunk("EXIF", Array.from(tiff))];
    return Uint8Array.from([
        ...asciiCodes("RIFF"),
        ...u32le(body.length + 4),
        ...asciiCodes("WEBP"),
        ...body,
    ]);
}

test("reads JPEG EXIF camera, date, and GPS fields", () => {
    const tiff = buildTiff(
        [
            { tag: 0x010f, kind: "ascii", text: "Acme" },
            { tag: 0x0110, kind: "ascii", text: "Cam 1" },
            { tag: 0x0112, kind: "short", values: [6] },
            { tag: 0x0131, kind: "ascii", text: "Local Tools" },
        ],
        [
            { tag: 0x9003, kind: "ascii", text: "2024:05:01 10:20:30" },
            { tag: 0x829d, kind: "double", values: [2.8] },
        ],
        [
            { tag: 0x0001, kind: "ascii", text: "N" },
            {
                tag: 0x0002,
                kind: "rational",
                values: [
                    [22, 1],
                    [18, 1],
                    [54, 10],
                ],
            },
            { tag: 0x0003, kind: "ascii", text: "E" },
            {
                tag: 0x0004,
                kind: "rational",
                values: [
                    [114, 1],
                    [10, 1],
                    [0, 1],
                ],
            },
        ],
    );

    const report = parseImageMetadata(buildJpeg(tiff));
    const values = new Map(report.fields.map((field) => [field.label, field.value]));

    assert.equal(report.format, "jpeg");
    assert.equal(report.width, 200);
    assert.equal(report.height, 100);
    assert.equal(report.hasExif, true);
    assert.equal(report.hasGps, true);
    assert.equal(values.get("Camera make"), "Acme");
    assert.equal(values.get("Camera model"), "Cam 1");
    assert.equal(values.get("Orientation"), "Rotated 90° clockwise");
    assert.equal(values.get("Original date"), "2024:05:01 10:20:30");
    assert.equal(values.get("Aperture"), "f/2.8");
    assert.equal(values.get("GPS coordinates"), "22.301500, 114.166667");
});

test("reads GPS coordinates stored as decimal degrees", () => {
    const tiff = buildTiff(
        [],
        [],
        [
            { tag: 0x0001, kind: "ascii", text: "N" },
            { tag: 0x0002, kind: "rational", values: [[44603, 2000]] },
            { tag: 0x0003, kind: "ascii", text: "W" },
            { tag: 0x0004, kind: "rational", values: [[685, 6]] },
        ],
    );

    const report = parseImageMetadata(buildJpeg(tiff));
    const coordinates = report.fields.find((field) => field.label === "GPS coordinates");

    assert.equal(report.hasGps, true);
    assert.equal(coordinates?.value, "22.301500, -114.166667");
});

test("reads PNG dimensions and text chunks", () => {
    const report = parseImageMetadata(buildPng());
    const values = new Map(report.fields.map((field) => [field.label, field.value]));

    assert.equal(report.format, "png");
    assert.equal(report.width, 300);
    assert.equal(report.height, 200);
    assert.equal(report.hasText, true);
    assert.equal(values.get("PNG text: Author"), "Alice");
});

test("reads WebP dimensions and the EXIF chunk", () => {
    const tiff = buildTiff([{ tag: 0x010f, kind: "ascii", text: "Webcam" }]);
    const report = parseImageMetadata(buildWebp(tiff));
    const values = new Map(report.fields.map((field) => [field.label, field.value]));

    assert.equal(report.format, "webp");
    assert.equal(report.width, 300);
    assert.equal(report.height, 200);
    assert.equal(report.hasExif, true);
    assert.equal(values.get("Camera make"), "Webcam");
});

test("flags GIF files as animated and unsupported for cleaning", () => {
    const gif = Uint8Array.from([
        ...asciiCodes("GIF89a"),
        ...u16le(320),
        ...u16le(240),
        0,
        0,
        0,
        0,
    ]);
    const report = parseImageMetadata(gif);

    assert.equal(report.format, "gif");
    assert.equal(report.animated, true);
    assert.equal(report.width, 320);
    assert.equal(report.height, 240);
});

test("returns an unknown report for empty and unrecognized data", () => {
    for (const bytes of [new Uint8Array([]), Uint8Array.from([1, 2, 3, 4, 5])]) {
        const report = parseImageMetadata(bytes);
        assert.equal(report.format, "unknown");
        assert.equal(report.fields.length, 0);
        assert.equal(report.hasExif, false);
    }
});

test("does not throw on truncated or malformed metadata", () => {
    const truncatedSegment = Uint8Array.from([0xff, 0xd8, 0xff, 0xe1, 0xff, 0xff, 1, 2, 3]);
    const report = parseImageMetadata(truncatedSegment);

    assert.equal(report.format, "jpeg");
    assert.equal(report.truncated, true);
    assert.equal(report.hasExif, false);

    const bogusExif = buildJpeg(Uint8Array.from([0x49, 0x49, 0x2a, 0x00, 0xff, 0xff, 0xff, 0x7f]));
    assert.doesNotThrow(() => parseImageMetadata(bogusExif));
});
