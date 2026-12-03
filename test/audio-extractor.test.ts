import assert from "node:assert/strict";
import { test } from "vitest";
import type { AudioCommandOptions, AudioFormatId } from "../src/types/audioExtractor.ts";
import {
    AUDIO_FORMATS,
    buildAudioExtractCommand,
    formatAudioDuration,
    formatFileSize,
    getAudioDownloadName,
    getAudioFormat,
    parseDurationFromLogs,
    parseLastTimeFromLogs,
} from "../src/utils/audioExtractorUtils.ts";

function command(overrides: Partial<AudioCommandOptions> = {}) {
    return buildAudioExtractCommand({
        formatId: "mp3",
        quality: "192",
        inputPath: "/input/input-0.mp4",
        outputPath: "/output-0.mp3",
        ...overrides,
    });
}

test("configures every supported output format", () => {
    const expected: Array<[AudioFormatId, string, string]> = [
        ["mp3", "mp3", "audio/mpeg"],
        ["m4a", "m4a", "audio/mp4"],
        ["wav", "wav", "audio/wav"],
        ["ogg", "ogg", "audio/ogg"],
        ["flac", "flac", "audio/flac"],
    ];

    assert.equal(new Set(AUDIO_FORMATS.map((format) => format.id)).size, AUDIO_FORMATS.length);
    assert.equal(
        new Set(AUDIO_FORMATS.map((format) => format.extension)).size,
        AUDIO_FORMATS.length,
    );

    for (const [id, extension, mimeType] of expected) {
        const format = getAudioFormat(id);
        assert.equal(format.extension, extension);
        assert.equal(format.mimeType, mimeType);
        if (format.qualities.length > 0) {
            assert.ok(
                format.qualities.some((option) => option.value === format.defaultQuality),
                `${id} has a valid default quality`,
            );
        } else {
            assert.equal(format.defaultQuality, "");
        }
    }

    assert.throws(() => getAudioFormat("aac" as AudioFormatId), /Unknown audio format/);
});

test("builds the default MP3 command", () => {
    assert.deepEqual(command(), [
        "-i",
        "/input/input-0.mp4",
        "-map",
        "0:a:0",
        "-vn",
        "-c:a",
        "libmp3lame",
        "-b:a",
        "192k",
        "-ar",
        "48000",
        "-ac",
        "2",
        "/output-0.mp3",
    ]);
});

test("downmixes lossy formats but preserves the layout for WAV and FLAC", () => {
    for (const formatId of ["mp3", "m4a", "ogg"] as AudioFormatId[]) {
        const args = buildAudioExtractCommand({
            formatId,
            quality: getAudioFormat(formatId).defaultQuality,
            inputPath: "/input/input-0.mkv",
            outputPath: `/output-0.${getAudioFormat(formatId).extension}`,
        });
        assert.equal(args[args.indexOf("-ac") + 1], "2", `${formatId} downmixes to stereo`);
    }

    for (const formatId of ["wav", "flac"] as AudioFormatId[]) {
        const args = buildAudioExtractCommand({
            formatId,
            quality: getAudioFormat(formatId).defaultQuality,
            inputPath: "/input/input-0.mkv",
            outputPath: `/output-0.${getAudioFormat(formatId).extension}`,
        });
        assert.ok(!args.includes("-ac"), `${formatId} keeps the source channel layout`);
    }
});

test("builds M4A, WAV, OGG, and FLAC commands", () => {
    const m4a = buildAudioExtractCommand({
        formatId: "m4a",
        quality: "256",
        inputPath: "/input/input-0.mov",
        outputPath: "/output-0.m4a",
    });
    assert.ok(m4a.includes("aac"));
    assert.equal(m4a[m4a.indexOf("-b:a") + 1], "256k");
    assert.equal(m4a[m4a.indexOf("-movflags") + 1], "+faststart");
    assert.equal(m4a.at(-1), "/output-0.m4a");

    const wav = buildAudioExtractCommand({
        formatId: "wav",
        quality: "",
        inputPath: "/input/input-0.mov",
        outputPath: "/output-0.wav",
    });
    assert.ok(wav.includes("pcm_s16le"));
    assert.ok(!wav.includes("-ar"));
    assert.ok(!wav.includes("-b:a"));
    assert.equal(wav.at(-1), "/output-0.wav");

    const ogg = buildAudioExtractCommand({
        formatId: "ogg",
        quality: "7",
        inputPath: "/input/input-0.webm",
        outputPath: "/output-0.ogg",
    });
    assert.ok(ogg.includes("libvorbis"));
    assert.equal(ogg[ogg.indexOf("-q:a") + 1], "7");

    const flac = buildAudioExtractCommand({
        formatId: "flac",
        quality: "8",
        inputPath: "/input/input-0.webm",
        outputPath: "/output-0.flac",
    });
    assert.ok(flac.includes("flac"));
    assert.equal(flac[flac.indexOf("-compression_level") + 1], "8");
});

test("rejects invalid quality values and empty paths", () => {
    assert.throws(() => command({ quality: "999" }), /Unsupported MP3 quality/);
    assert.throws(
        () =>
            buildAudioExtractCommand({
                formatId: "wav",
                quality: "192",
                inputPath: "/input/input-0.mp4",
                outputPath: "/output-0.wav",
            }),
        /Unsupported WAV \(PCM\) quality/,
    );
    assert.throws(() => command({ inputPath: "" }), /Input and output paths are required/);
    assert.throws(() => command({ outputPath: "" }), /Input and output paths are required/);
});

test("parses the input duration from ffmpeg logs", () => {
    assert.equal(
        parseDurationFromLogs([
            "Input #0, matroska,webm, from '/input/input-0.webm':",
            "  Duration: 00:01:02.50, start: 0.000000, bitrate: 143 kb/s",
            "  Stream #0:1(eng): Audio: opus, 48000 Hz, stereo, fltp (default)",
        ]),
        62.5,
    );
    assert.equal(parseDurationFromLogs(["Duration: 00:00:00.25, start: 0.0"]), 0.25);
    assert.equal(parseDurationFromLogs(["Duration: N/A, start: 0.0"]), null);
    assert.equal(parseDurationFromLogs([]), null);
});

test("parses the last encoded time from ffmpeg logs", () => {
    assert.equal(
        parseLastTimeFromLogs([
            "size=      23kB time=00:00:01.44 bitrate= 132.3kbits/s speed=21.4x",
            "size=      35kB time=00:00:03.20 bitrate= 198.4kbits/s speed=34.3x",
        ]),
        3.2,
    );
    assert.equal(parseLastTimeFromLogs(["size=N/A time=N/A bitrate=N/A"]), null);
    assert.equal(parseLastTimeFromLogs([]), null);
});

test("creates audio download names while preserving useful dots and Unicode", () => {
    assert.equal(getAudioDownloadName("movie.mp4", "mp3"), "movie.mp3");
    assert.equal(getAudioDownloadName("archive.tar.gz.mkv", "m4a"), "archive.tar.gz.m4a");
    assert.equal(getAudioDownloadName("收據.final.MOV", "wav"), "收據.final.wav");
    assert.equal(getAudioDownloadName('bad<>:"|?*.webm', "ogg"), "bad_______.ogg");
    assert.equal(getAudioDownloadName(".mp4", "flac"), "audio.flac");
    assert.equal(getAudioDownloadName("clip.", "mp3"), "clip.mp3");
    assert.equal(getAudioDownloadName("movie.mp4", ".mp3"), "movie.mp3");
});

test("formats audio durations", () => {
    assert.equal(formatAudioDuration(0), "0:00");
    assert.equal(formatAudioDuration(-5), "0:00");
    assert.equal(formatAudioDuration(Number.NaN), "0:00");
    assert.equal(formatAudioDuration(59), "0:59");
    assert.equal(formatAudioDuration(61), "1:01");
    assert.equal(formatAudioDuration(3600), "1:00:00");
    assert.equal(formatAudioDuration(3661), "1:01:01");
});

test("formats file sizes", () => {
    assert.equal(formatFileSize(-1), "—");
    assert.equal(formatFileSize(512), "512 B");
    assert.equal(formatFileSize(1536), "1.5 KB");
    assert.equal(formatFileSize(5 * 1024 ** 2), "5.0 MB");
    assert.equal(formatFileSize(10 * 1024 ** 2), "10 MB");
    assert.equal(formatFileSize(1024 ** 3), "1.0 GB");
});
