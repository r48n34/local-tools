import assert from "node:assert/strict";
import { describe, test } from "vitest";
import {
    buildScreenMp4Command,
    buildScreenRecordingFileName,
    computePipRect,
    pickSupportedVideoMimeType,
    videoExtensionFromMime,
} from "../src/utils/screenRecorderUtils.ts";

describe("screenRecorderUtils", () => {
    test("picks preferred WebM/VP9 MIME type when supported", () => {
        const chosen = pickSupportedVideoMimeType((mime) => mime.includes("vp8"));
        assert.equal(chosen, "video/webm;codecs=vp8,opus");
        assert.equal(
            pickSupportedVideoMimeType(() => false),
            "",
        );
        assert.equal(videoExtensionFromMime("video/mp4;codecs=avc1"), "mp4");
        assert.equal(videoExtensionFromMime("video/webm;codecs=vp9,opus"), "webm");
    });

    test("computes PiP rectangle inside canvas bounds for all corners and shapes", () => {
        const br = computePipRect(1920, 1080, 1280, 720, "bottom-right", "medium", "rounded");
        assert.ok(br.x > 1000 && br.y > 500);
        assert.ok(br.x + br.width < 1920);
        assert.ok(br.y + br.height < 1080);

        const tlCircle = computePipRect(1280, 720, 640, 480, "top-left", "small", "circle");
        assert.equal(tlCircle.width, tlCircle.height);
        assert.equal(tlCircle.radius, Math.floor(tlCircle.width / 2));
        assert.ok(tlCircle.x < 50 && tlCircle.y < 50);
    });

    test("builds MP4 conversion command with even-dimension scaling and optional trim", () => {
        const plain = buildScreenMp4Command({
            inputPath: "/input/input-0.webm",
            outputPath: "/out.mp4",
        });
        assert.ok(plain.includes("libx264"));
        assert.ok(plain.includes("scale=trunc(iw/2)*2:trunc(ih/2)*2"));
        assert.ok(!plain.includes("-ss"));

        const trimmed = buildScreenMp4Command({
            inputPath: "/input/input-0.webm",
            outputPath: "/out.mp4",
            trimStart: 2.5,
            trimEnd: 12.5,
        });
        assert.equal(trimmed[0], "-ss");
        assert.equal(trimmed[1], "2.5");
        assert.ok(trimmed.includes("-t"));
        assert.ok(trimmed.includes("10"));
    });

    test("builds timestamped screen recording filenames", () => {
        const date = new Date(2026, 4, 9, 8, 5, 3);
        assert.equal(
            buildScreenRecordingFileName("mp4", date),
            "screen-recording-20260509-080503.mp4",
        );
    });
});
