import { scanQrCanvas } from "./qrUtils";

import type { QrScanResult } from "../types/qrScan";
import type { CameraDevice, CameraFacing, CameraFailure, CameraFrameSize } from "../types/qrCamera";

/**
 * Longest side of a frame that is sent to the decoder. Camera frames arrive at
 * 1080p or more, but jsQR reads a 640px frame just fine and uses far less CPU
 * and battery while the preview keeps running.
 */
export const CAMERA_SCAN_DIMENSION = 640;
/** Gap between two decode attempts; roughly six frames per second. */
export const CAMERA_SCAN_INTERVAL_MS = 160;

export type OpenCameraStreamOptions = {
    /** Preferred camera when no exact device is known. */
    facing?: CameraFacing;
    /** Exact device picked by the user. */
    deviceId?: string;
};

/** `getUserMedia` is missing in old browsers and in non-secure contexts. */
export function isCameraSupported(): boolean {
    return (
        typeof navigator !== "undefined" &&
        typeof navigator.mediaDevices !== "undefined" &&
        typeof navigator.mediaDevices.getUserMedia === "function"
    );
}

/**
 * Camera access requires a secure context. `isSecureContext` is the
 * authoritative check; the hostname fallback covers older WebViews where the
 * flag is missing but localhost still counts as secure.
 */
export function isSecureCameraContext(): boolean {
    if (typeof window === "undefined") {
        return false;
    }

    if (typeof window.isSecureContext === "boolean") {
        return window.isSecureContext;
    }

    const { protocol, hostname } = window.location;

    return (
        protocol === "https:" ||
        hostname === "localhost" ||
        hostname === "127.0.0.1" ||
        hostname === "[::1]"
    );
}

function errorName(error: unknown): string {
    if (typeof error === "object" && error !== null && "name" in error) {
        return String((error as { name?: unknown }).name ?? "");
    }

    return "";
}

function errorMessage(error: unknown): string {
    if (error instanceof Error && error.message.trim() !== "") {
        return error.message.trim();
    }

    return "";
}

/**
 * Turns a `getUserMedia` rejection into a message a visitor can act on. The
 * DOMException names are not consistent across browsers, so every known alias
 * is mapped here.
 */
export function describeCameraError(error: unknown): CameraFailure {
    switch (errorName(error)) {
        case "NotAllowedError":
        case "PermissionDeniedError":
        case "SecurityError":
            return {
                code: "permission-denied",
                message:
                    "Camera permission was blocked. Allow camera access for this site in your browser settings, then try again.",
                retryable: true,
            };
        case "NotFoundError":
        case "DevicesNotFoundError":
            return {
                code: "not-found",
                message: "No camera was found on this device.",
                retryable: true,
            };
        case "NotReadableError":
        case "TrackStartError":
            return {
                code: "in-use",
                message:
                    "The camera is busy in another app or browser tab. Close it and try again.",
                retryable: true,
            };
        case "OverconstrainedError":
        case "ConstraintNotSatisfiedError":
            return {
                code: "overconstrained",
                message:
                    "This camera does not support the requested video settings. Try another camera.",
                retryable: true,
            };
        case "NotSupportedError":
        case "TypeError":
            return {
                code: "unsupported",
                message:
                    "This browser does not expose a usable camera API. Try a recent version of Chrome, Edge, Firefox or Safari.",
                retryable: false,
            };
        default: {
            const detail = errorMessage(error);

            return {
                code: "unknown",
                message:
                    detail === ""
                        ? "The camera could not be started. Close other camera apps and try again."
                        : `The camera could not be started: ${detail}`,
                retryable: true,
            };
        }
    }
}

/** Requests a camera stream, preferring the rear camera and a 720p preview. */
export async function openCameraStream({
    facing = "environment",
    deviceId,
}: OpenCameraStreamOptions = {}): Promise<MediaStream> {
    if (!isCameraSupported()) {
        const error = new Error("Camera access is not available in this browser");
        error.name = "NotSupportedError";

        throw error;
    }

    const video: MediaTrackConstraints = {
        width: { ideal: 1280 },
        height: { ideal: 720 },
        frameRate: { ideal: 30 },
    };

    if (deviceId !== undefined && deviceId !== "") {
        video.deviceId = { exact: deviceId };
    } else {
        video.facingMode = { ideal: facing };
    }

    return navigator.mediaDevices.getUserMedia({ audio: false, video });
}

/** Stops every track so the camera indicator turns off immediately. */
export function stopCameraStream(stream: MediaStream | null | undefined): void {
    if (!stream) {
        return;
    }

    for (const track of stream.getTracks()) {
        try {
            track.stop();
        } catch {
            // The track was already ended by the browser.
        }
    }
}

export function getVideoTrack(stream: MediaStream | null | undefined): MediaStreamTrack | null {
    if (!stream) {
        return null;
    }

    return stream.getVideoTracks()[0] ?? null;
}

/** Device id of the camera that is actually streaming, when known. */
export function currentCameraDeviceId(stream: MediaStream | null | undefined): string {
    const track = getVideoTrack(stream);
    if (!track) {
        return "";
    }

    try {
        return track.getSettings().deviceId ?? "";
    } catch {
        return "";
    }
}

export function currentCameraLabel(stream: MediaStream | null | undefined): string {
    const track = getVideoTrack(stream);
    if (!track) {
        return "";
    }

    return track.label.trim();
}

/**
 * Lists video inputs. Labels stay empty until camera permission is granted, so
 * the scanner calls this after a stream is already open.
 */
export async function listCameras(): Promise<CameraDevice[]> {
    if (
        typeof navigator === "undefined" ||
        typeof navigator.mediaDevices === "undefined" ||
        typeof navigator.mediaDevices.enumerateDevices !== "function"
    ) {
        return [];
    }

    try {
        const devices = await navigator.mediaDevices.enumerateDevices();

        return devices
            .filter((device) => device.kind === "videoinput" && device.deviceId !== "")
            .map((device, index) => ({
                deviceId: device.deviceId,
                label: device.label.trim() === "" ? `Camera ${index + 1}` : device.label.trim(),
            }));
    } catch {
        return [];
    }
}

type TorchCapabilities = MediaTrackCapabilities & { torch?: boolean };
type TorchConstraintSet = MediaTrackConstraintSet & { torch?: boolean };

/** Flashlight control is only exposed by some rear cameras. */
export function supportsTorch(stream: MediaStream | null | undefined): boolean {
    const track = getVideoTrack(stream);
    if (!track || typeof track.getCapabilities !== "function") {
        return false;
    }

    try {
        return (track.getCapabilities() as TorchCapabilities).torch === true;
    } catch {
        return false;
    }
}

/** Applies the torch constraint and reports whether the camera accepted it. */
export async function setTorchEnabled(
    stream: MediaStream | null | undefined,
    enabled: boolean,
): Promise<boolean> {
    const track = getVideoTrack(stream);
    if (!track || !supportsTorch(stream)) {
        return false;
    }

    try {
        await track.applyConstraints({ advanced: [{ torch: enabled } as TorchConstraintSet] });

        return true;
    } catch {
        return false;
    }
}

/** Scales a source down so its longest side fits `maxDimension`. */
export function fitFrameSize(width: number, height: number, maxDimension: number): CameraFrameSize {
    if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) {
        return { width: 0, height: 0 };
    }

    const limit = Math.max(1, Math.floor(maxDimension));
    const largest = Math.max(width, height);

    if (largest <= limit) {
        return { width: Math.round(width), height: Math.round(height) };
    }

    const scale = limit / largest;

    return {
        width: Math.max(1, Math.round(width * scale)),
        height: Math.max(1, Math.round(height * scale)),
    };
}

/**
 * Draws the current video frame into a downscaled canvas. Returns `null` while
 * the video has no frame yet, which happens for a few ticks after `play()`.
 */
export function drawVideoFrame(
    video: HTMLVideoElement,
    canvas: HTMLCanvasElement,
    maxDimension: number = CAMERA_SCAN_DIMENSION,
): CameraFrameSize | null {
    const size = fitFrameSize(video.videoWidth, video.videoHeight, maxDimension);
    if (size.width === 0 || size.height === 0) {
        return null;
    }

    if (canvas.width !== size.width) {
        canvas.width = size.width;
    }

    if (canvas.height !== size.height) {
        canvas.height = size.height;
    }

    const context = canvas.getContext("2d", { willReadFrequently: true });
    if (!context) {
        return null;
    }

    context.drawImage(video, 0, 0, size.width, size.height);

    return size;
}

/**
 * Grabs one frame and decodes it through the same worker pipeline the image
 * scanner uses, so the main thread only pays for drawing the frame.
 */
export async function scanQrVideoFrame(
    video: HTMLVideoElement,
    canvas: HTMLCanvasElement,
    maxDimension: number = CAMERA_SCAN_DIMENSION,
): Promise<QrScanResult | null> {
    if (video.readyState < 2) {
        return null;
    }

    const size = drawVideoFrame(video, canvas, maxDimension);
    if (!size) {
        return null;
    }

    return scanQrCanvas(canvas);
}

/** Short haptic pulse on phones; silently ignored everywhere else. */
export function signalScanSuccess(): void {
    if (typeof navigator === "undefined" || typeof navigator.vibrate !== "function") {
        return;
    }

    try {
        navigator.vibrate(60);
    } catch {
        // Vibration can be blocked by the browser; it is only a nicety.
    }
}
