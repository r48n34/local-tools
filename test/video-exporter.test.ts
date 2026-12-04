import assert from "node:assert/strict";
import { beforeEach, test, vi } from "vitest";
import type {
    VideoClip,
    VideoExportPhase,
    VideoExportProgress,
    VideoExportSettings,
} from "../src/types/videoEditor.ts";
import { buildVideoExportCommand } from "../src/utils/videoEditorUtils.ts";
import { exportVideo } from "../src/utils/videoExporter.ts";

type AnyFunction = (...args: any[]) => any;

const ffmpegMock = vi.hoisted(() => {
    const instances: any[] = [];
    const config: Record<string, AnyFunction> = {};

    function defaults(): Record<string, AnyFunction> {
        return {
            load: async () => {},
            ffprobe: async () => 0,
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
        ffprobe = vi.fn((...args: any[]) => config.ffprobe(...args));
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

const settings: VideoExportSettings = { width: 1280, height: 720, label: "720p" };

function createClip(overrides: Partial<VideoClip> = {}): VideoClip {
    return {
        id: "clip-0",
        file: new File(["video-bytes"], "movie.mp4", { type: "video/mp4" }),
        name: "movie.mp4",
        objectUrl: "blob:clip-0",
        thumbnailUrl: "",
        duration: 5,
        trimStart: 1,
        trimEnd: 4,
        rotation: 0,
        muted: false,
        width: 1280,
        height: 720,
        ...overrides,
    };
}

function createPhaseRecorder() {
    const phases: VideoExportPhase[] = [];
    return {
        phases,
        onPhase: (phase: VideoExportPhase) => {
            phases.push(phase);
        },
    };
}

function onlyInstance() {
    const [instance] = ffmpegMock.instances;
    assert.ok(instance, "expected the exporter to construct one FFmpeg instance");
    return instance;
}

beforeEach(() => {
    ffmpegMock.reset();
});

test("rejects an empty timeline after loading the engine, then cleans up", async () => {
    const controller = new AbortController();
    const { phases, onPhase } = createPhaseRecorder();

    await assert.rejects(
        exportVideo([], settings, onPhase, controller.signal),
        /At least one video clip is required/,
    );

    const instance = onlyInstance();
    assert.deepEqual(phases, ["loading", "preparing", "encoding"]);
    assert.equal(instance.load.mock.calls.length, 1);
    assert.equal(
        (instance.load.mock.calls[0][0] as { coreURL: string }).coreURL,
        "/ffmpeg/ffmpeg-core.js",
    );
    assert.equal(
        (instance.load.mock.calls[0][0] as { wasmURL: string }).wasmURL,
        "/ffmpeg/ffmpeg-core.wasm",
    );
    assert.deepEqual(instance.createDir.mock.calls, [["/input"]]);
    assert.equal(instance.mount.mock.calls[0][0], "WORKERFS");
    assert.equal(instance.exec.mock.calls.length, 0, "encoding never starts");
    assert.deepEqual(instance.unmount.mock.calls, [["/input"]]);
    assert.deepEqual(instance.deleteFile.mock.calls, [["/output.mp4"]]);
    assert.equal(instance.terminate.mock.calls.length, 1);
});

test("probes clips, encodes the timeline, and returns an MP4 blob", async () => {
    ffmpegMock.config.ffprobe = vi.fn(async () => 0);
    ffmpegMock.config.readFile = vi.fn(async (path: string) =>
        path === "/probe-0.json"
            ? JSON.stringify({ streams: [{ codec_type: "audio" }] })
            : new Uint8Array([1, 2, 3, 4]),
    );
    const controller = new AbortController();
    const { phases, onPhase } = createPhaseRecorder();

    const blob = await exportVideo([createClip()], settings, onPhase, controller.signal);

    assert.ok(blob instanceof Blob);
    assert.equal(blob.type, "video/mp4");
    assert.equal(blob.size, 4);
    assert.deepEqual(phases, ["loading", "preparing", "encoding", "finishing"]);

    const instance = onlyInstance();
    assert.equal(instance.load.mock.calls[0][1].signal, controller.signal);
    assert.deepEqual(
        instance.on.mock.calls,
        [],
        "no progress listener is attached without a progress callback",
    );

    const mountArgs = instance.mount.mock.calls[0];
    assert.equal(mountArgs[0], "WORKERFS");
    const mountedFiles = (mountArgs[1] as { files: File[] }).files;
    assert.deepEqual(
        mountedFiles.map((file) => file.name),
        ["clip-0.mp4"],
    );
    assert.equal(mountedFiles[0].type, "video/mp4");
    assert.equal(mountArgs[2], "/input");

    const probeArgs = instance.ffprobe.mock.calls[0];
    assert.deepEqual(probeArgs[0], [
        "-v",
        "error",
        "-select_streams",
        "a",
        "-show_entries",
        "stream=codec_type",
        "-of",
        "json",
        "/input/clip-0.mp4",
        "-o",
        "/probe-0.json",
    ]);
    assert.equal(probeArgs[1], -1);
    assert.equal(probeArgs[2].signal, controller.signal);
    assert.deepEqual(instance.readFile.mock.calls[0], ["/probe-0.json", "utf8"]);
    assert.deepEqual(instance.deleteFile.mock.calls[0], ["/probe-0.json"]);

    const expectedClips = [
        {
            inputPath: "/input/clip-0.mp4",
            duration: 5,
            trimStart: 1,
            trimEnd: 4,
            rotation: 0 as const,
            muted: false,
            hasAudio: true,
        },
    ];
    assert.deepEqual(
        instance.exec.mock.calls[0][0],
        buildVideoExportCommand(expectedClips, settings, "/output.mp4"),
    );
    assert.equal(instance.exec.mock.calls[0][1], -1);
    assert.equal(instance.exec.mock.calls[0][2].signal, controller.signal);

    assert.deepEqual(instance.deleteFile.mock.calls.at(-1), ["/output.mp4"]);
    assert.deepEqual(instance.unmount.mock.calls, [["/input"]]);
    assert.equal(instance.terminate.mock.calls.length, 1);

    controller.abort();
    assert.equal(
        instance.terminate.mock.calls.length,
        1,
        "the abort listener is removed after a successful export",
    );
});

test("reports clip preparation, encoder progress, and completion", async () => {
    ffmpegMock.config.ffprobe = vi.fn(async () => 1);
    ffmpegMock.config.exec = vi.fn(async () => {
        const [instance] = ffmpegMock.instances;
        // ffmpeg.wasm: 2.5 s of a 5 s timeline, then a fallback event with no time.
        instance?.events.get("progress")?.({ progress: 0, time: 2_500_000 });
        instance?.events.get("progress")?.({ progress: 0.2, time: 0 });
        return 0;
    });

    const reports: VideoExportProgress[] = [];
    const { onPhase } = createPhaseRecorder();

    await exportVideo(
        [
            createClip({ duration: 6, trimStart: 1, trimEnd: 4 }),
            createClip({ id: "clip-1", duration: 2, trimStart: 0, trimEnd: 2 }),
        ],
        settings,
        onPhase,
        new AbortController().signal,
        (progress) => reports.push(progress),
    );

    const instance = onlyInstance();
    assert.deepEqual(
        instance.on.mock.calls.map(([event]: [string, AnyFunction]) => event),
        ["progress"],
    );
    assert.deepEqual(
        instance.off.mock.calls.map(([event]: [string, AnyFunction]) => event),
        ["progress"],
        "the progress listener is removed once encoding ends",
    );

    assert.deepEqual(reports[0], { ratio: 0, preparedClips: 0, totalClips: 2 });
    assert.ok(
        reports.some((report) => report.preparedClips === 1 && report.totalClips === 2),
        "each probed clip advances the preparation counter",
    );
    assert.ok(
        reports.some((report) => report.preparedClips === 2 && report.ratio === 0),
        "encoding starts from a clean ratio",
    );
    assert.ok(
        reports.some((report) => Math.abs(report.ratio - 0.5) < 1e-6),
        "encoder time is measured against the trimmed timeline",
    );
    assert.ok(
        reports.some((report) => Math.abs(report.ratio - 0.2) < 1e-6),
        "the encoder ratio is the fallback when no time is reported",
    );
    assert.deepEqual(reports.at(-1), { ratio: 1, preparedClips: 2, totalClips: 2 });
});

test("probes every clip and generates silence when a probe finds no audio", async () => {
    ffmpegMock.config.ffprobe = vi.fn(async () => 1);
    ffmpegMock.config.readFile = vi.fn(async () => new Uint8Array([7]));
    const { onPhase } = createPhaseRecorder();

    await exportVideo(
        [
            createClip({
                file: new File(["a"], "first.MOV", { type: "video/quicktime" }),
            }),
            createClip({
                id: "clip-1",
                file: new File(["b"], "second", { type: "" }),
                muted: true,
            }),
        ],
        settings,
        onPhase,
        new AbortController().signal,
    );

    const instance = onlyInstance();
    const mountedFiles = (instance.mount.mock.calls[0][1] as { files: File[] }).files;
    assert.deepEqual(
        mountedFiles.map((file) => file.name),
        ["clip-0.MOV", "clip-1.video"],
    );
    assert.equal(instance.ffprobe.mock.calls.length, 2);
    assert.deepEqual(
        instance.readFile.mock.calls,
        [["/output.mp4"]],
        "a failed probe does not read a probe file",
    );

    const command = instance.exec.mock.calls[0][0] as string[];
    assert.equal(
        command.filter((value) => value === "anullsrc=channel_layout=stereo:sample_rate=48000")
            .length,
        2,
    );
});

test("propagates an FFmpeg export failure and still cleans up", async () => {
    ffmpegMock.config.exec = vi.fn(async () => 1);
    const controller = new AbortController();
    const { phases, onPhase } = createPhaseRecorder();

    await assert.rejects(
        exportVideo([createClip()], settings, onPhase, controller.signal),
        /could not export this timeline/,
    );

    const instance = onlyInstance();
    assert.deepEqual(phases, ["loading", "preparing", "encoding"]);
    assert.deepEqual(instance.unmount.mock.calls, [["/input"]]);
    assert.deepEqual(instance.deleteFile.mock.calls.at(-1), ["/output.mp4"]);
    assert.equal(instance.terminate.mock.calls.length, 1);
});

test("rejects a text payload from the output file", async () => {
    ffmpegMock.config.readFile = vi.fn(async (path: string) =>
        path === "/probe-0.json" ? JSON.stringify({ streams: [] }) : "not-binary",
    );

    await assert.rejects(
        exportVideo([createClip()], settings, () => {}, new AbortController().signal),
        /invalid video file/,
    );

    const instance = onlyInstance();
    assert.equal(instance.terminate.mock.calls.length, 1);
});

test("propagates engine load failures without touching the virtual filesystem", async () => {
    ffmpegMock.config.load = vi.fn(async () => {
        throw new Error("wasm failed to load");
    });
    const { phases, onPhase } = createPhaseRecorder();

    await assert.rejects(
        exportVideo([createClip()], settings, onPhase, new AbortController().signal),
        /wasm failed to load/,
    );

    const instance = onlyInstance();
    assert.deepEqual(phases, ["loading"]);
    assert.deepEqual(instance.createDir.mock.calls, []);
    assert.deepEqual(instance.deleteFile.mock.calls, [["/output.mp4"]]);
    assert.deepEqual(instance.unmount.mock.calls, []);
    assert.equal(instance.terminate.mock.calls.length, 1);
});

test("aborts during loading without creating directories or unmounting", async () => {
    const controller = new AbortController();
    ffmpegMock.config.load = vi.fn(async () => {
        controller.abort();
    });
    const { phases, onPhase } = createPhaseRecorder();

    await assert.rejects(
        exportVideo([createClip()], settings, onPhase, controller.signal),
        (error) => (error as DOMException).name === "AbortError",
    );

    const instance = onlyInstance();
    assert.deepEqual(phases, ["loading"]);
    assert.equal(
        instance.terminate.mock.calls.length,
        1,
        "the abort handler terminates the engine",
    );
    assert.deepEqual(instance.createDir.mock.calls, []);
    assert.deepEqual(instance.deleteFile.mock.calls, []);
    assert.deepEqual(instance.unmount.mock.calls, []);
});

test("fails the export when ffprobe returns malformed JSON", async () => {
    ffmpegMock.config.readFile = vi.fn(async () => "{not-json");

    await assert.rejects(
        exportVideo([createClip()], settings, () => {}, new AbortController().signal),
        SyntaxError,
    );

    const instance = onlyInstance();
    assert.equal(instance.terminate.mock.calls.length, 1);
});
