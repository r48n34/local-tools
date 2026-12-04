import assert from "node:assert/strict";
import { afterEach, test, vi } from "vitest";
import {
    currentCameraDeviceId,
    currentCameraLabel,
    describeCameraError,
    drawVideoFrame,
    fitFrameSize,
    isCameraSupported,
    isSecureCameraContext,
    listCameras,
    openCameraStream,
    scanQrVideoFrame,
    setTorchEnabled,
    signalScanSuccess,
    stopCameraStream,
    supportsTorch,
} from "../src/utils/qrCamera.ts";

afterEach(() => {
    vi.unstubAllGlobals();
});

function fakeStream(track: unknown): MediaStream {
    return {
        getVideoTracks: () => [track],
        getTracks: () => [track],
    } as unknown as MediaStream;
}

test("fitFrameSize leaves small frames untouched", () => {
    assert.deepEqual(fitFrameSize(640, 480, 1280), { width: 640, height: 480 });
    assert.deepEqual(fitFrameSize(480, 640, 1280), { width: 480, height: 640 });
});

test("fitFrameSize caps the longest side and keeps the aspect ratio", () => {
    assert.deepEqual(fitFrameSize(1920, 1080, 640), { width: 640, height: 360 });
    assert.deepEqual(fitFrameSize(1080, 1920, 640), { width: 360, height: 640 });
    assert.deepEqual(fitFrameSize(1280, 720, 720), { width: 720, height: 405 });
});

test("fitFrameSize rejects empty and invalid sources", () => {
    assert.deepEqual(fitFrameSize(0, 720, 640), { width: 0, height: 0 });
    assert.deepEqual(fitFrameSize(720, Number.NaN, 640), { width: 0, height: 0 });
    assert.deepEqual(fitFrameSize(-10, 20, 640), { width: 0, height: 0 });
});

test("fitFrameSize never produces a zero dimension after rounding", () => {
    assert.deepEqual(fitFrameSize(4000, 2, 640), { width: 640, height: 1 });
});

test("isCameraSupported requires getUserMedia", () => {
    vi.stubGlobal("navigator", { mediaDevices: { getUserMedia: () => undefined } });
    assert.equal(isCameraSupported(), true);

    vi.stubGlobal("navigator", { mediaDevices: {} });
    assert.equal(isCameraSupported(), false);

    vi.stubGlobal("navigator", {});
    assert.equal(isCameraSupported(), false);
});

test("isSecureCameraContext trusts the browser flag when present", () => {
    vi.stubGlobal("window", { isSecureContext: false });

    assert.equal(isSecureCameraContext(), false);

    vi.stubGlobal("window", { isSecureContext: true });

    assert.equal(isSecureCameraContext(), true);
});

test("isSecureCameraContext falls back to https and localhost", () => {
    vi.stubGlobal("window", { location: { protocol: "https:", hostname: "example.test" } });
    assert.equal(isSecureCameraContext(), true);

    vi.stubGlobal("window", { location: { protocol: "http:", hostname: "localhost" } });
    assert.equal(isSecureCameraContext(), true);

    vi.stubGlobal("window", { location: { protocol: "http:", hostname: "127.0.0.1" } });
    assert.equal(isSecureCameraContext(), true);

    vi.stubGlobal("window", { location: { protocol: "http:", hostname: "example.test" } });
    assert.equal(isSecureCameraContext(), false);
});

test("describeCameraError maps every permission rejection family", () => {
    assert.equal(
        describeCameraError(new DOMException("blocked", "NotAllowedError")).code,
        "permission-denied",
    );
    assert.equal(
        describeCameraError(new DOMException("blocked", "SecurityError")).code,
        "permission-denied",
    );
    assert.equal(
        describeCameraError(new DOMException("missing", "NotFoundError")).code,
        "not-found",
    );
    assert.equal(describeCameraError(new DOMException("busy", "NotReadableError")).code, "in-use");
    assert.equal(
        describeCameraError(new DOMException("settings", "OverconstrainedError")).code,
        "overconstrained",
    );
    assert.equal(describeCameraError(new TypeError("bad")).code, "unsupported");
    assert.equal(describeCameraError(new Error("boom")).code, "unknown");
});

test("describeCameraError keeps a readable detail for unknown failures", () => {
    const failure = describeCameraError(new Error("driver crashed"));

    assert.match(failure.message, /driver crashed/);
    assert.equal(failure.retryable, true);
});

test("openCameraStream asks for the rear camera and 720p by default", async () => {
    const stream = fakeStream({});
    const getUserMedia = vi.fn(async (_constraints: MediaStreamConstraints) => stream);
    vi.stubGlobal("navigator", { mediaDevices: { getUserMedia } });

    const opened = await openCameraStream();

    assert.equal(opened, stream);
    const constraints = getUserMedia.mock.calls[0][0];

    assert.equal(constraints.audio, false);
    assert.deepEqual((constraints.video as MediaTrackConstraints).facingMode, {
        ideal: "environment",
    });
    assert.deepEqual((constraints.video as MediaTrackConstraints).width, { ideal: 1280 });
});

test("openCameraStream pins an exact device when one is selected", async () => {
    const getUserMedia = vi.fn(async (_constraints: MediaStreamConstraints) => fakeStream({}));
    vi.stubGlobal("navigator", { mediaDevices: { getUserMedia } });

    await openCameraStream({ deviceId: "camera-2", facing: "user" });

    const constraints = getUserMedia.mock.calls[0][0];
    const video = constraints.video as MediaTrackConstraints;

    assert.deepEqual(video.deviceId, { exact: "camera-2" });
    assert.equal(video.facingMode, undefined);
});

test("openCameraStream throws a mapped error when the API is missing", async () => {
    vi.stubGlobal("navigator", {});

    await assert.rejects(
        () => openCameraStream(),
        (error: unknown) => {
            assert.equal(describeCameraError(error).code, "unsupported");

            return true;
        },
    );
});

test("stopCameraStream stops every track and tolerates empty streams", () => {
    const stopFirst = vi.fn();
    const stopSecond = vi.fn();
    const stream = {
        getTracks: () => [{ stop: stopFirst }, { stop: stopSecond }],
    } as unknown as MediaStream;

    stopCameraStream(stream);

    assert.equal(stopFirst.mock.calls.length, 1);
    assert.equal(stopSecond.mock.calls.length, 1);
    assert.doesNotThrow(() => stopCameraStream(null));
    assert.doesNotThrow(() => stopCameraStream(undefined));
});

test("stopCameraStream ignores tracks that were already ended", () => {
    const stream = {
        getTracks: () => [
            {
                stop: () => {
                    throw new Error("already stopped");
                },
            },
        ],
    } as unknown as MediaStream;

    assert.doesNotThrow(() => stopCameraStream(stream));
});

test("currentCameraDeviceId and currentCameraLabel read the active track", () => {
    const stream = fakeStream({
        label: "  Rear camera ",
        getSettings: () => ({ deviceId: "abc-123" }),
    });

    assert.equal(currentCameraDeviceId(stream), "abc-123");
    assert.equal(currentCameraLabel(stream), "Rear camera");
    assert.equal(currentCameraDeviceId(null), "");
    assert.equal(currentCameraLabel(null), "");
});

test("listCameras keeps only labelled video inputs", async () => {
    const enumerateDevices = vi.fn(async () => [
        { kind: "videoinput", deviceId: "cam-1", label: "Front camera" },
        { kind: "videoinput", deviceId: "cam-2", label: "  " },
        { kind: "audioinput", deviceId: "mic-1", label: "Microphone" },
        { kind: "videoinput", deviceId: "", label: "Hidden" },
    ]);
    vi.stubGlobal("navigator", { mediaDevices: { enumerateDevices } });

    assert.deepEqual(await listCameras(), [
        { deviceId: "cam-1", label: "Front camera" },
        { deviceId: "cam-2", label: "Camera 2" },
    ]);
});

test("listCameras returns an empty list when enumeration is unavailable", async () => {
    vi.stubGlobal("navigator", {});

    assert.deepEqual(await listCameras(), []);

    vi.stubGlobal("navigator", {
        mediaDevices: { enumerateDevices: async () => Promise.reject(new Error("denied")) },
    });

    assert.deepEqual(await listCameras(), []);
});

test("supportsTorch only trusts an explicit torch capability", () => {
    const withTorch = fakeStream({ getCapabilities: () => ({ torch: true }) });
    const withoutTorch = fakeStream({ getCapabilities: () => ({ zoom: true }) });
    const noCapabilities = fakeStream({});

    assert.equal(supportsTorch(withTorch), true);
    assert.equal(supportsTorch(withoutTorch), false);
    assert.equal(supportsTorch(noCapabilities), false);
    assert.equal(supportsTorch(null), false);
});

test("setTorchEnabled applies an advanced constraint only when supported", async () => {
    const applyConstraints = vi.fn(async (_constraints: MediaTrackConstraints) => undefined);
    const stream = fakeStream({
        getCapabilities: () => ({ torch: true }),
        applyConstraints,
    });

    assert.equal(await setTorchEnabled(stream, true), true);
    assert.deepEqual(applyConstraints.mock.calls[0][0], {
        advanced: [{ torch: true }],
    });

    const withoutTorch = fakeStream({
        getCapabilities: () => ({}),
        applyConstraints,
    });

    assert.equal(await setTorchEnabled(withoutTorch, true), false);
    assert.equal(applyConstraints.mock.calls.length, 1);
});

test("setTorchEnabled reports a rejected constraint", async () => {
    const stream = fakeStream({
        getCapabilities: () => ({ torch: true }),
        applyConstraints: async () => Promise.reject(new Error("nope")),
    });

    assert.equal(await setTorchEnabled(stream, true), false);
});

test("drawVideoFrame downscales and draws the current frame", () => {
    const drawImage = vi.fn();
    const canvas = {
        width: 0,
        height: 0,
        getContext: () => ({ drawImage }),
    } as unknown as HTMLCanvasElement;
    const video = { videoWidth: 1920, videoHeight: 1080 } as unknown as HTMLVideoElement;

    const size = drawVideoFrame(video, canvas, 640);

    assert.deepEqual(size, { width: 640, height: 360 });
    assert.equal(canvas.width, 640);
    assert.equal(canvas.height, 360);
    assert.equal(drawImage.mock.calls.length, 1);
    assert.deepEqual(drawImage.mock.calls[0].slice(1), [0, 0, 640, 360]);
});

test("drawVideoFrame waits for video metadata and a canvas context", () => {
    const canvas = {
        width: 0,
        height: 0,
        getContext: () => null,
    } as unknown as HTMLCanvasElement;

    assert.equal(
        drawVideoFrame({ videoWidth: 0, videoHeight: 0 } as unknown as HTMLVideoElement, canvas),
        null,
    );
    assert.equal(
        drawVideoFrame(
            { videoWidth: 640, videoHeight: 480 } as unknown as HTMLVideoElement,
            canvas,
        ),
        null,
    );
});

test("scanQrVideoFrame does nothing until the video has a frame", async () => {
    const canvas = {
        width: 0,
        height: 0,
        getContext: () => ({ drawImage: vi.fn(), getImageData: vi.fn() }),
    } as unknown as HTMLCanvasElement;
    const video = {
        readyState: 0,
        videoWidth: 640,
        videoHeight: 480,
    } as unknown as HTMLVideoElement;

    assert.equal(await scanQrVideoFrame(video, canvas), null);
});

test("signalScanSuccess vibrates when the browser supports it", () => {
    const vibrate = vi.fn((_pattern: number | number[]) => true);
    vi.stubGlobal("navigator", { vibrate });

    signalScanSuccess();

    assert.equal(vibrate.mock.calls.length, 1);
    assert.equal(vibrate.mock.calls[0][0], 60);
});

test("signalScanSuccess is a no-op without the vibration API", () => {
    vi.stubGlobal("navigator", {});

    assert.doesNotThrow(() => signalScanSuccess());
});
