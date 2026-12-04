import assert from "node:assert/strict";
import { afterEach, test, vi } from "vitest";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MantineProvider } from "@mantine/core";

import CameraScanner from "../src/components/tools/QRcamera/CameraScanner";

type FakeTrack = {
    stop: ReturnType<typeof vi.fn>;
    label: string;
    getSettings: () => { deviceId: string };
    getCapabilities: () => Record<string, unknown>;
};

function createTrack(): FakeTrack {
    return {
        stop: vi.fn(),
        label: "Test camera",
        getSettings: () => ({ deviceId: "cam-1" }),
        getCapabilities: () => ({}),
    };
}

function createStream(track: FakeTrack): MediaStream {
    return {
        getTracks: () => [track],
        getVideoTracks: () => [track],
    } as unknown as MediaStream;
}

function installMediaDevices(options: {
    getUserMedia: ReturnType<typeof vi.fn>;
    enumerateDevices?: ReturnType<typeof vi.fn>;
}) {
    Object.defineProperty(navigator, "mediaDevices", {
        configurable: true,
        value: {
            getUserMedia: options.getUserMedia,
            enumerateDevices:
                options.enumerateDevices ??
                (async () => [{ kind: "videoinput", deviceId: "cam-1", label: "Test camera" }]),
        },
    });
}

function renderScanner() {
    return render(
        <MantineProvider>
            <CameraScanner onScan={vi.fn()} />
        </MantineProvider>,
    );
}

afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    Reflect.deleteProperty(navigator, "mediaDevices");
});

test("starts the camera, scans, and releases the track when stopped", async () => {
    const track = createTrack();
    const getUserMedia = vi.fn(async () => createStream(track));
    installMediaDevices({ getUserMedia });
    vi.spyOn(HTMLMediaElement.prototype, "play").mockResolvedValue(undefined);

    renderScanner();

    await userEvent.click(screen.getByRole("button", { name: "Start camera" }));

    await waitFor(() => {
        assert.ok(screen.getByRole("button", { name: /stop camera/i }));
    });

    assert.equal(getUserMedia.mock.calls.length, 1);
    assert.ok(screen.getByText(/Test camera · hold a QR code inside the frame/i));
    assert.equal(track.stop.mock.calls.length, 0);

    await userEvent.click(screen.getByRole("button", { name: /stop camera/i }));

    await waitFor(() => {
        assert.equal(track.stop.mock.calls.length, 1);
        assert.ok(screen.getByRole("button", { name: "Start camera" }));
    });
});

test("explains a blocked camera permission and offers a retry", async () => {
    const getUserMedia = vi.fn(async () => {
        throw new DOMException("denied", "NotAllowedError");
    });
    installMediaDevices({ getUserMedia });

    renderScanner();

    await userEvent.click(screen.getByRole("button", { name: "Start camera" }));

    await waitFor(() => {
        assert.ok(screen.getByText(/Camera permission was blocked/i));
    });

    assert.ok(screen.getByRole("button", { name: /try again/i }));
});

test("resumes scanning after a manual pause", async () => {
    const track = createTrack();
    installMediaDevices({ getUserMedia: vi.fn(async () => createStream(track)) });
    vi.spyOn(HTMLMediaElement.prototype, "play").mockResolvedValue(undefined);

    renderScanner();

    await userEvent.click(screen.getByRole("button", { name: "Start camera" }));
    await waitFor(() => assert.ok(screen.getByRole("button", { name: "Pause" })));

    await userEvent.click(screen.getByRole("button", { name: "Pause" }));
    await waitFor(() => assert.ok(screen.getByRole("button", { name: "Resume" })));

    await userEvent.click(screen.getByRole("button", { name: "Resume" }));
    await waitFor(() => assert.ok(screen.getByRole("button", { name: "Pause" })));
});
