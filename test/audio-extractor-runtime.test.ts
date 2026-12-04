import assert from "node:assert/strict";
import { beforeEach, test, vi } from "vitest";
import type {
    AudioExtractCallbacks,
    AudioExtractPhase,
    AudioExtractionResult,
    AudioFormatId,
} from "../src/types/audioExtractor.ts";
import { buildAudioExtractCommand } from "../src/utils/audioExtractorUtils.ts";
import { extractAudio } from "../src/utils/audioExtractor.ts";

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
            readFile: async () => new Uint8Array([1, 2, 3, 4]),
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

vi.mock("@ffmpeg/util", () => ({
    fetchFile: vi.fn(),
    toBlobURL: vi.fn(),
    downloadWithProgress: vi.fn(),
}));

const signal = new AbortController().signal;

function createFile(name = "Song.mp4", type = "video/mp4") {
    return new File(["media-bytes"], name, { type });
}

function createCallbacks() {
    const phases: AudioExtractPhase[] = [];
    const fileStarts: number[] = [];
    const fileResults: Array<{ index: number; result: AudioExtractionResult }> = [];
    const progress: number[] = [];
    const callbacks: AudioExtractCallbacks = {
        onPhase: (phase) => {
            phases.push(phase);
        },
        onFileStart: (index) => {
            fileStarts.push(index);
        },
        onProgress: (value) => {
            progress.push(value);
        },
        onFileResult: (index, result) => {
            fileResults.push({ index, result });
        },
    };
    return { callbacks, phases, fileStarts, fileResults, progress };
}

function onlyInstance() {
    const [instance] = ffmpegMock.instances;
    assert.ok(instance, "expected the extractor to construct one FFmpeg instance");
    return instance;
}

function emitEvent(instance: any, event: string, payload?: unknown) {
    const handler = instance.events.get(event);
    assert.ok(handler, `expected a registered ${event} handler`);
    handler(
        event === "log" && typeof payload === "string"
            ? { type: "stderr", message: payload }
            : payload,
    );
}

function assertDone(result: AudioExtractionResult) {
    assert.equal(result.status, "done");
    if (result.status !== "done") {
        throw new Error("expected a successful extraction");
    }
    return result;
}

function assertError(result: AudioExtractionResult, message: RegExp | string) {
    assert.equal(result.status, "error");
    if (result.status !== "error") {
        throw new Error("expected a failed extraction");
    }
    if (typeof message === "string") {
        assert.equal(result.message, message);
    } else {
        assert.match(result.message, message);
    }
    return result;
}

beforeEach(() => {
    ffmpegMock.reset();
});

test("returns an empty result list without creating an engine", async () => {
    const { callbacks, phases } = createCallbacks();

    const results = await extractAudio([], "mp3", "192", callbacks, signal);

    assert.deepEqual(results, []);
    assert.deepEqual(phases, []);
    assert.equal(ffmpegMock.instances.length, 0);
});

test("rejects unsupported formats and qualities before loading the engine", async () => {
    const { callbacks } = createCallbacks();

    await assert.rejects(
        extractAudio([createFile()], "mp3", "999" as never, callbacks, signal),
        /Unsupported .* quality: 999/,
    );
    await assert.rejects(
        extractAudio([createFile()], "aac" as AudioFormatId, "192" as never, callbacks, signal),
        /Unknown audio format: aac/,
    );

    assert.equal(ffmpegMock.instances.length, 0);
});

test("probes the source, converts it, and reports a finished MP3", async () => {
    ffmpegMock.config.exec = vi.fn(async (args: string[]) => {
        const instance = ffmpegMock.instances.at(-1);
        if (args.includes("pcm_s16le")) {
            emitEvent(
                instance,
                "log",
                "  Duration: 00:00:12.50, start: 0.000000, bitrate: 143 kb/s",
            );
            return 0;
        }
        emitEvent(instance, "progress", { progress: 0.42 });
        emitEvent(instance, "progress", { progress: 2 });
        emitEvent(instance, "progress", { progress: Number.NaN });
        return 0;
    });
    ffmpegMock.config.readFile = vi.fn(async () => new Uint8Array([9, 8, 7, 6]));
    const controller = new AbortController();
    const { callbacks, phases, fileStarts, fileResults, progress } = createCallbacks();

    const results = await extractAudio(
        [createFile("Movie.MP4")],
        "mp3",
        "192",
        callbacks,
        controller.signal,
    );

    assert.deepEqual(phases, ["loading", "preparing", "converting"]);
    assert.deepEqual(fileStarts, [0]);
    assert.equal(fileResults.length, 1);
    assert.equal(fileResults[0].index, 0);
    assert.deepEqual(progress, [0, 0.42, 1, 0, 1], "progress is clamped to 0..1 and finishes at 1");

    const result = assertDone(results[0]);
    assert.equal(result.sourceName, "Movie.MP4");
    assert.equal(result.fileName, "Movie.mp3");
    assert.equal(result.mimeType, "audio/mpeg");
    assert.equal(result.duration, 12.5);
    assert.ok(result.blob instanceof Blob);
    assert.equal(result.blob.type, "audio/mpeg");
    assert.equal(result.blob.size, 4);

    const instance = onlyInstance();
    const loadArgs = instance.load.mock.calls[0];
    assert.equal((loadArgs[0] as { coreURL: string }).coreURL, "/ffmpeg/ffmpeg-core.js");
    assert.equal((loadArgs[0] as { wasmURL: string }).wasmURL, "/ffmpeg/ffmpeg-core.wasm");
    assert.equal(loadArgs[1].signal, controller.signal);

    assert.deepEqual(instance.createDir.mock.calls, [["/input"]]);
    const mountArgs = instance.mount.mock.calls[0];
    assert.equal(mountArgs[0], "WORKERFS");
    const mountedFiles = (mountArgs[1] as { files: File[] }).files;
    assert.deepEqual(
        mountedFiles.map((file) => file.name),
        ["input-0.mp4"],
        "mounted names are lower-cased to match the probed path",
    );
    assert.equal(mountArgs[2], "/input");

    assert.deepEqual(instance.exec.mock.calls[0][0], [
        "-i",
        "/input/input-0.mp4",
        "-map",
        "0:a:0",
        "-t",
        "0.1",
        "-c:a",
        "pcm_s16le",
        "-f",
        "null",
        "-",
    ]);
    assert.equal(instance.exec.mock.calls[0][1], -1);
    assert.equal(instance.exec.mock.calls[0][2].signal, controller.signal);

    assert.deepEqual(
        instance.exec.mock.calls[1][0],
        buildAudioExtractCommand({
            formatId: "mp3",
            quality: "192" as never,
            inputPath: "/input/input-0.mp4",
            outputPath: "/output-0.mp3",
        }),
    );

    assert.deepEqual(instance.readFile.mock.calls, [["/output-0.mp3"]]);
    assert.deepEqual(instance.deleteFile.mock.calls, [["/output-0.mp3"]]);
    assert.deepEqual(instance.unmount.mock.calls, [["/input"]]);
    assert.equal(instance.terminate.mock.calls.length, 1);

    const logHandler = instance.on.mock.calls.find((call: unknown[]) => call[0] === "log")?.[1];
    const progressHandler = instance.on.mock.calls.find(
        (call: unknown[]) => call[0] === "progress",
    )?.[1];
    assert.ok(logHandler);
    assert.ok(progressHandler);
    assert.equal(
        instance.off.mock.calls.find((call: unknown[]) => call[0] === "log")?.[1],
        logHandler,
    );
    assert.equal(
        instance.off.mock.calls.find((call: unknown[]) => call[0] === "progress")?.[1],
        progressHandler,
    );

    controller.abort();
    assert.equal(instance.terminate.mock.calls.length, 1, "the abort listener was removed");
});

test("reports a missing audio track when the probe finds no audio stream", async () => {
    ffmpegMock.config.exec = vi.fn(async () => {
        const instance = ffmpegMock.instances.at(-1);
        emitEvent(instance, "log", "Output file #0 does not contain any stream");
        return 1;
    });
    const { callbacks, phases, fileResults } = createCallbacks();

    const results = await extractAudio([createFile()], "mp3", "192", callbacks, signal);

    assert.deepEqual(phases, ["loading", "preparing", "converting"]);
    assertError(results[0], "This file has no audio track.");
    assert.equal(fileResults.length, 1);
    assert.equal(onlyInstance().exec.mock.calls.length, 1, "conversion never runs");
});

test("reports a generic analysis failure when the probe fails for another reason", async () => {
    ffmpegMock.config.exec = vi.fn(async () => 1);
    const { callbacks } = createCallbacks();

    const results = await extractAudio([createFile()], "mp3", "192", callbacks, signal);

    assertError(results[0], "This file could not be analyzed by the local media engine.");
    assert.equal(onlyInstance().exec.mock.calls.length, 1);
});

test("reports an FFmpeg conversion failure and removes the partial output", async () => {
    ffmpegMock.config.exec = vi.fn(async (args: string[]) => {
        const instance = ffmpegMock.instances.at(-1);
        if (args.includes("pcm_s16le")) {
            emitEvent(
                instance,
                "log",
                "  Duration: 00:00:05.00, start: 0.000000, bitrate: 10 kb/s",
            );
            return 0;
        }
        return 1;
    });
    const { callbacks } = createCallbacks();

    const results = await extractAudio([createFile()], "mp3", "192", callbacks, signal);

    assertError(results[0], "FFmpeg could not extract audio from this file.");
    const instance = onlyInstance();
    assert.deepEqual(instance.deleteFile.mock.calls.at(-1), ["/output-0.mp3"]);
    assert.deepEqual(instance.unmount.mock.calls, [["/input"]]);
    assert.equal(instance.terminate.mock.calls.length, 1);
});

test("reports an unreadable output when reading the converted file fails", async () => {
    ffmpegMock.config.exec = vi.fn(async (args: string[]) => {
        if (!args.includes("pcm_s16le")) {
            return 0;
        }
        emitEvent(
            ffmpegMock.instances.at(-1),
            "log",
            "  Duration: 00:00:05.00, start: 0.000000, bitrate: 10 kb/s",
        );
        return 0;
    });
    ffmpegMock.config.readFile = vi.fn(async () => {
        throw new Error("read failed");
    });
    const { callbacks } = createCallbacks();

    const results = await extractAudio([createFile()], "mp3", "192", callbacks, signal);

    assertError(results[0], "FFmpeg could not read the extracted audio.");
});

test("reports an empty output when the converted payload has no bytes", async () => {
    ffmpegMock.config.exec = vi.fn(async (args: string[]) => {
        if (!args.includes("pcm_s16le")) {
            return 0;
        }
        emitEvent(
            ffmpegMock.instances.at(-1),
            "log",
            "  Duration: 00:00:05.00, start: 0.000000, bitrate: 10 kb/s",
        );
        return 0;
    });
    ffmpegMock.config.readFile = vi.fn(async () => new Uint8Array(0));
    const { callbacks } = createCallbacks();

    const results = await extractAudio([createFile()], "mp3", "192", callbacks, signal);

    assertError(results[0], "FFmpeg returned an empty audio file.");
    assert.equal(onlyInstance().readFile.mock.calls.length, 1);
});

test("rejects files at or above the 2 GB browser limit without probing them", async () => {
    const file = createFile();
    Object.defineProperty(file, "size", {
        configurable: true,
        value: 2 * 1024 ** 3 - 1,
    });
    const { callbacks, progress } = createCallbacks();

    const results = await extractAudio([file], "mp3", "192", callbacks, signal);

    assertError(results[0], /2 GB limit/);
    const instance = onlyInstance();
    assert.equal(instance.exec.mock.calls.length, 0);
    assert.equal(instance.readFile.mock.calls.length, 0);
    assert.equal(progress.at(-1), 1, "the skipped file still finishes its progress bar");
});

test("aborts during probing and tears the engine down", async () => {
    const controller = new AbortController();
    ffmpegMock.config.exec = vi.fn(async () => {
        controller.abort();
        throw new Error("ffmpeg terminated");
    });
    const { callbacks, phases } = createCallbacks();

    await assert.rejects(
        extractAudio([createFile()], "mp3", "192", callbacks, controller.signal),
        (error) => (error as DOMException).name === "AbortError",
    );

    assert.deepEqual(phases, ["loading", "preparing", "converting"]);
    const instance = onlyInstance();
    assert.equal(instance.terminate.mock.calls.length, 1);
    assert.deepEqual(instance.unmount.mock.calls, [], "the aborted run is not unmounted");
    assert.deepEqual(instance.deleteFile.mock.calls, []);
});

test("continues through a multi-file batch and reports each file separately", async () => {
    ffmpegMock.config.exec = vi.fn(async (args: string[]) => {
        const instance = ffmpegMock.instances.at(-1);
        if (!args.includes("pcm_s16le")) {
            return 0;
        }
        if (args.includes("/input/input-0.mp4")) {
            emitEvent(
                instance,
                "log",
                "  Duration: 00:00:03.20, start: 0.000000, bitrate: 12 kb/s",
            );
            return 0;
        }
        emitEvent(instance, "log", "Output file #0 does not contain any stream");
        return 1;
    });
    ffmpegMock.config.readFile = vi.fn(async () => new Uint8Array([5]));
    const { callbacks, fileStarts, fileResults } = createCallbacks();

    const results = await extractAudio(
        [createFile("First.mp4"), createFile("Second.wav", "audio/wav")],
        "wav",
        "" as never,
        callbacks,
        signal,
    );

    assert.equal(results.length, 2);
    const first = assertDone(results[0]);
    assert.equal(first.duration, 3.2);
    assertError(results[1], "This file has no audio track.");
    assert.deepEqual(fileStarts, [0, 1]);
    assert.deepEqual(
        fileResults.map((entry) => entry.index),
        [0, 1],
    );

    const instance = onlyInstance();
    assert.equal(instance.exec.mock.calls.length, 3, "one probe per file, one conversion");
    const mountedFiles = (instance.mount.mock.calls[0][1] as { files: File[] }).files;
    assert.deepEqual(
        mountedFiles.map((file) => file.name),
        ["input-0.mp4", "input-1.wav"],
    );
    assert.ok(
        (instance.exec.mock.calls[2][0] as string[]).includes("/input/input-1.wav"),
        "the second file is probed with its mounted name",
    );
});
