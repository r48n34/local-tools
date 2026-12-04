import type { QrScanResult } from "./qrScan";

/** Preferred camera to open when the user has not picked a device yet. */
export type CameraFacing = "environment" | "user";

/** A video input exposed by the browser after camera permission is granted. */
export type CameraDevice = {
    deviceId: string;
    label: string;
};

/** Machine readable reasons a live camera scan can fail. */
export type CameraErrorCode =
    | "unsupported"
    | "insecure-context"
    | "permission-denied"
    | "not-found"
    | "in-use"
    | "overconstrained"
    | "unknown";

export type CameraFailure = {
    code: CameraErrorCode;
    /** Message that is safe and useful to show to the user. */
    message: string;
    /** Whether retrying (or picking another camera) can plausibly work. */
    retryable: boolean;
};

/** Size of a frame that was drawn to the decoder canvas. */
export type CameraFrameSize = {
    width: number;
    height: number;
};

/** One decoded payload, kept by the page for the recent scans list. */
export type CameraScanEntry = {
    id: string;
    result: QrScanResult;
    scannedAt: number;
};
