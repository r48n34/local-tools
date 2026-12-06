import assert from "node:assert/strict";
import { describe, test } from "vitest";
import {
    buildEqualDurationSegments,
    buildEqualPartsSegments,
    buildKeepCutCommand,
    buildMarkerSegments,
    buildRemoveMiddleCommand,
    buildSilenceDetectCommand,
    getCutterOutputName,
    getSegmentFileName,
    parseSilenceDetectLogs,
} from "../src/utils/audioCutterUtils.ts";

describe("audioCutterUtils", () => {
    test("builds equal-duration and equal-parts segments", () => {
        const chunks = buildEqualDurationSegments(70, 30);
        assert.deepEqual(chunks, [
            { index: 0, start: 0, end: 30 },
            { index: 1, start: 30, end: 60 },
            { index: 2, start: 60, end: 70 },
        ]);

        const parts = buildEqualPartsSegments(90, 3);
        assert.deepEqual(parts, [
            { index: 0, start: 0, end: 30 },
            { index: 1, start: 30, end: 60 },
            { index: 2, start: 60, end: 90 },
        ]);
    });

    test("builds sorted deduplicated marker segments", () => {
        const segments = buildMarkerSegments(100, [60, 20, 20.02, -5, 105]);
        assert.deepEqual(segments, [
            { index: 0, start: 0, end: 20 },
            { index: 1, start: 20, end: 60 },
            { index: 2, start: 60, end: 100 },
        ]);
    });

    test("parses FFmpeg silencedetect logs into speech segments", () => {
        const logs = [
            "[silencedetect @ 0x1] silence_start: 10.2",
            "[silencedetect @ 0x1] silence_end: 12.5 | silence_duration: 2.3",
            "[silencedetect @ 0x1] silence_start: 25.0",
            "[silencedetect @ 0x1] silence_end: 26.8 | silence_duration: 1.8",
        ];
        const segments = parseSilenceDetectLogs(logs, 40, 1);
        assert.deepEqual(segments, [
            { index: 0, start: 0, end: 10.2 },
            { index: 1, start: 12.5, end: 25 },
            { index: 2, start: 26.8, end: 40 },
        ]);
    });

    test("builds silence detect command with clamped parameters", () => {
        const cmd = buildSilenceDetectCommand("/input/in.mp3", {
            noiseDb: -35,
            minSilenceSec: 0.75,
            minSegmentSec: 1,
        });
        assert.deepEqual(cmd, [
            "-i",
            "/input/in.mp3",
            "-af",
            "silencedetect=noise=-35dB:d=0.75",
            "-f",
            "null",
            "-",
        ]);
    });

    test("builds keep-cut command with fade-in and fade-out", () => {
        const cmd = buildKeepCutCommand({
            inputPath: "/input/in.wav",
            outputPath: "/cut.mp3",
            start: 5,
            end: 25,
            fadeInSec: 1.5,
            fadeOutSec: 2,
            formatId: "mp3",
            quality: "192",
        });

        assert.ok(cmd.includes("-ss"));
        assert.ok(cmd.includes("5"));
        assert.ok(cmd.includes("-t"));
        assert.ok(cmd.includes("20"));
        const afIdx = cmd.indexOf("-af");
        assert.ok(afIdx > -1);
        assert.equal(cmd[afIdx + 1], "afade=t=in:st=0:d=1.5,afade=t=out:st=18:d=2");
    });

    test("builds remove-middle concat filtergraph", () => {
        const cmd = buildRemoveMiddleCommand({
            inputPath: "/input/in.mp3",
            outputPath: "/cut.mp3",
            cutStart: 10,
            cutEnd: 20,
            totalDuration: 40,
            fadeInSec: 0,
            fadeOutSec: 0,
            formatId: "mp3",
            quality: "192",
        });

        const fcIdx = cmd.indexOf("-filter_complex");
        assert.ok(fcIdx > -1);
        assert.ok(cmd[fcIdx + 1].includes("atrim=start=0:end=10"));
        assert.ok(cmd[fcIdx + 1].includes("atrim=start=20:end=40"));
        assert.ok(cmd[fcIdx + 1].includes("concat=n=2:v=0:a=1[aout]"));
    });

    test("rejects removing the entire clip", () => {
        assert.throws(() =>
            buildRemoveMiddleCommand({
                inputPath: "/input/in.mp3",
                outputPath: "/cut.mp3",
                cutStart: 0,
                cutEnd: 30,
                totalDuration: 30,
                fadeInSec: 0,
                fadeOutSec: 0,
                formatId: "mp3",
                quality: "192",
            }),
        );
    });

    test("formats output and segment filenames including m4r", () => {
        assert.equal(getCutterOutputName("song.mp3", "trimmed", "m4r"), "song-trimmed.m4r");
        assert.equal(getSegmentFileName("podcast.wav", 0, 12, "mp3"), "podcast-part-01.mp3");
    });
});
