import { MantineProvider } from "@mantine/core";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { HelmetProvider } from "react-helmet-async";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, test, vi } from "vitest";
import ScreenRecorder from "../src/pages/tools/ScreenRecorder.tsx";
import VoiceRecorder from "../src/pages/tools/VoiceRecorder.tsx";

const originalMediaDevices = navigator.mediaDevices;

function mockMediaDevices(devices: Array<Pick<MediaDeviceInfo, "kind" | "deviceId" | "label">>) {
    const enumerateDevices = vi.fn().mockResolvedValue(devices);
    Object.defineProperty(navigator, "mediaDevices", {
        configurable: true,
        writable: true,
        value: {
            enumerateDevices,
            getDisplayMedia: vi.fn(),
            getUserMedia: vi.fn(),
        },
    });
    return enumerateDevices;
}

function renderWithProviders(ui: React.ReactElement) {
    return render(
        <HelmetProvider>
            <MantineProvider>
                <MemoryRouter initialEntries={["/"]}>{ui}</MemoryRouter>
            </MantineProvider>
        </HelmetProvider>,
    );
}

afterEach(() => {
    cleanup();
    Object.defineProperty(navigator, "mediaDevices", {
        configurable: true,
        writable: true,
        value: originalMediaDevices,
    });
});

describe("recorder device Select deduplication", () => {
    test("ScreenRecorder handles empty and duplicate deviceIds from enumerateDevices without crashing", async () => {
        const enumerateDevices = mockMediaDevices([
            { kind: "audioinput", deviceId: "", label: "" },
            { kind: "audioinput", deviceId: "", label: "" },
            { kind: "videoinput", deviceId: "", label: "" },
            { kind: "videoinput", deviceId: "", label: "" },
        ]);

        renderWithProviders(<ScreenRecorder />);

        await waitFor(() => {
            expect(enumerateDevices).toHaveBeenCalled();
        });

        expect(screen.getByText(/Screen & Webcam Recorder/i)).toBeInTheDocument();
        expect(screen.queryByLabelText("Microphone")).not.toBeInTheDocument();
    });

    test("ScreenRecorder renders Microphone select cleanly with valid and duplicate deviceIds", async () => {
        const enumerateDevices = mockMediaDevices([
            { kind: "audioinput", deviceId: "", label: "" },
            { kind: "audioinput", deviceId: "mic-1", label: "Studio Mic" },
            { kind: "audioinput", deviceId: "mic-1", label: "Studio Mic" },
            { kind: "videoinput", deviceId: "", label: "" },
            { kind: "videoinput", deviceId: "cam-1", label: "HD Webcam" },
            { kind: "videoinput", deviceId: "cam-1", label: "HD Webcam" },
        ]);

        renderWithProviders(<ScreenRecorder />);

        await waitFor(() => {
            expect(enumerateDevices).toHaveBeenCalled();
        });

        expect(await screen.findByRole("combobox", { name: "Microphone" })).toBeInTheDocument();
        expect(screen.getByText("Studio Mic")).toBeInTheDocument();
    });

    test("ScreenRecorder renders Camera select cleanly in webcam mode with empty and duplicate deviceIds", async () => {
        const enumerateDevices = vi.fn().mockResolvedValue([
            { kind: "videoinput", deviceId: "", label: "" },
            { kind: "videoinput", deviceId: "cam-1", label: "HD Webcam" },
            { kind: "videoinput", deviceId: "cam-1", label: "HD Webcam" },
        ]);
        Object.defineProperty(navigator, "mediaDevices", {
            configurable: true,
            writable: true,
            value: {
                enumerateDevices,
                getUserMedia: vi.fn(),
            },
        });

        renderWithProviders(<ScreenRecorder />);

        await waitFor(() => {
            expect(enumerateDevices).toHaveBeenCalled();
        });

        expect(await screen.findByRole("combobox", { name: "Camera" })).toBeInTheDocument();
        expect(screen.getByText("HD Webcam")).toBeInTheDocument();
    });

    test("VoiceRecorder handles empty and duplicate deviceIds from enumerateDevices without crashing", async () => {
        const enumerateDevices = mockMediaDevices([
            { kind: "audioinput", deviceId: "", label: "" },
            { kind: "audioinput", deviceId: "", label: "" },
        ]);

        renderWithProviders(<VoiceRecorder />);

        await waitFor(() => {
            expect(enumerateDevices).toHaveBeenCalled();
        });

        expect(screen.getByText(/Voice Recorder/i)).toBeInTheDocument();
        expect(
            screen.queryByRole("combobox", { name: "Microphone input device" }),
        ).not.toBeInTheDocument();
    });

    test("VoiceRecorder renders Microphone select cleanly with valid and duplicate deviceIds", async () => {
        const enumerateDevices = mockMediaDevices([
            { kind: "audioinput", deviceId: "", label: "" },
            { kind: "audioinput", deviceId: "mic-1", label: "Desk Mic" },
            { kind: "audioinput", deviceId: "mic-1", label: "Desk Mic" },
        ]);

        renderWithProviders(<VoiceRecorder />);

        await waitFor(() => {
            expect(enumerateDevices).toHaveBeenCalled();
        });

        expect(
            await screen.findByRole("combobox", { name: "Microphone input device" }),
        ).toBeInTheDocument();
        expect(screen.getByText("Desk Mic")).toBeInTheDocument();
    });
});
