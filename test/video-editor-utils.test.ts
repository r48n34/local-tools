import assert from "node:assert/strict";
import { afterEach, beforeEach, test, vi } from "vitest";
import type { VideoClip } from "../src/types/videoEditor.ts";
import {
    createVideoClip,
    disposeVideoClip,
    nextVideoRotation,
} from "../src/utils/videoEditorUtils.ts";

const originalCreateObjectURL = URL.createObjectURL;
const originalRevokeObjectURL = URL.revokeObjectURL;

let createObjectURL: ReturnType<typeof vi.fn>;
let revokeObjectURL: ReturnType<typeof vi.fn>;

beforeEach(() => {
    createObjectURL = vi.fn(() => "blob:test-object-url");
    revokeObjectURL = vi.fn();
    URL.createObjectURL = createObjectURL as unknown as typeof URL.createObjectURL;
    URL.revokeObjectURL = revokeObjectURL as unknown as typeof URL.revokeObjectURL;
});

afterEach(() => {
    URL.createObjectURL = originalCreateObjectURL;
    URL.revokeObjectURL = originalRevokeObjectURL;
});

function createClip(overrides: Partial<VideoClip> = {}): VideoClip {
    return {
        id: "clip-0",
        file: new File(["clip-bytes"], "movie.mp4", { type: "video/mp4" }),
        name: "movie.mp4",
        objectUrl: "blob:clip-source",
        thumbnailUrl: "blob:clip-thumbnail",
        duration: 5,
        trimStart: 0,
        trimEnd: 5,
        rotation: 0,
        muted: false,
        width: 1280,
        height: 720,
        ...overrides,
    };
}

/** Captures the <video> element that createVideoClip builds so tests can fire media events. */
function captureCreatedVideo() {
    const nativeCreateElement = document.createElement.bind(document);
    let video: HTMLVideoElement | null = null;

    vi.spyOn(document, "createElement").mockImplementation(((
        tagName: string,
        options?: ElementCreationOptions,
    ) => {
        const element = nativeCreateElement(tagName, options);
        if (String(tagName).toLowerCase() === "video") {
            video = element as HTMLVideoElement;
        }
        return element;
    }) as unknown as typeof document.createElement);

    return () => {
        if (!video) {
            throw new Error("createVideoClip did not create a video element");
        }
        return video;
    };
}

test("nextVideoRotation cycles clockwise through the four right angles", () => {
    assert.equal(nextVideoRotation(0), 90);
    assert.equal(nextVideoRotation(90), 180);
    assert.equal(nextVideoRotation(180), 270);
    assert.equal(nextVideoRotation(270), 0);
});

test("disposeVideoClip revokes both the object URL and the thumbnail URL", () => {
    disposeVideoClip(createClip());

    assert.deepEqual(revokeObjectURL.mock.calls, [["blob:clip-source"], ["blob:clip-thumbnail"]]);
});

test("disposeVideoClip skips an empty thumbnail URL", () => {
    disposeVideoClip(createClip({ thumbnailUrl: "" }));

    assert.deepEqual(revokeObjectURL.mock.calls, [["blob:clip-source"]]);
});

test("createVideoClip rejects unreadable videos and revokes the object URL", async () => {
    const getVideo = captureCreatedVideo();
    const promise = createVideoClip(new File(["clip-bytes"], "broken.mp4", { type: "video/mp4" }));
    const video = getVideo();
    const load = vi.fn();
    video.load = load;
    video.dispatchEvent(new Event("error"));

    await assert.rejects(promise, /cannot be read by your browser/);
    assert.equal(createObjectURL.mock.calls.length, 1);
    assert.deepEqual(revokeObjectURL.mock.calls, [["blob:test-object-url"]]);
    assert.equal(video.getAttribute("src"), null, "src is removed during cleanup");
    assert.equal(load.mock.calls.length, 1, "the element is reset during cleanup");
});

test("createVideoClip rejects videos without a usable duration", async () => {
    const getVideo = captureCreatedVideo();

    for (const duration of [0.05, Number.NaN, Number.POSITIVE_INFINITY]) {
        const promise = createVideoClip(
            new File(["clip-bytes"], `short-${String(duration)}.mp4`, { type: "video/mp4" }),
        );
        const video = getVideo();
        const load = vi.fn();
        video.load = load;
        Object.defineProperty(video, "duration", { configurable: true, value: duration });
        video.dispatchEvent(new Event("loadedmetadata"));

        await assert.rejects(promise, /no usable duration/);
        assert.equal(load.mock.calls.length, 1);
    }

    assert.equal(createObjectURL.mock.calls.length, 3);
    assert.equal(revokeObjectURL.mock.calls.length, 3, "each failed clip is revoked");
});
