import assert from "node:assert/strict";
import { test } from "vitest";
import {
    buildQuickTrimCommand,
    getQuickTrimName,
    resolveQuickTrimOutput,
    validateQuickTrimRange,
} from "../src/utils/quickTrimUtils.ts";

test("builds the lossless copy command", () => {
    assert.deepEqual(
        buildQuickTrimCommand({
            range: { start: 10, end: 25 },
            mode: "copy",
            extension: "mp4",
            inputPath: "/input/input-0.mp4",
            outputPath: "/trimmed.mp4",
        }),
        [
            "-ss",
            "10",
            "-i",
            "/input/input-0.mp4",
            "-t",
            "15",
            "-map",
            "0:v:0",
            "-map",
            "0:a?",
            "-c",
            "copy",
            "-avoid_negative_ts",
            "make_zero",
            "-map_metadata",
            "-1",
            "-movflags",
            "+faststart",
            "/trimmed.mp4",
        ],
    );
});

test("skips the MP4 faststart flag for MKV and WebM", () => {
    for (const extension of ["mkv", "webm"]) {
        const args = buildQuickTrimCommand({
            range: { start: 1.5, end: 4.25 },
            mode: "copy",
            extension,
            inputPath: `/input/input-0.${extension}`,
            outputPath: `/trimmed.${extension}`,
        });
        assert.ok(!args.includes("-movflags"), `${extension} has no movflags`);
        assert.equal(args.at(-1), `/trimmed.${extension}`);
    }
});

test("builds the precise re-encode command", () => {
    assert.deepEqual(
        buildQuickTrimCommand({
            range: { start: 10, end: 25 },
            mode: "precise",
            extension: "mp4",
            inputPath: "/input/input-0.mp4",
            outputPath: "/trimmed.mp4",
        }),
        [
            "-ss",
            "10",
            "-i",
            "/input/input-0.mp4",
            "-t",
            "15",
            "-map",
            "0:v:0",
            "-map",
            "0:a?",
            "-c:v",
            "libx264",
            "-preset",
            "ultrafast",
            "-crf",
            "23",
            "-pix_fmt",
            "yuv420p",
            "-c:a",
            "aac",
            "-b:a",
            "128k",
            "-map_metadata",
            "-1",
            "-movflags",
            "+faststart",
            "/trimmed.mp4",
        ],
    );
});

test("resolves the output container", () => {
    assert.equal(resolveQuickTrimOutput("source", "clip.mp4", "copy").extension, "mp4");
    assert.equal(resolveQuickTrimOutput("source", "clip.mov", "copy").extension, "mov");
    assert.equal(resolveQuickTrimOutput("source", "clip.webm", "copy").extension, "webm");
    assert.equal(resolveQuickTrimOutput("source", "clip.avi", "copy").extension, "mkv");
    assert.equal(resolveQuickTrimOutput("mkv", "clip.mp4", "copy").extension, "mkv");
    assert.equal(resolveQuickTrimOutput("source", "clip.webm", "precise").extension, "mp4");
    assert.equal(resolveQuickTrimOutput("webm", "clip.mp4", "precise").extension, "mp4");
});

test("clamps ranges to the source duration", () => {
    assert.deepEqual(validateQuickTrimRange({ start: 2, end: 9 }, 10), { start: 2, end: 9 });
    assert.deepEqual(validateQuickTrimRange({ start: 8, end: 12 }, 10), { start: 8, end: 10 });
    assert.deepEqual(validateQuickTrimRange({ start: 2, end: 9 }, 0), { start: 2, end: 9 });
});

test("rejects impossible ranges", () => {
    assert.throws(() => validateQuickTrimRange({ start: 5, end: 5 }, 10), /at least 0.1 seconds/);
    assert.throws(() => validateQuickTrimRange({ start: -1, end: 5 }, 10), /cannot be negative/);
    assert.throws(
        () => validateQuickTrimRange({ start: Number.NaN, end: 5 }, 10),
        /valid trim range/,
    );
    assert.throws(
        () =>
            buildQuickTrimCommand({
                range: { start: 0, end: 0.05 },
                mode: "copy",
                extension: "mp4",
                inputPath: "/input/input-0.mp4",
                outputPath: "/trimmed.mp4",
            }),
        /at least 0.1 seconds/,
    );
    assert.throws(
        () =>
            buildQuickTrimCommand({
                range: { start: 0, end: 2 },
                mode: "copy",
                extension: "mp4",
                inputPath: "",
                outputPath: "/trimmed.mp4",
            }),
        /Input and output paths are required/,
    );
});

test("names the trimmed file with the requested range", () => {
    assert.equal(getQuickTrimName("movie.mp4", 10, 25, "mp4"), "movie_trim_0m10s-0m25s.mp4");
    assert.equal(
        getQuickTrimName("收據.final.MOV", 5.6, 8, "mkv"),
        "收據.final_trim_0m06s-0m08s.mkv",
    );
    assert.equal(getQuickTrimName(".mp4", 0, 3, "mp4"), "video_trim_0m00s-0m03s.mp4");
});
