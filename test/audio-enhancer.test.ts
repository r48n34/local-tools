import assert from "node:assert/strict";
import { describe, test } from "vitest";
import {
    buildAtempoFilters,
    buildAudioEnhanceCommand,
    buildEnhancerFilterChain,
    DEFAULT_ENHANCER_SETTINGS,
    ENHANCER_PRESETS,
    getEnhancedFileName,
} from "../src/utils/audioEnhancerUtils.ts";

describe("audioEnhancerUtils", () => {
    test("chains atempo filters accurately for slow and fast speeds", () => {
        assert.deepEqual(buildAtempoFilters(1), []);
        assert.deepEqual(buildAtempoFilters(1.5), ["atempo=1.5"]);
        assert.deepEqual(buildAtempoFilters(2.5), ["atempo=2", "atempo=1.25"]);
        assert.deepEqual(buildAtempoFilters(4), ["atempo=2", "atempo=2"]);
        assert.deepEqual(buildAtempoFilters(0.25), ["atempo=0.5", "atempo=0.5"]);
    });

    test("produces empty filter chain for untouched defaults", () => {
        assert.deepEqual(buildEnhancerFilterChain(DEFAULT_ENHANCER_SETTINGS), []);
    });

    test("builds full studio filter chain in deterministic order", () => {
        const filters = buildEnhancerFilterChain({
            ...DEFAULT_ENHANCER_SETTINGS,
            highpassHz: 90,
            lowpassHz: 12000,
            noiseReduction: "medium",
            bassDb: 2,
            midDb: 3,
            trebleDb: -1,
            compressor: true,
            removeSilence: true,
            silenceThresholdDb: -38,
            silenceMinSec: 0.6,
            gainDb: 4,
            normalizeMode: "loudnorm",
            limiter: true,
            speed: 1.25,
            reverse: true,
        });

        assert.equal(filters[0], "highpass=f=90");
        assert.equal(filters[1], "lowpass=f=12000");
        assert.ok(filters.some((f) => f.startsWith("afftdn=nr=18")));
        assert.ok(filters.some((f) => f.startsWith("equalizer=f=120")));
        assert.ok(filters.some((f) => f.startsWith("equalizer=f=1000")));
        assert.ok(filters.some((f) => f.startsWith("equalizer=f=6000")));
        assert.ok(filters.some((f) => f.startsWith("acompressor=")));
        assert.ok(filters.some((f) => f.startsWith("silenceremove=")));
        assert.ok(filters.includes("volume=4dB"));
        assert.ok(filters.includes("loudnorm=I=-16:TP=-1.5:LRA=11"));
        assert.ok(filters.includes("aresample=48000"));
        assert.ok(
            filters.indexOf("loudnorm=I=-16:TP=-1.5:LRA=11") < filters.indexOf("aresample=48000"),
        );
        assert.ok(filters.indexOf("aresample=48000") < filters.indexOf("volume=4dB"));
        assert.ok(
            filters.indexOf("volume=4dB") < filters.findIndex((f) => f.startsWith("alimiter=")),
        );
        assert.ok(filters.some((f) => f.startsWith("alimiter=")));
        assert.ok(filters.includes("atempo=1.25"));
        assert.equal(filters[filters.length - 1], "areverse");
    });

    test("all presets produce valid FFmpeg commands", () => {
        for (const preset of ENHANCER_PRESETS) {
            const { args, filters } = buildAudioEnhanceCommand({
                inputPath: "/input/in.wav",
                outputPath: "/out.mp3",
                settings: { ...DEFAULT_ENHANCER_SETTINGS, ...preset.patch },
            });
            assert.ok(filters.length > 0, `preset ${preset.id} should define filters`);
            assert.ok(args.includes("-af"));
            assert.ok(args.includes("/out.mp3"));
        }
    });

    test("rejects invalid output quality and formats enhanced filenames", () => {
        assert.throws(() =>
            buildAudioEnhanceCommand({
                inputPath: "/input/in.wav",
                outputPath: "/out.mp3",
                settings: { ...DEFAULT_ENHANCER_SETTINGS, quality: "999" },
            }),
        );
        assert.equal(getEnhancedFileName("memo_01.m4a", "mp3"), "memo_01-enhanced.mp3");
    });
});
