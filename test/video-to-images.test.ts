import assert from "node:assert/strict";
import { test } from "vitest";
import type { FrameSettings } from "../src/types/videoToImages.ts";
import {
    MAX_FRAMES,
    MAX_SHEET_FRAMES,
    buildFrameCommand,
    buildSheetCommand,
    estimateFrameCount,
    frameRate,
    getFrameMimeType,
    getFrameZipName,
    getSheetName,
    jpegQuality,
    sheetGrid,
    sortFrameNames,
    validateFrameSettings,
} from "../src/utils/videoToImagesUtils.ts";

const baseSettings: FrameSettings = {
    outputMode: "frames",
    sampling: "interval",
    interval: 1,
    count: 12,
    format: "jpg",
    width: 1280,
    tileWidth: 320,
    quality: 85,
    start: 0,
    end: 10,
};

test("computes the fps filter value for interval and count sampling", () => {
    assert.equal(frameRate(baseSettings, 10), 1);
    assert.equal(frameRate({ ...baseSettings, interval: 0.5 }, 10), 2);
    assert.equal(frameRate({ ...baseSettings, sampling: "count" }, 10), 1.2);
    assert.equal(frameRate({ ...baseSettings, sampling: "count", count: 25 }, 10), 2.5);
});

test("estimates and caps the frame count", () => {
    assert.equal(estimateFrameCount(baseSettings, 10), 11);
    assert.equal(
        estimateFrameCount({ ...baseSettings, interval: 0.1, end: 30 }, 30),
        MAX_FRAMES,
    );
    assert.equal(estimateFrameCount({ ...baseSettings, sampling: "count" }, 10), 12);
    assert.equal(
        estimateFrameCount(
            { ...baseSettings, outputMode: "sheet", sampling: "count", count: 100 },
            10,
        ),
        MAX_SHEET_FRAMES,
    );
});

test("maps image quality onto the JPEG quantizer", () => {
    assert.equal(jpegQuality(100), 2);
    assert.equal(jpegQuality(85), 6);
    assert.equal(jpegQuality(50), 17);
    assert.equal(jpegQuality(1), 31);
    assert.equal(jpegQuality(0), 31);
    assert.equal(jpegQuality(150), 2);
});

test("builds the frame extraction command", () => {
    assert.deepEqual(
        buildFrameCommand(baseSettings, 10, "/input/input-0.mp4", "/frame-%04d.jpg"),
        [
            "-ss",
            "0",
            "-i",
            "/input/input-0.mp4",
            "-t",
            "10",
            "-vf",
            "fps=1,scale=1280:-2:flags=lanczos",
            "-frames:v",
            "200",
            "-q:v",
            "6",
            "-an",
            "-f",
            "image2",
            "/frame-%04d.jpg",
        ],
    );

    const counted = buildFrameCommand(
        { ...baseSettings, sampling: "count" },
        10,
        "/input/input-0.mp4",
        "/frame-%04d.jpg",
    );
    assert.equal(counted[counted.indexOf("-vf") + 1], "fps=1.2,scale=1280:-2:flags=lanczos");
    assert.equal(counted[counted.indexOf("-frames:v") + 1], "12");
});

test("uses format specific quality arguments", () => {
    const png = buildFrameCommand(
        { ...baseSettings, format: "png" },
        10,
        "/input/input-0.mp4",
        "/frame-%04d.png",
    );
    assert.ok(!png.includes("-q:v"));
    assert.ok(!png.includes("libwebp"));

    const webp = buildFrameCommand(
        { ...baseSettings, format: "webp" },
        10,
        "/input/input-0.mp4",
        "/frame-%04d.webp",
    );
    assert.ok(webp.includes("libwebp"));
    assert.equal(webp[webp.indexOf("-quality") + 1], "85");
});

test("picks a near square contact sheet grid", () => {
    assert.deepEqual(sheetGrid(1), { cols: 1, rows: 1 });
    assert.deepEqual(sheetGrid(12), { cols: 4, rows: 3 });
    assert.deepEqual(sheetGrid(64), { cols: 8, rows: 8 });
    assert.deepEqual(sheetGrid(100), { cols: 8, rows: 8 });
});

test("builds the contact sheet command", () => {
    const sheetSettings: FrameSettings = {
        ...baseSettings,
        outputMode: "sheet",
        sampling: "count",
        count: 12,
        quality: 85,
    };

    assert.deepEqual(
        buildSheetCommand(sheetSettings, 10, "/input/input-0.mp4", "/sheet.jpg"),
        [
            "-ss",
            "0",
            "-i",
            "/input/input-0.mp4",
            "-t",
            "10",
            "-vf",
            "fps=1.2,scale=320:-2:flags=lanczos,tile=4x3",
            "-frames:v",
            "1",
            "-q:v",
            "6",
            "/sheet.jpg",
        ],
    );
});

test("sorts numbered frame names numerically", () => {
    assert.deepEqual(
        sortFrameNames(["frame-0010.jpg", "frame-0002.jpg", "frame-0001.jpg"]),
        ["frame-0001.jpg", "frame-0002.jpg", "frame-0010.jpg"],
    );
    assert.deepEqual(sortFrameNames([]), []);
});

test("validates ranges, sampling, and limits", () => {
    assert.doesNotThrow(() => validateFrameSettings(baseSettings, 10));
    assert.throws(
        () => validateFrameSettings({ ...baseSettings, end: 0 }, 10),
        /at least 0.1 seconds/,
    );
    assert.throws(
        () => validateFrameSettings({ ...baseSettings, end: 12 }, 10),
        /outside the video/,
    );
    assert.throws(
        () => validateFrameSettings({ ...baseSettings, interval: 0.01 }, 10),
        /interval between/,
    );
    assert.throws(
        () => validateFrameSettings({ ...baseSettings, sampling: "count", count: 0 }, 10),
        /between 1 and 200/,
    );
    assert.throws(
        () => validateFrameSettings({ ...baseSettings, sampling: "count", count: 201 }, 10),
        /between 1 and 200/,
    );
    assert.throws(
        () => validateFrameSettings({ ...baseSettings, outputMode: "sheet", count: 65 }, 10),
        /at most 64 tiles/,
    );
    assert.throws(
        () =>
            validateFrameSettings(
                { ...baseSettings, outputMode: "sheet", count: 12, tileWidth: 300 },
                10,
            ),
        /tile width/,
    );
    assert.throws(
        () => validateFrameSettings({ ...baseSettings, width: 1000 }, 10),
        /frame width/,
    );
    assert.throws(
        () => validateFrameSettings({ ...baseSettings, quality: 0 }, 10),
        /quality between 1 and 100/,
    );
});

test("names frames, sheets, and ZIP archives", () => {
    assert.equal(getFrameMimeType("jpg"), "image/jpeg");
    assert.equal(getFrameMimeType("png"), "image/png");
    assert.equal(getFrameMimeType("webp"), "image/webp");
    assert.equal(
        getFrameZipName("movie.mp4", new Date(2024, 0, 2, 3, 4)),
        "movie-frames-20240102-0304.zip",
    );
    assert.equal(getSheetName("收據.final.mov", "webp"), "收據.final-contact-sheet.webp");
});
