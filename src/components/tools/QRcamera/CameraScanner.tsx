import { useCallback, useEffect, useRef, useState } from "react";
import {
    ActionIcon,
    Alert,
    Anchor,
    Badge,
    Button,
    Card,
    Group,
    Loader,
    Stack,
    Switch,
    Text,
    Tooltip,
} from "@mantine/core";
import {
    IconAlertCircle,
    IconBulb,
    IconBulbOff,
    IconCamera,
    IconCameraOff,
    IconCameraRotate,
    IconPlayerPause,
    IconPlayerPlay,
    IconQrcode,
} from "@tabler/icons-react";
import toast from "react-hot-toast";

import classes from "./CameraScanner.module.css";
import {
    CAMERA_SCAN_DIMENSION,
    CAMERA_SCAN_INTERVAL_MS,
    currentCameraDeviceId,
    currentCameraLabel,
    describeCameraError,
    isCameraSupported,
    isSecureCameraContext,
    listCameras,
    openCameraStream,
    scanQrVideoFrame,
    setTorchEnabled,
    signalScanSuccess,
    stopCameraStream,
    supportsTorch,
} from "../../../utils/qrCamera";
import type { CameraDevice, CameraFailure } from "../../../types/qrCamera";
import type { QrScanResult } from "../../../types/qrScan";

type CameraStatus = "idle" | "starting" | "scanning" | "paused" | "error";

type CameraScannerProps = {
    /** Called for every new decoded payload; identical consecutive reads are skipped. */
    onScan: (result: QrScanResult) => void;
};

/** How long the frame stays green after a successful read. */
const DETECTED_FLASH_MS = 900;
/** While the tab is hidden only a slow watchdog timer keeps running. */
const HIDDEN_TAB_INTERVAL_MS = 700;

function getStatusText(status: CameraStatus, deviceLabel: string): string {
    switch (status) {
        case "starting":
            return "Waiting for camera permission…";
        case "scanning":
            return deviceLabel === ""
                ? "Hold a QR code inside the frame."
                : `${deviceLabel} · hold a QR code inside the frame.`;
        case "paused":
            return "Scanning paused. Resume when a code is in view.";
        case "error":
            return "The camera is off.";
        case "idle":
        default:
            return "Start the camera, then point it at a QR code.";
    }
}

function CameraScanner({ onScan }: CameraScannerProps) {
    const [status, setStatus] = useState<CameraStatus>("idle");
    const [failure, setFailure] = useState<CameraFailure | null>(null);
    const [devices, setDevices] = useState<CameraDevice[]>([]);
    const [activeDeviceId, setActiveDeviceId] = useState("");
    const [deviceLabel, setDeviceLabel] = useState("");
    const [torchAvailable, setTorchAvailable] = useState(false);
    const [torchOn, setTorchOn] = useState(false);
    const [keepScanning, setKeepScanning] = useState(true);
    const [detected, setDetected] = useState(false);

    const videoRef = useRef<HTMLVideoElement | null>(null);
    const canvasRef = useRef<HTMLCanvasElement | null>(null);
    const streamRef = useRef<MediaStream | null>(null);
    const timerRef = useRef<number | null>(null);
    const detectedTimerRef = useRef<number | null>(null);
    const loopActiveRef = useRef(false);
    const decodingRef = useRef(false);
    const mountedRef = useRef(true);
    const requestIdRef = useRef(0);
    const lastPayloadRef = useRef("");
    const keepScanningRef = useRef(keepScanning);
    const onScanRef = useRef(onScan);

    useEffect(() => {
        onScanRef.current = onScan;
    }, [onScan]);

    useEffect(() => {
        keepScanningRef.current = keepScanning;
    }, [keepScanning]);

    const stopLoop = useCallback(() => {
        loopActiveRef.current = false;

        if (timerRef.current !== null) {
            window.clearTimeout(timerRef.current);
            timerRef.current = null;
        }
    }, []);

    const handleDetection = useCallback((result: QrScanResult) => {
        // Keep one entry per payload while it stays in view; a different code
        // (or restarting the camera) makes the same payload eligible again.
        if (result.data === lastPayloadRef.current) {
            return;
        }

        lastPayloadRef.current = result.data;
        signalScanSuccess();
        onScanRef.current(result);
        setDetected(true);

        if (detectedTimerRef.current !== null) {
            window.clearTimeout(detectedTimerRef.current);
        }

        detectedTimerRef.current = window.setTimeout(() => {
            detectedTimerRef.current = null;
            if (mountedRef.current) {
                setDetected(false);
            }
        }, DETECTED_FLASH_MS);

        if (!keepScanningRef.current) {
            loopActiveRef.current = false;
            setStatus("paused");
        }
    }, []);

    /**
     * One asynchronous frame at a time: every pass schedules the next timer in
     * its `finally` block, so `decodingRef` never has to fight overlapping
     * scans and the loop stops cleanly when the camera is closed.
     */
    const scanTick = useCallback(
        async function tick(): Promise<void> {
            if (!loopActiveRef.current) {
                return;
            }

            const video = videoRef.current;
            const canvas = canvasRef.current;
            const hidden = document.hidden;

            if (!video || !canvas || hidden || video.readyState < 2 || video.videoWidth === 0) {
                if (loopActiveRef.current) {
                    timerRef.current = window.setTimeout(
                        () => {
                            timerRef.current = null;
                            void tick();
                        },
                        hidden ? HIDDEN_TAB_INTERVAL_MS : CAMERA_SCAN_INTERVAL_MS,
                    );
                }

                return;
            }

            if (decodingRef.current) {
                // The frame that is already in flight will schedule the next one.
                return;
            }

            const requestId = requestIdRef.current;
            decodingRef.current = true;

            try {
                const result = await scanQrVideoFrame(video, canvas, CAMERA_SCAN_DIMENSION);

                if (
                    requestId === requestIdRef.current &&
                    result !== null &&
                    result.found &&
                    result.data !== ""
                ) {
                    handleDetection(result);
                }
            } catch {
                // A frame can fail while the camera is still waking up.
            } finally {
                decodingRef.current = false;

                if (loopActiveRef.current) {
                    timerRef.current = window.setTimeout(() => {
                        timerRef.current = null;
                        void tick();
                    }, CAMERA_SCAN_INTERVAL_MS);
                }
            }
        },
        [handleDetection],
    );

    const startLoop = useCallback(() => {
        if (loopActiveRef.current) {
            return;
        }

        loopActiveRef.current = true;
        void scanTick();
    }, [scanTick]);

    const releaseStream = useCallback(() => {
        stopCameraStream(streamRef.current);
        streamRef.current = null;
        lastPayloadRef.current = "";

        if (videoRef.current) {
            videoRef.current.srcObject = null;
        }

        setTorchAvailable(false);
        setTorchOn(false);
        setDeviceLabel("");
    }, []);

    const clearDetected = useCallback(() => {
        if (detectedTimerRef.current !== null) {
            window.clearTimeout(detectedTimerRef.current);
            detectedTimerRef.current = null;
        }

        setDetected(false);
    }, []);

    const startCamera = useCallback(
        async (deviceId?: string) => {
            const requestId = ++requestIdRef.current;
            stopLoop();
            releaseStream();
            setFailure(null);
            setDevices([]);
            setActiveDeviceId("");
            setStatus("starting");

            if (!isCameraSupported()) {
                setFailure({
                    code: "unsupported",
                    message:
                        "This browser does not expose the camera API. Try a recent version of Chrome, Edge, Firefox or Safari.",
                    retryable: false,
                });
                setStatus("error");

                return;
            }

            if (!isSecureCameraContext()) {
                setFailure({
                    code: "insecure-context",
                    message:
                        "Browsers only allow camera access over HTTPS or localhost. Open this page from a secure address and try again.",
                    retryable: false,
                });
                setStatus("error");

                return;
            }

            try {
                const stream = await openCameraStream({ deviceId });

                if (!mountedRef.current || requestId !== requestIdRef.current) {
                    stopCameraStream(stream);

                    return;
                }

                streamRef.current = stream;

                const video = videoRef.current;
                if (!video) {
                    stopCameraStream(stream);
                    streamRef.current = null;

                    return;
                }

                video.srcObject = stream;

                try {
                    await video.play();
                } catch {
                    // The scan loop waits for the first frame on its own.
                }

                if (!mountedRef.current || requestId !== requestIdRef.current) {
                    return;
                }

                const cameraList = await listCameras();

                if (!mountedRef.current || requestId !== requestIdRef.current) {
                    return;
                }

                setDevices(cameraList);
                setActiveDeviceId(currentCameraDeviceId(stream) || deviceId || "");
                setDeviceLabel(currentCameraLabel(stream));
                setTorchAvailable(supportsTorch(stream));
                setStatus("scanning");
                startLoop();
            } catch (error) {
                if (!mountedRef.current || requestId !== requestIdRef.current) {
                    return;
                }

                setFailure(describeCameraError(error));
                setStatus("error");
            }
        },
        [releaseStream, startLoop, stopLoop],
    );

    const stopCamera = useCallback(() => {
        requestIdRef.current += 1;
        stopLoop();
        releaseStream();
        clearDetected();
        setDevices([]);
        setActiveDeviceId("");
        setFailure(null);
        setStatus("idle");
    }, [clearDetected, releaseStream, stopLoop]);

    const pauseCamera = useCallback(() => {
        stopLoop();
        setStatus("paused");
    }, [stopLoop]);

    const resumeCamera = useCallback(() => {
        if (!streamRef.current) {
            void startCamera(activeDeviceId || undefined);

            return;
        }

        // An explicit resume should be able to read whatever is in view.
        lastPayloadRef.current = "";
        setStatus("scanning");
        startLoop();
    }, [activeDeviceId, startCamera, startLoop]);

    const switchCamera = useCallback(() => {
        if (devices.length < 2) {
            return;
        }

        const currentIndex = devices.findIndex((device) => device.deviceId === activeDeviceId);
        const nextIndex = currentIndex >= 0 ? (currentIndex + 1) % devices.length : 0;

        void startCamera(devices[nextIndex].deviceId);
    }, [activeDeviceId, devices, startCamera]);

    const toggleTorch = useCallback(async () => {
        const stream = streamRef.current;
        if (!stream) {
            return;
        }

        const next = !torchOn;
        const applied = await setTorchEnabled(stream, next);

        if (!applied) {
            toast.error("This camera did not accept the flashlight setting");
            setTorchAvailable(false);

            return;
        }

        setTorchOn(next);
    }, [torchOn]);

    // Release the camera when the page unmounts, including when the visitor
    // navigates to another tool while a scan is running.
    useEffect(() => {
        mountedRef.current = true;

        return () => {
            mountedRef.current = false;
            requestIdRef.current += 1;
            loopActiveRef.current = false;

            if (timerRef.current !== null) {
                window.clearTimeout(timerRef.current);
                timerRef.current = null;
            }

            if (detectedTimerRef.current !== null) {
                window.clearTimeout(detectedTimerRef.current);
                detectedTimerRef.current = null;
            }

            stopCameraStream(streamRef.current);
            streamRef.current = null;

            if (videoRef.current) {
                videoRef.current.srcObject = null;
            }
        };
    }, []);

    const cameraSupported = isCameraSupported();
    const secureContext = isSecureCameraContext();
    const active = status === "scanning" || status === "paused";
    const starting = status === "starting";
    const paused = status === "paused";
    const running = active || starting;

    if (!cameraSupported || !secureContext) {
        return (
            <Card withBorder radius="md" padding="lg">
                <Stack gap="sm">
                    <Alert
                        color="orange"
                        variant="light"
                        icon={<IconAlertCircle size={18} />}
                        title={
                            secureContext
                                ? "This browser has no camera API"
                                : "Camera access needs a secure page"
                        }
                    >
                        {secureContext
                            ? "This browser does not expose the camera API required for live scanning."
                            : "Browsers only allow camera access over HTTPS or localhost. Open this page from a secure address and try again."}
                    </Alert>

                    <Text size="sm" c="dimmed">
                        You can still read a QR code from a screenshot with the{" "}
                        <Anchor href="/scanQR" size="sm">
                            image QR scanner
                        </Anchor>
                        .
                    </Text>
                </Stack>
            </Card>
        );
    }

    return (
        <Card withBorder radius="md" padding="md">
            <div className={classes.viewport} data-active={active} data-detected={detected}>
                <video
                    ref={videoRef}
                    className={classes.video}
                    autoPlay
                    muted
                    playsInline
                    aria-label="Live camera preview"
                />

                {/* Hidden working canvas: the video frame is downscaled here before decoding. */}
                <canvas ref={canvasRef} className={classes.canvas} aria-hidden="true" />

                {!active && (
                    <div className={classes.placeholder}>
                        {starting ? (
                            <Loader color="gray" />
                        ) : (
                            <IconQrcode
                                size={54}
                                stroke={1.1}
                                className={classes.placeholderIcon}
                                aria-hidden="true"
                            />
                        )}

                        <Text fz="lg" fw={300} c="gray.3">
                            {starting ? "Waiting for camera permission…" : "Camera preview is off"}
                        </Text>

                        <Text size="sm" c="gray.5" maw={380}>
                            {starting
                                ? "Allow access in the browser prompt to start scanning."
                                : "Start the camera and hold a QR code inside the frame. Every frame is decoded on this device and never uploaded."}
                        </Text>
                    </div>
                )}

                {active && (
                    <>
                        <div className={classes.overlay} aria-hidden="true">
                            <div className={classes.frame}>
                                <span className={`${classes.corner} ${classes.cornerTopLeft}`} />
                                <span className={`${classes.corner} ${classes.cornerTopRight}`} />
                                <span className={`${classes.corner} ${classes.cornerBottomLeft}`} />
                                <span
                                    className={`${classes.corner} ${classes.cornerBottomRight}`}
                                />
                                {status === "scanning" && <span className={classes.scanLine} />}
                            </div>
                        </div>

                        <Badge
                            className={classes.statusBadge}
                            color={paused ? "yellow" : "green"}
                            variant="filled"
                        >
                            {paused ? "Paused" : "Scanning"}
                        </Badge>
                    </>
                )}
            </div>

            <Group justify="space-between" align="center" gap="sm" mt="md">
                <Group gap="xs">
                    {running ? (
                        <>
                            <Button
                                variant="light"
                                leftSection={
                                    paused ? (
                                        <IconPlayerPlay size={16} />
                                    ) : (
                                        <IconPlayerPause size={16} />
                                    )
                                }
                                onClick={paused ? resumeCamera : pauseCamera}
                                disabled={starting}
                            >
                                {paused ? "Resume" : "Pause"}
                            </Button>

                            <Button
                                variant="light"
                                color="red"
                                leftSection={<IconCameraOff size={16} />}
                                onClick={stopCamera}
                            >
                                Stop camera
                            </Button>
                        </>
                    ) : (
                        <Button
                            leftSection={<IconCamera size={16} />}
                            onClick={() => void startCamera()}
                        >
                            Start camera
                        </Button>
                    )}
                </Group>

                <Group gap="xs">
                    {active && devices.length > 1 && (
                        <Tooltip label="Switch camera">
                            <ActionIcon
                                variant="light"
                                aria-label="Switch camera"
                                onClick={switchCamera}
                            >
                                <IconCameraRotate size={18} />
                            </ActionIcon>
                        </Tooltip>
                    )}

                    {active && torchAvailable && (
                        <Tooltip
                            label={torchOn ? "Turn the flashlight off" : "Turn the flashlight on"}
                        >
                            <ActionIcon
                                variant={torchOn ? "filled" : "light"}
                                aria-label="Toggle flashlight"
                                onClick={() => void toggleTorch()}
                            >
                                {torchOn ? <IconBulbOff size={18} /> : <IconBulb size={18} />}
                            </ActionIcon>
                        </Tooltip>
                    )}

                    <Tooltip label="When off, the scanner pauses right after a code is read">
                        <Switch
                            size="sm"
                            checked={keepScanning}
                            onChange={(event) => setKeepScanning(event.currentTarget.checked)}
                            label="Keep scanning"
                        />
                    </Tooltip>
                </Group>
            </Group>

            <Text
                size="sm"
                c="dimmed"
                mt="xs"
                truncate
                title={getStatusText(status, deviceLabel)}
                aria-live="polite"
            >
                {getStatusText(status, deviceLabel)}
            </Text>

            {failure && (
                <Alert
                    color="red"
                    variant="light"
                    icon={<IconAlertCircle size={18} />}
                    title="Camera unavailable"
                    mt="md"
                >
                    {failure.message}

                    {failure.retryable && (
                        <Group mt="sm">
                            <Button
                                size="xs"
                                variant="light"
                                leftSection={<IconCamera size={14} />}
                                onClick={() => void startCamera(activeDeviceId || undefined)}
                            >
                                Try again
                            </Button>
                        </Group>
                    )}
                </Alert>
            )}
        </Card>
    );
}

export default CameraScanner;
