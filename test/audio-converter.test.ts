import assert from "node:assert/strict";
import { describe, test } from "vitest";
import {
    buildAudioConvertCommand,
    computeSizeSavings,
    CONVERTER_FORMATS,
    getConvertedAudioName,
    getConverterFormat,
    isValidConverterQuality,
} from "../src/utils/audioConverterUtils.ts";

describe("audioConverterUtils", () => {
    test("exposes all expected formats including opus", () => {
        const ids = CONVERTER_FORMATS.map((fmt) => fmt.id);
        assert.deepEqual(ids, ["mp3", "m4a", "opus", "ogg", "wav", "flac"]);
        assert.equal(getConverterFormat("opus").extension, "opus");
    });

    test("builds MP3 command with sample rate, mono, and metadata stripping", () => {
        const args = buildAudioConvertCommand({
            inputPath: "/input/input-0.wav",
            outputPath: "/converted-0.mp3",
            settings: {
                formatId: "mp3",
                quality: "128",
                sampleRate: 44100,
                channels: "mono",
                stripMetadata: true,
            },
        });

        assert.deepEqual(args, [
            "-i",
            "/input/input-0.wav",
            "-map",
            "0:a:0",
            "-vn",
            "-c:a",
            "libmp3lame",
            "-b:a",
            "128k",
            "-ar",
            "44100",
            "-ac",
            "1",
            "-map_metadata",
            "-1",
            "/converted-0.mp3",
        ]);
    });

    test("builds Opus command and enforces 48 kHz sample rate", () => {
        const args = buildAudioConvertCommand({
            inputPath: "/input/input-0.wav",
            outputPath: "/converted-0.opus",
            settings: {
                formatId: "opus",
                quality: "64",
                sampleRate: "source",
                channels: "source",
                stripMetadata: false,
            },
        });

        assert.ok(args.includes("opus"));
        assert.ok(args.includes("-strict"));
        assert.ok(args.includes("64k"));
        assert.ok(args.includes("-ar"));
        assert.ok(args.includes("48000"));
        assert.ok(!args.includes("-map_metadata"));
    });

    test("builds WAV and FLAC commands cleanly", () => {
        const wav = buildAudioConvertCommand({
            inputPath: "/input/input-0.mp3",
            outputPath: "/out.wav",
            settings: {
                formatId: "wav",
                quality: "",
                sampleRate: "source",
                channels: "stereo",
                stripMetadata: false,
            },
        });
        assert.ok(wav.includes("pcm_s16le"));
        assert.ok(wav.includes("-ac"));

        const flac = buildAudioConvertCommand({
            inputPath: "/input/input-0.wav",
            outputPath: "/out.flac",
            settings: {
                formatId: "flac",
                quality: "8",
                sampleRate: 48000,
                channels: "source",
                stripMetadata: false,
            },
        });
        assert.ok(flac.includes("flac"));
        assert.ok(flac.includes("-compression_level"));
        assert.ok(flac.includes("8"));
    });

    test("rejects invalid quality values", () => {
        assert.equal(isValidConverterQuality("mp3", "999"), false);
        assert.throws(() =>
            buildAudioConvertCommand({
                inputPath: "/input/a.wav",
                outputPath: "/out.mp3",
                settings: {
                    formatId: "mp3",
                    quality: "999",
                    sampleRate: "source",
                    channels: "source",
                    stripMetadata: false,
                },
            }),
        );
    });

    test("sanitizes output filenames and computes savings", () => {
        assert.equal(getConvertedAudioName("my:track/01?.wav", "opus"), "my_track_01_.opus");
        assert.equal(getConvertedAudioName("   ", "mp3"), "audio.mp3");
        assert.deepEqual(computeSizeSavings(1000, 250), { deltaBytes: 750, percentSaved: 75 });
        assert.deepEqual(computeSizeSavings(0, 100), { deltaBytes: 0, percentSaved: 0 });
    });
});
