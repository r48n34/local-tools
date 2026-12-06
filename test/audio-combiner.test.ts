import assert from "node:assert/strict";
import { test } from "vitest";
import type { AudioCombineInputClip, AudioCombinerSettings } from "../src/types/audioCombiner.ts";
import {
    buildAudioCombineCommand,
    clampCrossfadeDuration,
    clampGapSeconds,
    estimateCombinedDuration,
    getCombinedAudioFileName,
    getEffectiveClipDuration,
    isClipTrimmed,
} from "../src/utils/audioCombinerUtils.ts";

function baseSettings(overrides: Partial<AudioCombinerSettings> = {}): AudioCombinerSettings {
    return {
        formatId: "mp3",
        quality: "192",
        outputName: "combined-audio",
        transition: "gap",
        gapSeconds: 0,
        crossfadeSeconds: 1.5,
        sampleRate: 48000,
        channels: "stereo",
        ...overrides,
    };
}

function clip(overrides: Partial<AudioCombineInputClip> = {}): AudioCombineInputClip {
    return {
        inputPath: "/input/input-0.mp3",
        duration: 10,
        trimStart: 0,
        trimEnd: 10,
        ...overrides,
    };
}

test("getCombinedAudioFileName sanitizes characters and prevents duplicate extensions", () => {
    assert.equal(getCombinedAudioFileName("my mix", "mp3"), "my mix.mp3");
    assert.equal(getCombinedAudioFileName("my mix.mp3", "mp3"), "my mix.mp3");
    assert.equal(getCombinedAudioFileName("  a/b:c*d?  ", "wav"), "a_b_c_d_.wav");
    assert.equal(getCombinedAudioFileName("   ", "flac"), "combined-audio.flac");
    assert.equal(getCombinedAudioFileName("podcast...", ".ogg"), "podcast.ogg");
});

test("clampGapSeconds and clampCrossfadeDuration enforce safe bounds", () => {
    assert.equal(clampGapSeconds(-2), 0);
    assert.equal(clampGapSeconds(Number.NaN), 0);
    assert.equal(clampGapSeconds(1.256), 1.26);
    assert.equal(clampGapSeconds(99), 10);

    assert.equal(clampCrossfadeDuration(2, [10, 10]), 2);
    assert.equal(clampCrossfadeDuration(4, [4, 10]), 1.8);
    assert.equal(clampCrossfadeDuration(2, [0.3, 10]), 0);
    assert.equal(clampCrossfadeDuration(2, [10]), 0);
});

test("getEffectiveClipDuration and isClipTrimmed handle full and trimmed ranges", () => {
    const full = clip({ duration: 12, trimStart: 0, trimEnd: 12 });
    assert.equal(getEffectiveClipDuration(full), 12);
    assert.equal(isClipTrimmed(full), false);

    const trimmed = clip({ duration: 12, trimStart: 2, trimEnd: 8 });
    assert.equal(getEffectiveClipDuration(trimmed), 6);
    assert.equal(isClipTrimmed(trimmed), true);

    const unknown = clip({ duration: null, trimStart: 0, trimEnd: null });
    assert.equal(getEffectiveClipDuration(unknown), null);
    assert.equal(isClipTrimmed(unknown), false);
});

test("estimateCombinedDuration accounts for gaps, crossfades, and unknown durations", () => {
    const clips = [
        clip({ duration: 10, trimStart: 0, trimEnd: 10 }),
        clip({ duration: 8, trimStart: 1, trimEnd: 7 }),
        clip({ duration: 6, trimStart: 0, trimEnd: 6 }),
    ];

    assert.equal(
        estimateCombinedDuration(clips, baseSettings({ transition: "gap", gapSeconds: 0 })),
        22,
    );
    assert.equal(
        estimateCombinedDuration(clips, baseSettings({ transition: "gap", gapSeconds: 1.5 })),
        25,
    );
    assert.equal(
        estimateCombinedDuration(
            clips,
            baseSettings({ transition: "crossfade", crossfadeSeconds: 2 }),
        ),
        18,
    );
    assert.equal(
        estimateCombinedDuration(
            [
                clip({ duration: 10, trimStart: 0, trimEnd: 10 }),
                clip({ duration: null, trimEnd: null }),
            ],
            baseSettings(),
        ),
        null,
    );
});

test("buildAudioCombineCommand creates a seamless concat graph for multiple clips", () => {
    const args = buildAudioCombineCommand(
        [
            clip({ inputPath: "/input/input-0.mp3", duration: 10, trimStart: 0, trimEnd: 10 }),
            clip({ inputPath: "/input/input-1.wav", duration: 12, trimStart: 1.5, trimEnd: 9.5 }),
        ],
        baseSettings({ formatId: "mp3", quality: "256", sampleRate: 44100, channels: "stereo" }),
        "/combined.mp3",
    );

    assert.deepEqual(args.slice(0, 4), ["-i", "/input/input-0.mp3", "-i", "/input/input-1.wav"]);
    const filterIndex = args.indexOf("-filter_complex");
    assert.ok(filterIndex >= 0);
    const filterGraph = args[filterIndex + 1];

    assert.match(
        filterGraph,
        /\[0:a:0\]asetpts=PTS-STARTPTS,aresample=44100,aformat=sample_fmts=fltp:sample_rates=44100:channel_layouts=stereo\[a0\]/,
    );
    assert.match(
        filterGraph,
        /\[1:a:0\]atrim=start=1\.5:end=9\.5,asetpts=PTS-STARTPTS,aresample=44100,aformat=sample_fmts=fltp:sample_rates=44100:channel_layouts=stereo\[a1\]/,
    );
    assert.match(filterGraph, /\[a0\]\[a1\]concat=n=2:v=0:a=1\[aout\]$/);
    assert.ok(args.includes("libmp3lame"));
    assert.ok(args.includes("256k"));
    assert.equal(args.at(-1), "/combined.mp3");
});

test("buildAudioCombineCommand appends apad silence only between non-final clips when gap > 0", () => {
    const args = buildAudioCombineCommand(
        [
            clip({ inputPath: "/input/input-0.mp3" }),
            clip({ inputPath: "/input/input-1.mp3" }),
            clip({ inputPath: "/input/input-2.mp3" }),
        ],
        baseSettings({ transition: "gap", gapSeconds: 1.5, formatId: "wav", quality: "" }),
        "/combined.wav",
    );

    const filterGraph = args[args.indexOf("-filter_complex") + 1];
    assert.match(filterGraph, /apad=pad_dur=1\.5\[a0\]/);
    assert.match(filterGraph, /apad=pad_dur=1\.5\[a1\]/);
    assert.doesNotMatch(filterGraph, /apad=pad_dur=1\.5\[a2\]/);
    assert.match(filterGraph, /\[a0\]\[a1\]\[a2\]concat=n=3:v=0:a=1\[aout\]$/);
    assert.ok(args.includes("pcm_s16le"));
});

test("buildAudioCombineCommand chains acrossfade filters when transition is crossfade", () => {
    const args = buildAudioCombineCommand(
        [
            clip({ inputPath: "/input/input-0.mp3", duration: 10, trimEnd: 10 }),
            clip({ inputPath: "/input/input-1.mp3", duration: 10, trimEnd: 10 }),
            clip({ inputPath: "/input/input-2.mp3", duration: 10, trimEnd: 10 }),
        ],
        baseSettings({
            transition: "crossfade",
            crossfadeSeconds: 2,
            formatId: "m4a",
            quality: "192",
            channels: "mono",
        }),
        "/combined.m4a",
    );

    const filterGraph = args[args.indexOf("-filter_complex") + 1];
    assert.match(filterGraph, /\[a0\]\[a1\]acrossfade=d=2:c1=tri:c2=tri\[cf1\]/);
    assert.match(filterGraph, /\[cf1\]\[a2\]acrossfade=d=2:c1=tri:c2=tri\[aout\]/);
    assert.match(filterGraph, /channel_layouts=mono/);
    assert.ok(args.includes("aac"));
    assert.ok(args.includes("+faststart"));
});

test("buildAudioCombineCommand supports single clip and all output codecs", () => {
    const oggArgs = buildAudioCombineCommand(
        [clip({ inputPath: "/input/input-0.wav" })],
        baseSettings({ formatId: "ogg", quality: "5" }),
        "/combined.ogg",
    );
    const oggFilter = oggArgs[oggArgs.indexOf("-filter_complex") + 1];
    assert.doesNotMatch(oggFilter, /concat=/);
    assert.match(oggFilter, /\[aout\]$/);
    assert.ok(oggArgs.includes("libvorbis"));

    const flacArgs = buildAudioCombineCommand(
        [clip({ inputPath: "/input/input-0.wav" })],
        baseSettings({ formatId: "flac", quality: "8" }),
        "/combined.flac",
    );
    assert.ok(flacArgs.includes("flac"));
    assert.ok(flacArgs.includes("8"));
});

test("buildAudioCombineCommand validates inputs and rejects invalid configurations", () => {
    assert.throws(
        () => buildAudioCombineCommand([], baseSettings(), "/combined.mp3"),
        /At least one audio clip/,
    );
    assert.throws(
        () =>
            buildAudioCombineCommand(
                [clip()],
                baseSettings({ formatId: "mp3", quality: "999" }),
                "/combined.mp3",
            ),
        /Unsupported MP3 quality/,
    );
    assert.throws(
        () =>
            buildAudioCombineCommand(
                [clip({ trimStart: 5, trimEnd: 5.05 })],
                baseSettings(),
                "/combined.mp3",
            ),
        /at least 0\.1 seconds/,
    );

    // Untrimmed very short clips (< 0.1s) should still combine cleanly
    const shortArgs = buildAudioCombineCommand(
        [clip({ inputPath: "/input/sfx.wav", duration: 0.05, trimStart: 0, trimEnd: 0.05 })],
        baseSettings(),
        "/combined.mp3",
    );
    assert.ok(shortArgs.includes("/input/sfx.wav"));
});
