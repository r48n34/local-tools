import assert from "node:assert/strict";
import { test } from "vitest";
import type { MediaInfo } from "../src/types/media.ts";
import type { CompressSettings } from "../src/types/videoCompress.ts";
import {
    buildCompressCommand,
    getCompressWarnings,
    getCompressedName,
    resolveCompressContainer,
    validateCompressSettings,
} from "../src/utils/videoCompressUtils.ts";

const baseSettings: CompressSettings = {
    container: "mp4",
    mode: "reencode",
    height: 720,
    quality: "balanced",
    speed: "balanced",
    audio: "keep",
    trim: null,
};

function info(overrides: Partial<MediaInfo> = {}): MediaInfo {
    return {
        container: "mov,mp4,m4a,3gp,3g2,mj2",
        duration: 10,
        bitrateKbps: 2000,
        rotation: 0,
        video: {
            index: 0,
            kind: "video",
            codec: "h264",
            width: 1920,
            height: 1080,
            fps: 30,
            sampleRate: null,
            channels: null,
        },
        audio: {
            index: 1,
            kind: "audio",
            codec: "aac",
            width: null,
            height: null,
            fps: null,
            sampleRate: 48000,
            channels: 2,
        },
        ...overrides,
    };
}

function command(settings: CompressSettings, extension = "mp4", sourceInfo = info()) {
    return buildCompressCommand({
        settings,
        info: sourceInfo,
        target: resolveCompressContainer(settings.container, "input.mp4", settings.mode),
        extension,
        inputPath: "/input/input-0.mp4",
        outputPath: `/out.${extension}`,
    });
}

test("builds a scaled H.264 re-encode", () => {
    assert.deepEqual(command(baseSettings), [
        "-i",
        "/input/input-0.mp4",
        "-map",
        "0:v:0",
        "-map",
        "0:a?",
        "-vf",
        "scale=-2:720",
        "-c:v",
        "libx264",
        "-preset",
        "veryfast",
        "-crf",
        "24",
        "-pix_fmt",
        "yuv420p",
        "-c:a",
        "aac",
        "-b:a",
        "128k",
        "-map_metadata",
        "-1",
        "-map_chapters",
        "-1",
        "-movflags",
        "+faststart",
        "/out.mp4",
    ]);
});

test("never upscales smaller sources and keeps the quality presets", () => {
    const small = info({
        video: {
            index: 0,
            kind: "video",
            codec: "h264",
            width: 1280,
            height: 720,
            fps: 30,
            sampleRate: null,
            channels: null,
        },
    });
    const args = command({ ...baseSettings, height: 1080, quality: "small" }, "mp4", small);

    assert.ok(!args.includes("-vf"));
    assert.equal(args[args.indexOf("-crf") + 1], "28");
    assert.match(
        getCompressWarnings({ ...baseSettings, height: 1080 }, small, "mp4").join(" "),
        /already 720p or smaller/,
    );
});

test("mutes audio and drops the audio encoder", () => {
    const args = command({ ...baseSettings, audio: "mute" });
    assert.ok(args.includes("-an"));
    assert.ok(!args.includes("-c:a"));
    assert.ok(!args.includes("aac"));
});

test("builds a fast VP9 WebM encode", () => {
    const settings: CompressSettings = { ...baseSettings, container: "webm", speed: "fast" };
    assert.deepEqual(command(settings, "webm"), [
        "-i",
        "/input/input-0.mp4",
        "-map",
        "0:v:0",
        "-map",
        "0:a?",
        "-vf",
        "scale=-2:720",
        "-c:v",
        "libvpx-vp9",
        "-crf",
        "32",
        "-b:v",
        "0",
        "-deadline",
        "realtime",
        "-cpu-used",
        "8",
        "-c:a",
        "libopus",
        "-b:a",
        "96k",
        "-map_metadata",
        "-1",
        "-map_chapters",
        "-1",
        "/out.webm",
    ]);
});

test("builds stream copy commands without touching the codecs", () => {
    assert.deepEqual(command({ ...baseSettings, mode: "copy", container: "mkv" }, "mkv"), [
        "-i",
        "/input/input-0.mp4",
        "-map",
        "0:v:0",
        "-map",
        "0:a?",
        "-c",
        "copy",
        "-map_metadata",
        "-1",
        "-map_chapters",
        "-1",
        "/out.mkv",
    ]);

    const mp4 = command({ ...baseSettings, mode: "copy" }, "mp4");
    assert.equal(mp4[mp4.indexOf("-movflags") + 1], "+faststart");
    assert.ok(!mp4.includes("libx264"));
});

test("rejects incompatible stream copies", () => {
    assert.throws(
        () => command({ ...baseSettings, mode: "copy", container: "webm" }, "webm"),
        /cannot be copied into WEBM/,
    );

    const vp9 = info({
        video: {
            index: 0,
            kind: "video",
            codec: "vp9",
            width: 1280,
            height: 720,
            fps: 30,
            sampleRate: null,
            channels: null,
        },
        audio: {
            index: 1,
            kind: "audio",
            codec: "opus",
            width: null,
            height: null,
            fps: null,
            sampleRate: 48000,
            channels: 2,
        },
    });
    assert.doesNotThrow(() =>
        buildCompressCommand({
            settings: { ...baseSettings, mode: "copy", container: "webm" },
            info: vp9,
            target: "webm",
            extension: "webm",
            inputPath: "/input/input-0.webm",
            outputPath: "/out.webm",
        }),
    );
});

test("adds the trim range as input seeking", () => {
    const args = command({ ...baseSettings, trim: { start: 2, end: 7 } });
    assert.deepEqual(args.slice(0, 6), ["-ss", "2", "-i", "/input/input-0.mp4", "-t", "5"]);
});

test("resolves the output container", () => {
    assert.equal(resolveCompressContainer("mp4", "clip.webm", "copy"), "mp4");
    assert.equal(resolveCompressContainer("source", "clip.mov", "copy"), "mov");
    assert.equal(resolveCompressContainer("source", "clip.webm", "copy"), "webm");
    assert.equal(resolveCompressContainer("source", "clip.avi", "copy"), "mkv");
    assert.equal(resolveCompressContainer("source", "clip.avi", "reencode"), "mp4");
    assert.equal(resolveCompressContainer("source", "clip.MP4", "copy"), "mp4");
});

test("names compressed files", () => {
    assert.equal(getCompressedName("movie.mp4", "mp4"), "movie-compressed.mp4");
    assert.equal(getCompressedName("收據.final.MOV", "mkv"), "收據.final-compressed.mkv");
    assert.equal(getCompressedName(".mp4", "mp4"), "video-compressed.mp4");
    assert.equal(getCompressedName("movie.mp4", ".mp4"), "movie-compressed.mp4");
});

test("warns about slow VP9 encodes and long videos", () => {
    const warnings = getCompressWarnings(
        { ...baseSettings, container: "webm" },
        info({ duration: 900 }),
        "webm",
    );
    assert.match(warnings.join(" "), /VP9 encoding/);
    assert.match(warnings.join(" "), /longer than 10 minutes/);

    assert.deepEqual(getCompressWarnings(baseSettings, info(), "mp4"), []);
});

test("validates resolution, trims, and copy compatibility", () => {
    assert.doesNotThrow(() => validateCompressSettings(baseSettings, info(), "mp4"));
    assert.throws(
        () => validateCompressSettings({ ...baseSettings, height: 999 }, info(), "mp4"),
        /supported output resolution/,
    );
    assert.throws(
        () =>
            validateCompressSettings(
                { ...baseSettings, trim: { start: 5, end: 5 } },
                info(),
                "mp4",
            ),
        /at least 0.1 seconds/,
    );
    assert.throws(
        () =>
            validateCompressSettings(
                { ...baseSettings, trim: { start: 0, end: 12 } },
                info(),
                "mp4",
            ),
        /outside the video/,
    );
    assert.throws(
        () =>
            validateCompressSettings(
                { ...baseSettings, mode: "copy", container: "webm" },
                info(),
                "webm",
            ),
        /cannot be copied into WEBM/,
    );
    assert.throws(
        () => validateCompressSettings(baseSettings, info({ video: null }), "mp4"),
        /no video stream/,
    );
});
