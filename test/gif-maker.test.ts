import assert from "node:assert/strict";
import { test } from "vitest";
import type { GifSettings } from "../src/types/gifMaker.ts";
import {
    GIF_COLOR_OPTIONS,
    GIF_FPS_OPTIONS,
    GIF_LONG_SECONDS,
    GIF_MAX_SECONDS,
    GIF_WIDTH_OPTIONS,
    WEBP_QUALITY_OPTIONS,
    buildGifCommand,
    buildPaletteCommand,
    buildWebpCommand,
    getGifExportName,
    getGifMimeType,
    gifRangeWarning,
    validateGifSettings,
} from "../src/utils/gifMakerUtils.ts";

const baseSettings: GifSettings = {
    format: "gif",
    start: 0,
    end: 5,
    fps: 12,
    width: 480,
    loop: true,
    colors: 256,
    dither: "bayer",
    webpQuality: 80,
};

test("publishes the supported option lists", () => {
    assert.ok(GIF_FPS_OPTIONS.includes(12));
    assert.ok(GIF_WIDTH_OPTIONS.includes(480));
    assert.ok(GIF_COLOR_OPTIONS.includes(256));
    assert.ok(WEBP_QUALITY_OPTIONS.includes(80));
    assert.equal(GIF_MAX_SECONDS, 60);
    assert.equal(GIF_LONG_SECONDS, 20);
});

test("builds the palette pass", () => {
    assert.deepEqual(buildPaletteCommand(baseSettings, "/input/input-0.mp4", "/palette.png"), [
        "-ss",
        "0",
        "-i",
        "/input/input-0.mp4",
        "-vf",
        "fps=12,scale=480:-2:flags=lanczos,palettegen=max_colors=256:stats_mode=diff",
        "-t",
        "5",
        "/palette.png",
    ]);
});

test("builds the GIF encode pass with the requested trim, dither, and loop", () => {
    const command = buildGifCommand(
        {
            ...baseSettings,
            start: 2.5,
            end: 7.5,
            fps: 15,
            width: 320,
            colors: 128,
            dither: "floyd_steinberg",
        },
        "/input/input-0.mkv",
        "/palette.png",
        "/out.gif",
    );

    assert.deepEqual(command, [
        "-ss",
        "2.5",
        "-i",
        "/input/input-0.mkv",
        "-i",
        "/palette.png",
        "-filter_complex",
        "[0:v]fps=15,scale=320:-2:flags=lanczos[scaled];[scaled][1:v]paletteuse=dither=floyd_steinberg:diff_mode=rectangle",
        "-t",
        "5",
        "-loop",
        "0",
        "-f",
        "gif",
        "/out.gif",
    ]);

    const once = buildGifCommand(
        { ...baseSettings, loop: false },
        "/input/input-0.mp4",
        "/palette.png",
        "/out.gif",
    );
    assert.equal(once[once.indexOf("-loop") + 1], "-1");
});

test("builds a single-pass animated WebP", () => {
    assert.deepEqual(
        buildWebpCommand({ ...baseSettings, format: "webp" }, "/input/input-0.mp4", "/out.webp"),
        [
            "-ss",
            "0",
            "-i",
            "/input/input-0.mp4",
            "-vf",
            "fps=12,scale=480:-2:flags=lanczos",
            "-t",
            "5",
            "-c:v",
            "libwebp_anim",
            "-quality",
            "80",
            "-compression_level",
            "4",
            "-loop",
            "0",
            "-an",
            "-f",
            "webp",
            "/out.webp",
        ],
    );

    const once = buildWebpCommand(
        { ...baseSettings, format: "webp", loop: false },
        "/input/input-0.mp4",
        "/out.webp",
    );
    assert.equal(once[once.indexOf("-loop") + 1], "1");
    assert.ok(!once.includes("palettegen"));
});

test("accepts valid settings and warns about long clips", () => {
    assert.doesNotThrow(() => validateGifSettings(baseSettings, 10));
    assert.equal(gifRangeWarning(baseSettings), null);

    const long = { ...baseSettings, end: 30 };
    assert.doesNotThrow(() => validateGifSettings(long, 40));
    assert.match(gifRangeWarning(long) ?? "", /longer than 20 seconds/);
});

test("rejects invalid ranges, formats, and quality options", () => {
    assert.throws(() => validateGifSettings({ ...baseSettings, end: 0 }, 10), /at least 0.1/);
    assert.throws(() => validateGifSettings({ ...baseSettings, end: 65 }, 70), /under 60 seconds/);
    assert.throws(
        () => validateGifSettings({ ...baseSettings, start: -1 }, 10),
        /cannot be negative/,
    );
    assert.throws(() => validateGifSettings({ ...baseSettings, end: 12 }, 10), /outside the video/);
    assert.throws(() => validateGifSettings({ ...baseSettings, fps: 24 }, 10), /frame rate/);
    assert.throws(() => validateGifSettings({ ...baseSettings, width: 500 }, 10), /width/);
    assert.throws(() => validateGifSettings({ ...baseSettings, colors: 200 }, 10), /color count/);
    assert.throws(
        () => validateGifSettings({ ...baseSettings, dither: "random" as never }, 10),
        /dithering/,
    );
    assert.throws(
        () => validateGifSettings({ ...baseSettings, format: "webp", webpQuality: 81 }, 10),
        /WebP quality/,
    );
});

test("names the animation and reports its MIME type", () => {
    assert.equal(getGifExportName("movie.mp4", "gif"), "movie.gif");
    assert.equal(getGifExportName("收據.final.MOV", "webp"), "收據.final.webp");
    assert.equal(getGifExportName("archive.tar.gz.webm", "gif"), "archive.tar.gz.gif");
    assert.equal(getGifMimeType("gif"), "image/gif");
    assert.equal(getGifMimeType("webp"), "image/webp");
});
