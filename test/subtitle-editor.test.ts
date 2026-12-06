import assert from "node:assert/strict";
import { describe, test } from "vitest";
import {
    buildExtractSubtitleCommand,
    buildMuxSubtitleCommand,
    parseSubtitleStreams,
} from "../src/utils/subtitleFfmpeg.ts";
import {
    analyzeSubtitleIssues,
    detectSubtitleFormat,
    findActiveCues,
    fixSubtitleOverlaps,
    formatAssTime,
    formatSrtTime,
    formatVttTime,
    parseAss,
    parseSrt,
    parseTimestampMs,
    parseVtt,
    replaceInCues,
    scaleCues,
    serializeAss,
    serializeSrt,
    serializeTranscript,
    serializeVtt,
    shiftCues,
} from "../src/utils/subtitleParser.ts";

describe("subtitleParser & subtitleFfmpeg", () => {
    test("parses and formats SRT, VTT, and ASS timestamps accurately", () => {
        assert.equal(parseTimestampMs("01:02:03,456"), 3_723_456);
        assert.equal(parseTimestampMs("02:03.500"), 123_500);
        assert.equal(parseTimestampMs("0:01:05.25"), 65_250);
        assert.equal(formatSrtTime(3_723_456), "01:02:03,456");
        assert.equal(formatVttTime(3_723_456), "01:02:03.456");
        assert.equal(formatAssTime(65_250), "0:01:05.25");
    });

    test("round-trips SRT, VTT, and ASS cues cleanly", () => {
        const rawSrt = `\uFEFF1\r\n00:00:01,000 --> 00:00:04,500\r\nHello world\r\nSecond line\r\n\r\n2\r\n00:00:05,000 --> 00:00:07,200\r\nNext cue`;
        assert.equal(detectSubtitleFormat(rawSrt), "srt");
        const cues = parseSrt(rawSrt);
        assert.equal(cues.length, 2);
        assert.equal(cues[0].text, "Hello world\nSecond line");

        const vtt = serializeVtt(cues);
        assert.equal(detectSubtitleFormat(vtt), "vtt");
        const fromVtt = parseVtt(vtt);
        assert.equal(fromVtt.length, 2);
        assert.equal(fromVtt[1].startMs, 5000);

        const ass = serializeAss(cues);
        assert.equal(detectSubtitleFormat(ass), "ass");
        const fromAss = parseAss(ass);
        assert.equal(fromAss.length, 2);
        assert.equal(fromAss[0].text, "Hello world\nSecond line");

        const srtBack = serializeSrt(fromAss);
        assert.ok(srtBack.includes("00:00:01,000 --> 00:00:04,500"));
        assert.ok(serializeTranscript(cues, false).includes("Next cue"));
        assert.ok(serializeTranscript(cues, true).includes("[00:00:01.000]"));
    });

    test("shifts, scales, searches, and fixes overlapping cues", () => {
        const cues = parseSrt(
            `1\n00:00:02,000 --> 00:00:06,000\nHello world\n\n2\n00:00:04,000 --> 00:00:08,000\nHello again`,
        );

        const shifted = shiftCues(cues, -3000);
        assert.equal(shifted[0].startMs, 0);
        assert.equal(shifted[1].startMs, 1000);

        const scaled = scaleCues(cues, 0.5);
        assert.equal(scaled[0].startMs, 1000);
        assert.equal(scaled[0].endMs, 3000);

        const issues = analyzeSubtitleIssues(cues);
        assert.ok(issues.some((i) => i.kind === "overlap"));

        const fixed = fixSubtitleOverlaps(cues);
        assert.equal(fixed[0].endMs, 4000);
        assert.equal(findActiveCues(fixed, 5000).length, 1);

        const replaced = replaceInCues(fixed, "hello", "Hi");
        assert.equal(replaced.count, 2);
        assert.equal(replaced.cues[0].text, "Hi world");

        // Special $ patterns in replacement text must be treated literally
        const dollarReplaced = replaceInCues(fixed, "Hello", "$& $$100");
        assert.equal(dollarReplaced.cues[0].text, "$& $$100 world");

        // Whitespace-only blank separator lines split cues cleanly
        const spacedSrt = `1\n00:00:01,000 --> 00:00:02,000\nFirst\n   \n2\n00:00:03,000 --> 00:00:04,000\nSecond`;
        assert.equal(parseSrt(spacedSrt).length, 2);

        // Blank lines and --> inside cue text are sanitized on export
        const messyCue = [{ id: "1", startMs: 0, endMs: 2000, text: "Line 1\n\nLine 2 --> end" }];
        assert.equal(parseSrt(serializeSrt(messyCue)).length, 1);
        assert.ok(!serializeVtt(messyCue).includes("Line 2 --> end"));
        assert.ok(serializeVtt(messyCue).includes("Line 2 --&gt; end"));
    });

    test("parses embedded subtitle tracks and builds extract/mux FFmpeg commands", () => {
        const tracks = parseSubtitleStreams([
            "  Stream #0:0: Video: h264, 1920x1080",
            "  Stream #0:2(eng): Subtitle: subrip",
            "  Stream #0:3(jpn): Subtitle: ass",
        ]);
        assert.equal(tracks.length, 2);
        assert.equal(tracks[0].streamIndex, 2);
        assert.equal(tracks[0].language, "eng");

        assert.deepEqual(buildExtractSubtitleCommand("/input/v.mkv", 2, "/out.srt"), [
            "-i",
            "/input/v.mkv",
            "-map",
            "0:2",
            "-c:s",
            "srt",
            "/out.srt",
        ]);

        const mp4Mux = buildMuxSubtitleCommand("/input/v.mp4", "/input/s.srt", "mp4", "/out.mp4");
        assert.ok(mp4Mux.includes("mov_text"));
        assert.ok(mp4Mux.includes("+faststart"));

        const mkvMux = buildMuxSubtitleCommand("/input/v.mkv", "/input/s.srt", "mkv", "/out.mkv");
        assert.ok(mkvMux.includes("srt"));
    });
});
