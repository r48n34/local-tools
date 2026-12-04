import assert from "node:assert/strict";
import test from "node:test";
import type { MediaContainer, MediaInfo } from "../src/types/media.ts";
import { canCopyToContainer, describeFfmpegFailure, parseMediaInfo } from "../src/utils/mediaProbe.ts";

const MP4_LOG = [
    "ffmpeg version 6.0 Copyright (c) 2000-2023 the FFmpeg developers",
    "Input #0, mov,mp4,m4a,3gp,3g2,mj2, from '/input/input-0.mp4':",
    "  Metadata:",
    "    major_brand     : isom",
    "  Duration: 00:00:10.05, start: 0.000000, bitrate: 2468 kb/s",
    "  Stream #0:0(und): Video: h264 (High) (avc1 / 0x31637661), yuv420p(tv, bt709, progressive), 1920x1080 [SAR 1:1 DAR 16:9], 2331 kb/s, 30 fps, 30 tbr, 15360 tbn (default)",
    "    Metadata:",
    "      handler_name    : VideoHandler",
    "  Stream #0:1(und): Audio: aac (LC) (mp4a / 0x6134706D), 48000 Hz, stereo, fltp, 128 kb/s (default)",
    "    Metadata:",
    "      handler_name    : SoundHandler",
    "  Stream #0:2(und): Subtitle: mov_text (tx3g / 0x67337874), 0 kb/s (default)",
].join("\n").split("\n");

const ROTATED_MKV_LOG = [
    "Input #0, matroska,webm, from '/input/input-0.mkv':",
    "  Metadata:",
    "    ENCODER         : Lavf60.16.100",
    "  Duration: 00:00:05.12, start: 0.000000, bitrate: 1200 kb/s",
    "  Stream #0:0: Video: hevc (Main 10), yuv420p10le(tv, bt709), 1080x1920, 25 fps, 25 tbr, 1k tbn",
    "    Metadata:",
    "      ENCODER         : Lavc60.31.102 libx265",
    "    Side data:",
    "      displaymatrix: rotation of -90.00 degrees",
    "  Stream #0:1: Audio: opus, 48000 Hz, stereo, fltp",
].join("\n").split("\n");

const WEBM_LOG = [
    "Input #0, matroska,webm, from '/input/input-0.webm':",
    "  Duration: 00:00:03.00, start: 0.000000, bitrate: 800 kb/s",
    "  Stream #0:0: Video: vp9 (Profile 0), yuv420p(tv), 1280x720, 30 fps, 30 tbr, 1k tbn",
    "  Stream #0:1: Audio: opus, 48000 Hz, stereo, fltp",
].join("\n").split("\n");

const AUDIO_ONLY_LOG = [
    "Input #0, mp3, from '/input/input-0.mp3':",
    "  Duration: 00:01:30.24, start: 0.000000, bitrate: 192 kb/s",
    "  Stream #0:0: Audio: mp3, 44100 Hz, mono, fltp, 192 kb/s",
].join("\n").split("\n");

function info(overrides: Partial<MediaInfo> = {}): MediaInfo {
    return {
        container: "mp4",
        duration: 10,
        bitrateKbps: 1000,
        rotation: 0,
        video: {
            index: 0,
            kind: "video",
            codec: "h264",
            width: 1920,
            height: 1080,
            fps: 30,
            sampleRate: null,
            channels: null,
        },
        audio: {
            index: 1,
            kind: "audio",
            codec: "aac",
            width: null,
            height: null,
            fps: null,
            sampleRate: 48000,
            channels: 2,
        },
        ...overrides,
    };
}

test("parses an MP4 with video, audio, and subtitle streams", () => {
    const parsed = parseMediaInfo(MP4_LOG);

    assert.equal(parsed.container, "mov,mp4,m4a,3gp,3g2,mj2");
    assert.equal(parsed.duration, 10.05);
    assert.equal(parsed.bitrateKbps, 2468);
    assert.equal(parsed.rotation, 0);
    assert.equal(parsed.video?.codec, "h264");
    assert.equal(parsed.video?.width, 1920);
    assert.equal(parsed.video?.height, 1080);
    assert.equal(parsed.video?.fps, 30);
    assert.equal(parsed.audio?.codec, "aac");
    assert.equal(parsed.audio?.sampleRate, 48000);
    assert.equal(parsed.audio?.channels, 2);
});

test("parses rotation metadata and portrait dimensions", () => {
    const parsed = parseMediaInfo(ROTATED_MKV_LOG);

    assert.equal(parsed.container, "matroska,webm");
    assert.equal(parsed.duration, 5.12);
    assert.equal(parsed.rotation, 90);
    assert.equal(parsed.video?.codec, "hevc");
    assert.equal(parsed.video?.width, 1080);
    assert.equal(parsed.video?.height, 1920);
    assert.equal(parsed.audio?.codec, "opus");
});

test("parses WebM and detects the first streams", () => {
    const parsed = parseMediaInfo(WEBM_LOG);

    assert.equal(parsed.video?.codec, "vp9");
    assert.equal(parsed.video?.width, 1280);
    assert.equal(parsed.audio?.codec, "opus");
    assert.equal(parsed.duration, 3);
});

test("keeps audio-only files without a video stream", () => {
    const parsed = parseMediaInfo(AUDIO_ONLY_LOG);

    assert.equal(parsed.container, "mp3");
    assert.equal(parsed.video, null);
    assert.equal(parsed.audio?.channels, 1);
    assert.equal(parsed.duration, 90.24);
});

test("ignores missing duration and empty logs", () => {
    const parsed = parseMediaInfo([
        "Input #0, matroska,webm, from '/input/input-0.mkv':",
        "  Duration: N/A, start: 0.000000, bitrate: N/A",
        "  Stream #0:0: Video: vp9, yuv420p, 640x360, 25 fps",
    ]);

    assert.equal(parsed.duration, null);
    assert.equal(parsed.bitrateKbps, null);
    assert.equal(parsed.video?.codec, "vp9");

    const empty = parseMediaInfo([]);
    assert.equal(empty.container, null);
    assert.equal(empty.video, null);
    assert.equal(empty.audio, null);
});

test("allows copying only when container codecs are compatible", () => {
    assert.equal(canCopyToContainer(info(), "mp4").ok, true);
    assert.equal(canCopyToContainer(info(), "mkv").ok, true);

    const h264IntoWebm = canCopyToContainer(info(), "webm");
    assert.equal(h264IntoWebm.ok, false);
    assert.match(h264IntoWebm.reason ?? "", /H\.264 video cannot be copied into WEBM/);

    const vp9 = info({
        video: {
            index: 0,
            kind: "video",
            codec: "vp9",
            width: 1280,
            height: 720,
            fps: 30,
            sampleRate: null,
            channels: null,
        },
        audio: {
            index: 1,
            kind: "audio",
            codec: "opus",
            width: null,
            height: null,
            fps: null,
            sampleRate: 48000,
            channels: 2,
        },
    });
    assert.equal(canCopyToContainer(vp9, "webm").ok, true);

    const aacIntoWebm = canCopyToContainer({ ...vp9, audio: info().audio }, "webm");
    assert.equal(aacIntoWebm.ok, false);
    assert.match(aacIntoWebm.reason ?? "", /AAC audio cannot be copied into WEBM/);

    const noVideo = canCopyToContainer(info({ video: null }), "mp4");
    assert.equal(noVideo.ok, false);
    assert.match(noVideo.reason ?? "", /no video stream/);
});

test("accepts every container for MKV and ignores audio for silent videos", () => {
    const silent = info({ audio: null });
    const containers: MediaContainer[] = ["mp4", "mov", "mkv", "webm"];

    for (const container of containers) {
        assert.equal(canCopyToContainer({ ...silent, video: { ...silent.video!, codec: "h264" } }, "mkv").ok, true);
    }
    assert.equal(canCopyToContainer(silent, "mp4").ok, true);
    assert.equal(canCopyToContainer(silent, "webm").ok, false);
});

test("extracts the most useful ffmpeg error line", () => {
    assert.equal(describeFfmpegFailure([]), null);
    assert.equal(describeFfmpegFailure(["frame= 10 fps=0.0", "size= 1kB"]), null);
    assert.equal(
        describeFfmpegFailure([
            "Stream mapping:",
            "[out#0/mp4 @ 0x123] Error opening output /out.mp4: No such file or directory",
            "Conversion failed!",
        ]),
        "Error opening output /out.mp4: No such file or directory",
    );
    assert.equal(
        describeFfmpegFailure(["Error while opening encoder for output stream #0:0"]),
        "Error while opening encoder for output stream #0:0",
    );
});
