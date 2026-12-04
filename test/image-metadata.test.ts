import assert from "node:assert/strict";
import { beforeEach, test, vi } from "vitest";
import type { ImageMetadataReport } from "../src/types/imageMetadata.ts";
import {
    hasRemovableMetadata,
    MAX_METADATA_BYTES,
    readImageMetadata,
    stripImageMetadata,
} from "../src/utils/imageMetadata.ts";
import type { DecodedImage } from "../src/utils/imageCore.ts";

function report(overrides: Partial<ImageMetadataReport> = {}): ImageMetadataReport {
    return {
        format: "jpeg",
        width: 400,
        height: 300,
        fields: [],
        hasExif: false,
        hasXmp: false,
        hasGps: false,
        hasIcc: false,
        hasText: false,
        hasComment: false,
        hasIptc: false,
        animated: false,
        truncated: false,
        byteLength: 1024,
        ...overrides,
    };
}

function fakeFile(name: string, size = 1024): File {
    return { name, size } as File;
}

function fakeDecoded(
    width = 400,
    height = 300,
): DecodedImage & { release: ReturnType<typeof vi.fn> } {
    return {
        source: {} as CanvasImageSource,
        width,
        height,
        release: vi.fn(),
    } as DecodedImage & { release: ReturnType<typeof vi.fn> };
}

beforeEach(() => {
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation(
        () =>
            ({
                fillStyle: "",
                fillRect: vi.fn(),
                imageSmoothingEnabled: false,
                imageSmoothingQuality: "low",
                drawImage: vi.fn(),
            }) as unknown as CanvasRenderingContext2D,
    );
});

test("hasRemovableMetadata is true for any privacy relevant block", () => {
    assert.equal(hasRemovableMetadata(report()), false);
    assert.equal(hasRemovableMetadata(report({ hasExif: true })), true);
    assert.equal(hasRemovableMetadata(report({ hasGps: true })), true);
    assert.equal(hasRemovableMetadata(report({ hasText: true })), true);
    assert.equal(hasRemovableMetadata(report({ hasIcc: true })), true);
});

test("reads a GIF header and reports it as animated", async () => {
    const bytes = Uint8Array.from([
        0x47, 0x49, 0x46, 0x38, 0x39, 0x61, 0x40, 0x01, 0xf0, 0x00, 0, 0, 0,
    ]);
    const metadata = await readImageMetadata(new Blob([bytes]));

    assert.equal(metadata.format, "gif");
    assert.equal(metadata.animated, true);
    assert.equal(metadata.width, 320);
    assert.equal(metadata.height, 240);
    assert.equal(metadata.byteLength, bytes.length);
});

test("marks a file longer than the inspected prefix as truncated", async () => {
    const bytes = new Uint8Array(MAX_METADATA_BYTES + 10);
    const metadata = await readImageMetadata(new Blob([bytes]));

    assert.equal(metadata.truncated, true);
    assert.equal(metadata.byteLength, bytes.length);
});

test("strips metadata through the injected codec and frees the bitmap", async () => {
    const decoded = fakeDecoded();
    const output = new Blob([new Uint8Array([1, 2, 3])], { type: "image/jpeg" });
    const encodeImage = vi.fn(
        async (_canvas: HTMLCanvasElement, _format: string, _quality: number) => output,
    );
    const input = fakeFile("photo.JPG", 5000);

    const stripped = await stripImageMetadata(input, report({ hasExif: true }), {
        decodeImage: async () => decoded,
        encodeImage,
    });

    assert.equal(stripped.fileName, "photo-clean.jpg");
    assert.equal(stripped.format, "jpeg");
    assert.equal(stripped.width, 400);
    assert.equal(stripped.height, 300);
    assert.equal(stripped.size, output.size);
    assert.equal(stripped.sourceSize, 5000);
    assert.equal(decoded.release.mock.calls.length, 1);

    const [canvas, format, quality] = encodeImage.mock.calls[0];
    assert.equal(format, "jpeg");
    assert.equal(quality, 95);
    assert.equal((canvas as HTMLCanvasElement).width, 0);
    assert.equal((canvas as HTMLCanvasElement).height, 0);
});

test("keeps the original extension for already clean file names", async () => {
    const stripped = await stripImageMetadata(
        fakeFile("logo.png", 200),
        report({ format: "png" }),
        {
            decodeImage: async () => fakeDecoded(64, 64),
            encodeImage: async () => new Blob([new Uint8Array([9])], { type: "image/png" }),
        },
    );

    assert.equal(stripped.fileName, "logo-clean.png");
    assert.equal(stripped.format, "png");
});

test("refuses animated and unsupported files", async () => {
    await assert.rejects(
        () => stripImageMetadata(fakeFile("anim.webp"), report({ format: "webp", animated: true })),
        /Animated images are not supported/,
    );

    await assert.rejects(
        () => stripImageMetadata(fakeFile("scan.gif"), report({ format: "gif" })),
        /file type cannot be cleaned/,
    );
});

test("fails when the encoder leaves metadata behind", async () => {
    const ascii = (text: string) => [...text].map((character) => character.charCodeAt(0));
    const u32be = (value: number) => [
        (value >>> 24) & 0xff,
        (value >> 16) & 0xff,
        (value >> 8) & 0xff,
        value & 0xff,
    ];
    const chunk = (type: string, data: number[]) => [
        ...u32be(data.length),
        ...ascii(type),
        ...data,
        0,
        0,
        0,
        0,
    ];
    const encodedPng = Uint8Array.from([
        0x89,
        0x50,
        0x4e,
        0x47,
        0x0d,
        0x0a,
        0x1a,
        0x0a,
        ...chunk("IHDR", [...u32be(10), ...u32be(10), 8, 6, 0, 0, 0]),
        ...chunk("tEXt", [...ascii("Author"), 0, ...ascii("Bob")]),
        ...chunk("IEND", []),
    ]);

    await assert.rejects(
        () =>
            stripImageMetadata(fakeFile("photo.jpeg"), report(), {
                decodeImage: async () => fakeDecoded(),
                encodeImage: async () => new Blob([encodedPng], { type: "image/png" }),
            }),
        /Metadata could not be removed/,
    );
});
