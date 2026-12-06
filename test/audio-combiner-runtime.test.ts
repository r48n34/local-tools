import assert from "node:assert/strict";
import { beforeEach, test, vi } from "vitest";
import type {
    AudioCombineCallbacks,
    AudioCombinePhase,
    AudioCombinerClip,
    AudioCombinerSettings,
} from "../src/types/audioCombiner.ts";
import { combineAudioClips } from "../src/utils/audioCombiner.ts";

type AnyFunction = (...args: any[]) => any;

const ffmpegMock = vi.hoisted(() => {
    const instances: any[] = [];
    const config: Record<string, AnyFunction> = {};

    function defaults(): Record<string, AnyFunction> {
        return {
            load: async () => {},
            createDir: async () => {},
            mount: async () => {},
            unmount: async () => {},
            deleteFile: async () => {},
            readFile: async () => new Uint8Array([1, 2, 3, 4, 5]),
            exec: async () => 0,
        };
    }

    Object.assign(config, defaults());

    class MockFFmpeg {
        readonly events = new Map<string, AnyFunction>();
        load = vi.fn((...args: any[]) => config.load(...args));
        createDir = vi.fn((...args: any[]) => config.createDir(...args));
        mount = vi.fn((...args: any[]) => config.mount(...args));
        unmount = vi.fn((...args: any[]) => config.unmount(...args));
        deleteFile = vi.fn((...args: any[]) => config.deleteFile(...args));
        readFile = vi.fn((...args: any[]) => config.readFile(...args));
        exec = vi.fn((...args: any[]) => config.exec(...args));
        terminate = vi.fn();

        on = vi.fn((event: string, handler: AnyFunction) => {
            this.events.set(event, handler);
        });

        off = vi.fn((event: string, handler: AnyFunction) => {
            if (this.events.get(event) === handler) {
                this.events.delete(event);
            }
        });

        constructor() {
            instances.push(this);
        }
    }

    return {
        FFFSType: { WORKERFS: "WORKERFS", MEMFS: "MEMFS", NODEFS: "NODEFS" },
        MockFFmpeg,
        config,
        instances,
        reset() {
            for (const key of Object.keys(config)) {
                delete config[key];
            }
            Object.assign(config, defaults());
            instances.length = 0;
        },
    };
});

vi.mock("@ffmpeg/ffmpeg", () => ({
    FFmpeg: ffmpegMock.MockFFmpeg,
    FFFSType: ffmpegMock.FFFSType,
}));

const signal = new AbortController().signal;

function makeClip(name: string, duration: number | null = 10): AudioCombinerClip {
    return {
        id: crypto.randomUUID(),
        file: new File(["audio-bytes"], name, { type: "audio/mpeg" }),
        name,
        objectUrl: `blob:${name}`,
        duration,
        trimStart: 0,
        trimEnd: duration,
    };
}

function makeSettings(overrides: Partial<AudioCombinerSettings> = {}): AudioCombinerSettings {
    return {
        formatId: "mp3",
        quality: "192",
        outputName: "my-podcast",
        transition: "gap",
        gapSeconds: 0,
        crossfadeSeconds: 1.5,
        sampleRate: 48000,
        channels: "stereo",
        ...overrides,
    };
}

function createCallbacks() {
    const phases: AudioCombinePhase[] = [];
    const progress: number[] = [];
    const details: string[] = [];
    const callbacks: AudioCombineCallbacks = {
        onPhase: (phase) => phases.push(phase),
        onProgress: (percent) => progress.push(percent),
        onDetail: (detail) => details.push(detail),
    };
    return { callbacks, phases, progress, details };
}

function emit(instance: any, event: string, payload: unknown) {
    const handler = instance.events.get(event);
    assert.ok(handler, `expected handler for ${event}`);
    handler(payload);
}

beforeEach(() => {
    ffmpegMock.reset();
});

test("rejects empty clip list before loading FFmpeg", async () => {
    const { callbacks } = createCallbacks();

    await assert.rejects(
        combineAudioClips([], makeSettings(), callbacks, signal),
        /Add at least one audio file/,
    );
    assert.equal(ffmpegMock.instances.length, 0);
});

test("probes each clip, combines them, and returns the merged audio blob", async () => {
    ffmpegMock.config.exec = vi.fn(async (args: string[]) => {
        const instance = ffmpegMock.instances.at(-1);
        if (args[0] === "-hide_banner") {
            const path = args[2];
            emit(instance, "log", { message: `Input #0, mp3, from '${path}':` });
            emit(instance, "log", {
                message:
                    path === "/combined.mp3"
                        ? "  Duration: 00:00:20.00, start: 0.000000, bitrate: 192 kb/s"
                        : "  Duration: 00:00:10.00, start: 0.000000, bitrate: 192 kb/s",
            });
            emit(instance, "log", {
                message: "  Stream #0:0: Audio: mp3, 48000 Hz, stereo, fltp, 192 kb/s",
            });
            return 1;
        }

        emit(instance, "progress", { progress: 0.5, time: 10_000_000 });
        emit(instance, "log", { message: "size= 480kB time=00:00:20.00 bitrate=192.0kbits/s" });
        return 0;
    });

    const { callbacks, phases, progress } = createCallbacks();
    const result = await combineAudioClips(
        [makeClip("intro.mp3", 10), makeClip("main.mp3", 10)],
        makeSettings(),
        callbacks,
        signal,
    );

    assert.deepEqual(phases, ["loading", "probing", "combining", "finishing"]);
    assert.equal(progress.at(-1), 100);
    assert.equal(result.fileName, "my-podcast.mp3");
    assert.equal(result.mimeType, "audio/mpeg");
    assert.equal(result.duration, 20);
    assert.equal(result.trackCount, 2);
    assert.equal(result.blob.size, 5);

    const instance = ffmpegMock.instances[0];
    assert.equal(instance.terminate.mock.calls.length, 1);
    assert.deepEqual(instance.deleteFile.mock.calls, [["/combined.mp3"]]);
});

test("fails cleanly when an input clip has no audio stream", async () => {
    ffmpegMock.config.exec = vi.fn(async (args: string[]) => {
        const instance = ffmpegMock.instances.at(-1);
        emit(instance, "log", { message: `Input #0, mp4, from '${args[2]}':` });
        emit(instance, "log", { message: "  Duration: 00:00:05.00, bitrate: 100 kb/s" });
        emit(instance, "log", { message: "  Stream #0:0: Video: h264, 1280x720, 30 fps" });
        return 1;
    });

    const { callbacks } = createCallbacks();
    await assert.rejects(
        combineAudioClips([makeClip("silent.mp4", 5)], makeSettings(), callbacks, signal),
        /"silent\.mp4" does not contain an audio track\./,
    );
    assert.equal(ffmpegMock.instances[0].terminate.mock.calls.length, 1);
});

test("reports FFmpeg merge failures and removes partial output", async () => {
    ffmpegMock.config.exec = vi.fn(async (args: string[]) => {
        const instance = ffmpegMock.instances.at(-1);
        if (args[0] === "-hide_banner") {
            emit(instance, "log", { message: `Input #0, mp3, from '${args[2]}':` });
            emit(instance, "log", { message: "  Duration: 00:00:05.00, bitrate: 128 kb/s" });
            emit(instance, "log", { message: "  Stream #0:0: Audio: mp3, 44100 Hz, stereo" });
            return 1;
        }
        emit(instance, "log", { message: "[filter] Error initializing filtergraph" });
        return 1;
    });

    const { callbacks } = createCallbacks();
    await assert.rejects(
        combineAudioClips(
            [makeClip("a.mp3", 5), makeClip("b.mp3", 5)],
            makeSettings(),
            callbacks,
            signal,
        ),
        /Error initializing filtergraph/,
    );
    assert.deepEqual(ffmpegMock.instances[0].deleteFile.mock.calls, [["/combined.mp3"]]);
});
