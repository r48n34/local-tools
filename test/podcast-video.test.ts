import assert from "node:assert/strict";
import { describe, test } from "vitest";
import {
    ASPECT_PRESETS,
    buildPodcastVideoCommand,
    computePodcastLayout,
    DEFAULT_PODCAST_SETTINGS,
    getPodcastVideoFileName,
    normalizeFfmpegHexColor,
} from "../src/utils/podcastVideoUtils.ts";

describe("podcastVideoUtils", () => {
    test("normalizes 3-digit and 6-digit hex colors for FFmpeg", () => {
        assert.equal(normalizeFfmpegHexColor("#38D9A9"), "0x38d9a9");
        assert.equal(normalizeFfmpegHexColor("#f0a"), "0xff00aa");
        assert.equal(normalizeFfmpegHexColor("not-a-color", "0xffffff"), "0xffffff");
    });

    test("computes even-dimension visualizer rects across 16:9, 9:16, and 1:1", () => {
        for (const preset of Object.values(ASPECT_PRESETS)) {
            const layout = computePodcastLayout(preset.width, preset.height, true, true);
            assert.equal(layout.visualizer.width % 2, 0);
            assert.equal(layout.visualizer.height % 2, 0);
            assert.ok(layout.visualizer.x >= 0);
            assert.ok(layout.visualizer.y + layout.visualizer.height <= preset.height);
        }
    });

    test("builds fast stillimage command when visualizer is none", () => {
        const cmd = buildPodcastVideoCommand({
            backgroundPath: "/input/input-0.png",
            audioPath: "/input/input-1.mp3",
            outputPath: "/out.mp4",
            hasCover: true,
            duration: 12.5,
            settings: {
                ...DEFAULT_PODCAST_SETTINGS,
                visualizer: "none",
            },
        });

        assert.ok(cmd.includes("stillimage"));
        assert.ok(cmd.includes("-t"));
        assert.ok(cmd.includes("12.5"));
        assert.ok(cmd.includes("-shortest"));
        assert.ok(!cmd.includes("-filter_complex"));
    });

    test("builds showwaves and showfreqs filter_complex commands with optional trim", () => {
        const wave = buildPodcastVideoCommand({
            backgroundPath: "/input/input-0.png",
            audioPath: "/input/input-1.mp3",
            outputPath: "/out.mp4",
            hasCover: true,
            settings: {
                ...DEFAULT_PODCAST_SETTINGS,
                visualizer: "waveform",
                accentColor: "#ff6b6b",
                trimStart: 5,
                trimEnd: 35,
            },
        });
        assert.ok(wave.includes("-ss"));
        assert.ok(wave.includes("30"));
        const fcIdx = wave.indexOf("-filter_complex");
        assert.ok(fcIdx > -1);
        assert.ok(wave[fcIdx + 1].includes("showwaves="));
        assert.ok(wave[fcIdx + 1].includes("0xff6b6b"));

        const bars = buildPodcastVideoCommand({
            backgroundPath: "/input/input-0.png",
            audioPath: "/input/input-1.wav",
            outputPath: "/out.mp4",
            hasCover: false,
            settings: {
                ...DEFAULT_PODCAST_SETTINGS,
                aspect: "9:16",
                visualizer: "bars",
            },
        });
        const fcBarsIdx = bars.indexOf("-filter_complex");
        assert.ok(fcBarsIdx > -1);
        assert.ok(bars[fcBarsIdx + 1].includes("aformat=channel_layouts=mono,showfreqs="));
        assert.ok(bars[fcBarsIdx + 1].includes("colorkey=0x000000"));
    });

    test("generates clean aspect-tagged MP4 filenames", () => {
        assert.equal(getPodcastVideoFileName("episode 12.mp3", "9:16"), "episode 12-9x16.mp4");
        assert.equal(getPodcastVideoFileName("   ", "1:1"), "podcast-1x1.mp4");
    });
});
