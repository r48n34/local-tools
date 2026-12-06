import {
    Alert,
    Badge,
    Box,
    Button,
    Card,
    Container,
    Grid,
    Group,
    RangeSlider,
    SegmentedControl,
    Select,
    Stack,
    Switch,
    Text,
    Title,
} from "@mantine/core";
import {
    IconAlertCircle,
    IconCamera,
    IconDownload,
    IconMovie,
    IconPlayerPause,
    IconPlayerPlay,
    IconPlayerRecord,
    IconPlayerStop,
    IconScreenShare,
    IconShieldCheck,
    IconTrash,
} from "@tabler/icons-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Helmet } from "react-helmet-async";
import toast from "react-hot-toast";
import MediaProgress from "../../components/tools/media/MediaProgress";
import type {
    MediaDeviceOption,
    PipCorner,
    PipShape,
    PipSize,
    RecordedVideoClip,
    ScreenCaptureMode,
    ScreenExportPhase,
    ScreenRecordingStatus,
    VideoQualityPreset,
} from "../../types/screenRecorder";
import { formatAudioTimestamp, formatFileSize } from "../../utils/audioExtractorUtils";
import { downloadBlob } from "../../utils/downloadFile";
import { exportScreenRecordingToMp4 } from "../../utils/screenRecorderExport";
import {
    buildScreenRecordingFileName,
    computePipRect,
    hasScreenCaptureSupport,
    hasWebcamSupport,
    pickSupportedVideoMimeType,
    VIDEO_BITRATE_PRESETS,
    videoExtensionFromMime,
} from "../../utils/screenRecorderUtils";
import { formatRecordingClock, normalizeMediaDevices } from "../../utils/voiceRecorderUtils";

const EXPORT_PHASE_LABELS: Record<ScreenExportPhase, string> = {
    loading: "Loading the local video engine…",
    converting: "Converting recording to MP4…",
    finishing: "Preparing MP4 download…",
};

function drawRoundedRectPath(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    width: number,
    height: number,
    radius: number,
) {
    const r = Math.min(radius, width / 2, height / 2);
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + width, y, x + width, y + height, r);
    ctx.arcTo(x + width, y + height, x, y + height, r);
    ctx.arcTo(x, y + height, x, y, r);
    ctx.arcTo(x, y, x + width, y, r);
    ctx.closePath();
}

function ScreenRecorder() {
    const screenSupported = useMemo(() => hasScreenCaptureSupport(), []);
    const webcamSupported = useMemo(() => hasWebcamSupport(), []);

    const [captureMode, setCaptureMode] = useState<ScreenCaptureMode>(
        screenSupported ? "screen" : "webcam",
    );
    const [includeSystemAudio, setIncludeSystemAudio] = useState(true);
    const [includeMic, setIncludeMic] = useState(true);
    const [micDevices, setMicDevices] = useState<MediaDeviceOption[]>([]);
    const [selectedMicId, setSelectedMicId] = useState("");
    const [camDevices, setCamDevices] = useState<MediaDeviceOption[]>([]);
    const [selectedCamId, setSelectedCamId] = useState("");

    const [pipCorner, setPipCorner] = useState<PipCorner>("bottom-right");
    const [pipSize, setPipSize] = useState<PipSize>("medium");
    const [pipShape, setPipShape] = useState<PipShape>("rounded");
    const [mirrorWebcam, setMirrorWebcam] = useState(true);

    const [fps, setFps] = useState<"30" | "60">("30");
    const [qualityPreset, setQualityPreset] = useState<VideoQualityPreset>("high");
    const [countdownSec, setCountdownSec] = useState<"0" | "3" | "5">("3");

    const [status, setStatus] = useState<ScreenRecordingStatus>("idle");
    const [isStarting, setIsStarting] = useState(false);
    const [countdownLeft, setCountdownLeft] = useState(0);
    const [elapsedSec, setElapsedSec] = useState(0);
    const [error, setError] = useState<string | null>(null);

    const [clip, setClip] = useState<RecordedVideoClip | null>(null);
    const [trimEnabled, setTrimEnabled] = useState(false);
    const [trimRange, setTrimRange] = useState<[number, number]>([0, 0]);

    const [exportPhase, setExportPhase] = useState<ScreenExportPhase | null>(null);
    const [exportProgress, setExportProgress] = useState(0);
    const [exportDetail, setExportDetail] = useState<string | undefined>(undefined);

    const liveVideoRef = useRef<HTMLVideoElement | null>(null);
    const recorderRef = useRef<MediaRecorder | null>(null);
    const chunksRef = useRef<Blob[]>([]);
    const activeStreamsRef = useRef<MediaStream[]>([]);
    const audioContextRef = useRef<AudioContext | null>(null);
    const compositorTimerRef = useRef<number | null>(null);
    const clockTimerRef = useRef<number | null>(null);
    const countdownTimerRef = useRef<number | null>(null);
    const startEpochRef = useRef(0);
    const accumulatedMsRef = useRef(0);
    const clipUrlRef = useRef<string | null>(null);
    const abortExportRef = useRef<AbortController | null>(null);
    const isStoppingRef = useRef(false);
    const startingRef = useRef(false);
    const mountedRef = useRef(true);
    const countdownCancelRef = useRef<(() => void) | null>(null);

    const isRecordingOrPaused = status === "recording" || status === "paused";
    const isBusy =
        isStarting || isRecordingOrPaused || status === "countdown" || exportPhase !== null;

    useEffect(() => {
        clipUrlRef.current = clip?.url ?? null;
    }, [clip]);

    const refreshDevices = useCallback(async () => {
        if (typeof navigator === "undefined" || !navigator.mediaDevices?.enumerateDevices) {
            return;
        }
        try {
            const list = await navigator.mediaDevices.enumerateDevices();
            const mics = normalizeMediaDevices(list, "audioinput", "Microphone");
            const cams = normalizeMediaDevices(list, "videoinput", "Camera");
            setMicDevices(mics);
            setCamDevices(cams);
            setSelectedMicId((prev) =>
                prev && !mics.some((d) => d.deviceId === prev) ? "" : prev,
            );
            setSelectedCamId((prev) =>
                prev && !cams.some((d) => d.deviceId === prev) ? "" : prev,
            );
        } catch {
            // Device enumeration may be blocked until permission is granted.
        }
    }, []);

    useEffect(() => {
        void refreshDevices();
    }, [refreshDevices]);

    const cleanupMediaResources = useCallback((detachRecorder = false) => {
        if (compositorTimerRef.current !== null) {
            window.clearInterval(compositorTimerRef.current);
            compositorTimerRef.current = null;
        }
        if (clockTimerRef.current !== null) {
            window.clearInterval(clockTimerRef.current);
            clockTimerRef.current = null;
        }
        if (countdownTimerRef.current !== null) {
            window.clearInterval(countdownTimerRef.current);
            countdownTimerRef.current = null;
        }
        countdownCancelRef.current = null;
        if (detachRecorder && recorderRef.current) {
            recorderRef.current.ondataavailable = null;
            recorderRef.current.onstop = null;
            recorderRef.current = null;
        }
        for (const stream of activeStreamsRef.current) {
            for (const track of stream.getTracks()) {
                track.stop();
            }
        }
        activeStreamsRef.current = [];
        if (audioContextRef.current) {
            void audioContextRef.current.close().catch(() => undefined);
            audioContextRef.current = null;
        }
        if (liveVideoRef.current) {
            liveVideoRef.current.srcObject = null;
        }
    }, []);

    useEffect(() => {
        mountedRef.current = true;
        return () => {
            mountedRef.current = false;
            abortExportRef.current?.abort();
            countdownCancelRef.current?.();
            cleanupMediaResources(true);
            if (clipUrlRef.current) {
                URL.revokeObjectURL(clipUrlRef.current);
            }
        };
    }, [cleanupMediaResources]);

    const stopRecording = useCallback(() => {
        if (countdownCancelRef.current) {
            countdownCancelRef.current();
            return;
        }
        const recorder = recorderRef.current;
        if (!recorder || isStoppingRef.current) {
            return;
        }
        isStoppingRef.current = true;
        if (recorder.state === "recording" || recorder.state === "paused") {
            recorder.stop();
        } else {
            cleanupMediaResources();
            setStatus("idle");
            isStoppingRef.current = false;
        }
    }, [cleanupMediaResources]);

    const beginCapture = async () => {
        if (isBusy || startingRef.current) {
            return;
        }
        startingRef.current = true;
        setIsStarting(true);
        setError(null);
        isStoppingRef.current = false;

        if (clip) {
            URL.revokeObjectURL(clip.url);
            setClip(null);
            setStatus("idle");
        }

        const streamsToCleanup: MediaStream[] = [];

        try {
            let screenStream: MediaStream | null = null;
            let camStream: MediaStream | null = null;
            let micStream: MediaStream | null = null;

            const numericFps = Number(fps);

            if (captureMode === "screen" || captureMode === "screen-webcam") {
                if (!screenSupported) {
                    throw new Error("Screen capture is not supported in this browser.");
                }
                screenStream = await navigator.mediaDevices.getDisplayMedia({
                    video: { frameRate: { ideal: numericFps } },
                    audio: includeSystemAudio,
                });
                streamsToCleanup.push(screenStream);
            }

            if (captureMode === "webcam" || captureMode === "screen-webcam") {
                if (!webcamSupported) {
                    throw new Error("Webcam access is not supported in this browser.");
                }
                camStream = await navigator.mediaDevices.getUserMedia({
                    video: {
                        deviceId: selectedCamId ? { exact: selectedCamId } : undefined,
                        width: { ideal: captureMode === "webcam" ? 1280 : 640 },
                        height: { ideal: captureMode === "webcam" ? 720 : 360 },
                        frameRate: { ideal: numericFps },
                    },
                    audio: false,
                });
                streamsToCleanup.push(camStream);
            }

            if (includeMic && webcamSupported) {
                try {
                    micStream = await navigator.mediaDevices.getUserMedia({
                        audio: {
                            deviceId: selectedMicId ? { exact: selectedMicId } : undefined,
                            echoCancellation: true,
                            noiseSuppression: true,
                        },
                        video: false,
                    });
                    streamsToCleanup.push(micStream);
                } catch {
                    toast("Microphone unavailable — recording without mic audio.");
                }
            }

            void refreshDevices();

            // Build video track (direct or Canvas PiP compositor)
            let outputVideoStream: MediaStream;
            if (captureMode === "screen-webcam" && screenStream && camStream) {
                const screenVideo = document.createElement("video");
                screenVideo.srcObject = screenStream;
                screenVideo.muted = true;
                screenVideo.playsInline = true;
                await screenVideo.play();

                const camVideo = document.createElement("video");
                camVideo.srcObject = camStream;
                camVideo.muted = true;
                camVideo.playsInline = true;
                await camVideo.play();

                const settings = screenStream.getVideoTracks()[0]?.getSettings();
                const canvasW = settings?.width || screenVideo.videoWidth || 1280;
                const canvasH = settings?.height || screenVideo.videoHeight || 720;

                const canvas = document.createElement("canvas");
                canvas.width = canvasW;
                canvas.height = canvasH;
                const ctx = canvas.getContext("2d");
                if (!ctx) {
                    throw new Error("Canvas 2D context is unavailable for PiP compositing.");
                }

                const drawFrame = () => {
                    ctx.fillStyle = "#000000";
                    ctx.fillRect(0, 0, canvasW, canvasH);
                    if (screenVideo.readyState >= 2) {
                        ctx.drawImage(screenVideo, 0, 0, canvasW, canvasH);
                    }
                    if (camVideo.readyState >= 2) {
                        const rect = computePipRect(
                            canvasW,
                            canvasH,
                            camVideo.videoWidth || 640,
                            camVideo.videoHeight || 360,
                            pipCorner,
                            pipSize,
                            pipShape,
                        );
                        ctx.save();
                        drawRoundedRectPath(
                            ctx,
                            rect.x,
                            rect.y,
                            rect.width,
                            rect.height,
                            rect.radius,
                        );
                        ctx.clip();

                        const drawCam = (dx: number, dy: number) => {
                            if (
                                pipShape === "circle" &&
                                camVideo.videoWidth > 0 &&
                                camVideo.videoHeight > 0
                            ) {
                                const side = Math.min(camVideo.videoWidth, camVideo.videoHeight);
                                const sx = (camVideo.videoWidth - side) / 2;
                                const sy = (camVideo.videoHeight - side) / 2;
                                ctx.drawImage(
                                    camVideo,
                                    sx,
                                    sy,
                                    side,
                                    side,
                                    dx,
                                    dy,
                                    rect.width,
                                    rect.height,
                                );
                            } else {
                                ctx.drawImage(camVideo, dx, dy, rect.width, rect.height);
                            }
                        };

                        if (mirrorWebcam) {
                            ctx.translate(rect.x + rect.width, rect.y);
                            ctx.scale(-1, 1);
                            drawCam(0, 0);
                        } else {
                            drawCam(rect.x, rect.y);
                        }
                        ctx.restore();

                        // Subtle border around PiP
                        ctx.save();
                        drawRoundedRectPath(
                            ctx,
                            rect.x,
                            rect.y,
                            rect.width,
                            rect.height,
                            rect.radius,
                        );
                        ctx.strokeStyle = "rgba(255,255,255,0.75)";
                        ctx.lineWidth = 3;
                        ctx.stroke();
                        ctx.restore();
                    }
                };

                drawFrame();
                compositorTimerRef.current = window.setInterval(
                    drawFrame,
                    Math.max(16, Math.round(1000 / numericFps)),
                );
                outputVideoStream = canvas.captureStream(numericFps);
                streamsToCleanup.push(outputVideoStream);
            } else if (captureMode === "screen" && screenStream) {
                outputVideoStream = screenStream;
            } else if (camStream) {
                outputVideoStream = camStream;
            } else {
                throw new Error("No video capture source was initialized.");
            }

            // Mix system + mic audio tracks when both exist
            const finalTracks: MediaStreamTrack[] = [...outputVideoStream.getVideoTracks()];
            const audioSources: MediaStream[] = [];
            if (screenStream && screenStream.getAudioTracks().length > 0) {
                audioSources.push(new MediaStream(screenStream.getAudioTracks()));
            }
            if (micStream && micStream.getAudioTracks().length > 0) {
                audioSources.push(new MediaStream(micStream.getAudioTracks()));
            }

            if (audioSources.length === 1) {
                finalTracks.push(...audioSources[0].getAudioTracks());
            } else if (audioSources.length > 1) {
                const AudioCtx =
                    window.AudioContext ||
                    (window as unknown as { webkitAudioContext: typeof AudioContext })
                        .webkitAudioContext;
                const ctx = new AudioCtx();
                audioContextRef.current = ctx;
                if (ctx.state === "suspended") {
                    await ctx.resume().catch(() => undefined);
                }
                const dest = ctx.createMediaStreamDestination();
                for (const srcStream of audioSources) {
                    const node = ctx.createMediaStreamSource(srcStream);
                    node.connect(dest);
                }
                finalTracks.push(...dest.stream.getAudioTracks());
            }

            const combinedStream = new MediaStream(finalTracks);
            activeStreamsRef.current = streamsToCleanup;

            if (liveVideoRef.current) {
                liveVideoRef.current.srcObject = outputVideoStream;
                void liveVideoRef.current.play().catch(() => undefined);
            }

            // Stop gracefully if user clicks browser's native "Stop sharing" button
            const primaryScreenTrack = screenStream?.getVideoTracks()[0];
            if (primaryScreenTrack) {
                primaryScreenTrack.addEventListener(
                    "ended",
                    () => {
                        stopRecording();
                    },
                    { once: true },
                );
            }

            // Optional countdown before MediaRecorder starts
            const waitSec = Number(countdownSec);
            if (waitSec > 0) {
                setStatus("countdown");
                setCountdownLeft(waitSec);
                const completed = await new Promise<boolean>((resolve) => {
                    let settled = false;
                    let remaining = waitSec;
                    const finish = (ok: boolean) => {
                        if (settled) {
                            return;
                        }
                        settled = true;
                        if (countdownTimerRef.current !== null) {
                            window.clearInterval(countdownTimerRef.current);
                            countdownTimerRef.current = null;
                        }
                        countdownCancelRef.current = null;
                        resolve(ok);
                    };
                    countdownCancelRef.current = () => finish(false);
                    countdownTimerRef.current = window.setInterval(() => {
                        remaining -= 1;
                        setCountdownLeft(remaining);
                        if (remaining <= 0) {
                            finish(true);
                        }
                    }, 1000);
                });
                if (
                    !completed ||
                    !mountedRef.current ||
                    primaryScreenTrack?.readyState === "ended"
                ) {
                    cleanupMediaResources();
                    if (mountedRef.current) {
                        setStatus("idle");
                    }
                    return;
                }
            } else if (!mountedRef.current || primaryScreenTrack?.readyState === "ended") {
                cleanupMediaResources();
                if (mountedRef.current) {
                    setStatus("idle");
                }
                return;
            }

            const mimeType = pickSupportedVideoMimeType(
                typeof MediaRecorder !== "undefined" ? MediaRecorder.isTypeSupported : undefined,
            );
            const bitrate = VIDEO_BITRATE_PRESETS[qualityPreset];
            const recorderOptions: MediaRecorderOptions = {
                videoBitsPerSecond: bitrate.videoBitsPerSecond,
                audioBitsPerSecond: bitrate.audioBitsPerSecond,
            };
            if (mimeType) {
                recorderOptions.mimeType = mimeType;
            }

            const recorder = new MediaRecorder(combinedStream, recorderOptions);
            recorderRef.current = recorder;
            chunksRef.current = [];
            accumulatedMsRef.current = 0;
            startEpochRef.current = Date.now();
            setElapsedSec(0);

            recorder.ondataavailable = (event) => {
                if (event.data && event.data.size > 0) {
                    chunksRef.current.push(event.data);
                }
            };

            recorder.onstop = () => {
                const totalSec =
                    (accumulatedMsRef.current +
                        (startEpochRef.current > 0 ? Date.now() - startEpochRef.current : 0)) /
                    1000;
                const finalMime = recorder.mimeType || mimeType || "video/webm";
                const blob = new Blob(chunksRef.current, { type: finalMime });
                const ext = videoExtensionFromMime(finalMime);

                cleanupMediaResources();
                recorderRef.current = null;
                isStoppingRef.current = false;

                if (!mountedRef.current) {
                    return;
                }

                if (blob.size > 0) {
                    const url = URL.createObjectURL(blob);
                    const duration = Math.max(0.1, Number(totalSec.toFixed(2)));
                    setClip({
                        blob,
                        url,
                        mimeType: finalMime,
                        extension: ext,
                        durationSec: duration,
                    });
                    setTrimRange([0, duration]);
                    setTrimEnabled(false);
                    setStatus("recorded");
                    toast.success("Recording saved locally");
                } else {
                    setStatus("idle");
                }
            };

            recorder.start(500);
            setStatus("recording");
            clockTimerRef.current = window.setInterval(() => {
                const runningMs =
                    accumulatedMsRef.current +
                    (startEpochRef.current > 0 ? Date.now() - startEpochRef.current : 0);
                setElapsedSec(runningMs / 1000);
            }, 100);
        } catch (err) {
            for (const stream of streamsToCleanup) {
                for (const track of stream.getTracks()) {
                    track.stop();
                }
            }
            cleanupMediaResources();
            setStatus("idle");
            const msg =
                err instanceof DOMException && err.name === "NotAllowedError"
                    ? "Screen or camera permission was dismissed."
                    : err instanceof Error
                      ? err.message
                      : "Could not start recording.";
            setError(msg);
            toast.error(msg);
        } finally {
            startingRef.current = false;
            if (mountedRef.current) {
                setIsStarting(false);
            }
        }
    };

    const handlePauseResume = () => {
        const recorder = recorderRef.current;
        if (!recorder) {
            return;
        }
        if (recorder.state === "recording") {
            recorder.pause();
            accumulatedMsRef.current += Date.now() - startEpochRef.current;
            startEpochRef.current = 0;
            setStatus("paused");
        } else if (recorder.state === "paused") {
            recorder.resume();
            startEpochRef.current = Date.now();
            setStatus("recording");
        }
    };

    const handleDiscard = () => {
        abortExportRef.current?.abort();
        if (clip) {
            URL.revokeObjectURL(clip.url);
            setClip(null);
        }
        setStatus("idle");
        setElapsedSec(0);
        setError(null);
    };

    const handleExportMp4 = async () => {
        if (!clip || exportPhase !== null) {
            return;
        }
        abortExportRef.current?.abort();
        const controller = new AbortController();
        abortExportRef.current = controller;
        setError(null);
        setExportPhase("loading");
        setExportProgress(0);

        try {
            const exported = await exportScreenRecordingToMp4(
                {
                    blob: clip.blob,
                    mimeType: clip.mimeType,
                    durationSec: clip.durationSec,
                    trimStart: trimEnabled ? trimRange[0] : undefined,
                    trimEnd: trimEnabled ? trimRange[1] : undefined,
                },
                {
                    onPhase: setExportPhase,
                    onProgress: setExportProgress,
                    onDetail: setExportDetail,
                },
                controller.signal,
            );
            downloadBlob(exported.blob, exported.fileName);
            toast.success("MP4 downloaded");
        } catch (err) {
            if (err instanceof DOMException && err.name === "AbortError") {
                toast("MP4 conversion cancelled");
            } else {
                const msg = err instanceof Error ? err.message : "Could not convert to MP4.";
                setError(msg);
                toast.error(msg);
            }
        } finally {
            setExportPhase(null);
            setExportDetail(undefined);
        }
    };

    return (
        <Container size="lg" py="md">
            <Helmet>
                <title>Screen &amp; Webcam Recorder — Local Tools</title>
                <meta
                    name="description"
                    content="Record your screen, browser tab, or webcam with Picture-in-Picture and microphone audio locally in your browser."
                />
            </Helmet>

            <Stack gap="lg">
                <Group justify="space-between" align="flex-start" wrap="wrap">
                    <div>
                        <Title order={2}>Screen &amp; Webcam Recorder</Title>
                        <Text c="dimmed" size="sm" mt={4}>
                            Capture your screen, window, or webcam with optional Picture-in-Picture
                            and mixed mic + system audio.
                        </Text>
                    </div>
                    <Badge
                        variant="light"
                        color="teal"
                        size="lg"
                        leftSection={<IconShieldCheck size={14} />}
                    >
                        100% Local · No Upload
                    </Badge>
                </Group>

                {!screenSupported && (
                    <Alert
                        color="yellow"
                        icon={<IconAlertCircle size={18} />}
                        title="Screen capture unavailable in this browser"
                    >
                        Desktop browsers (Chrome, Edge, Firefox, Safari) support screen recording
                        via <code>getDisplayMedia</code>. You can still use Webcam Only mode if a
                        camera is available.
                    </Alert>
                )}

                {error && (
                    <Alert
                        color="red"
                        icon={<IconAlertCircle size={18} />}
                        title="Recorder notice"
                        withCloseButton
                        onClose={() => setError(null)}
                    >
                        {error}
                    </Alert>
                )}

                <Grid>
                    <Grid.Col span={{ base: 12, md: 5 }}>
                        <Card withBorder radius="md" p="md">
                            <Stack gap="sm">
                                <Text fw={600}>Capture setup</Text>

                                <SegmentedControl
                                    fullWidth
                                    value={captureMode}
                                    onChange={(val) => setCaptureMode(val as ScreenCaptureMode)}
                                    disabled={isBusy}
                                    data={[
                                        {
                                            value: "screen",
                                            label: "Screen",
                                            disabled: !screenSupported,
                                        },
                                        {
                                            value: "screen-webcam",
                                            label: "Screen + Cam",
                                            disabled: !screenSupported || !webcamSupported,
                                        },
                                        {
                                            value: "webcam",
                                            label: "Webcam",
                                            disabled: !webcamSupported,
                                        },
                                    ]}
                                />

                                {captureMode !== "webcam" && (
                                    <Switch
                                        label="Capture system / tab audio"
                                        description="Browser prompt must also enable audio sharing"
                                        checked={includeSystemAudio}
                                        onChange={(e) =>
                                            setIncludeSystemAudio(e.currentTarget.checked)
                                        }
                                        disabled={isBusy}
                                    />
                                )}

                                <Switch
                                    label="Capture microphone"
                                    checked={includeMic}
                                    onChange={(e) => setIncludeMic(e.currentTarget.checked)}
                                    disabled={isBusy || !webcamSupported}
                                />

                                {includeMic && micDevices.length > 0 && (
                                    <Select
                                        label="Microphone"
                                        value={selectedMicId}
                                        onChange={(val) => setSelectedMicId(val ?? "")}
                                        data={[
                                            { value: "", label: "Default microphone" },
                                            ...micDevices.map((d) => ({
                                                value: d.deviceId,
                                                label: d.label,
                                            })),
                                        ]}
                                        disabled={isBusy}
                                    />
                                )}

                                {captureMode !== "screen" && camDevices.length > 0 && (
                                    <Select
                                        label="Camera"
                                        value={selectedCamId}
                                        onChange={(val) => setSelectedCamId(val ?? "")}
                                        data={[
                                            { value: "", label: "Default camera" },
                                            ...camDevices.map((d) => ({
                                                value: d.deviceId,
                                                label: d.label,
                                            })),
                                        ]}
                                        disabled={isBusy}
                                    />
                                )}

                                {captureMode === "screen-webcam" && (
                                    <>
                                        <Group grow>
                                            <Select
                                                label="PiP corner"
                                                value={pipCorner}
                                                onChange={(val) =>
                                                    val && setPipCorner(val as PipCorner)
                                                }
                                                data={[
                                                    {
                                                        value: "bottom-right",
                                                        label: "Bottom right",
                                                    },
                                                    { value: "bottom-left", label: "Bottom left" },
                                                    { value: "top-right", label: "Top right" },
                                                    { value: "top-left", label: "Top left" },
                                                ]}
                                                disabled={isBusy}
                                                allowDeselect={false}
                                            />
                                            <Select
                                                label="PiP size"
                                                value={pipSize}
                                                onChange={(val) =>
                                                    val && setPipSize(val as PipSize)
                                                }
                                                data={[
                                                    { value: "small", label: "Small" },
                                                    { value: "medium", label: "Medium" },
                                                    { value: "large", label: "Large" },
                                                ]}
                                                disabled={isBusy}
                                                allowDeselect={false}
                                            />
                                        </Group>
                                        <Group justify="space-between">
                                            <SegmentedControl
                                                size="xs"
                                                value={pipShape}
                                                onChange={(val) => setPipShape(val as PipShape)}
                                                disabled={isBusy}
                                                data={[
                                                    { value: "rounded", label: "Rounded" },
                                                    { value: "circle", label: "Circle" },
                                                ]}
                                            />
                                            <Switch
                                                size="xs"
                                                label="Mirror cam"
                                                checked={mirrorWebcam}
                                                onChange={(e) =>
                                                    setMirrorWebcam(e.currentTarget.checked)
                                                }
                                                disabled={isBusy}
                                            />
                                        </Group>
                                    </>
                                )}

                                <Group grow>
                                    <Select
                                        label="Frame rate"
                                        value={fps}
                                        onChange={(val) => val && setFps(val as "30" | "60")}
                                        data={[
                                            { value: "30", label: "30 fps" },
                                            { value: "60", label: "60 fps" },
                                        ]}
                                        disabled={isBusy}
                                        allowDeselect={false}
                                    />
                                    <Select
                                        label="Countdown"
                                        value={countdownSec}
                                        onChange={(val) =>
                                            val && setCountdownSec(val as "0" | "3" | "5")
                                        }
                                        data={[
                                            { value: "0", label: "Instant" },
                                            { value: "3", label: "3 seconds" },
                                            { value: "5", label: "5 seconds" },
                                        ]}
                                        disabled={isBusy}
                                        allowDeselect={false}
                                    />
                                </Group>

                                <Select
                                    label="Video quality"
                                    value={qualityPreset}
                                    onChange={(val) =>
                                        val && setQualityPreset(val as VideoQualityPreset)
                                    }
                                    data={(
                                        Object.keys(VIDEO_BITRATE_PRESETS) as VideoQualityPreset[]
                                    ).map((key) => ({
                                        value: key,
                                        label: VIDEO_BITRATE_PRESETS[key].label,
                                    }))}
                                    disabled={isBusy}
                                    allowDeselect={false}
                                />
                            </Stack>
                        </Card>
                    </Grid.Col>

                    <Grid.Col span={{ base: 12, md: 7 }}>
                        <Card withBorder radius="md" p="md">
                            <Stack gap="md">
                                <Group justify="space-between" align="center">
                                    <Group gap="xs">
                                        {status === "recording" && (
                                            <Badge color="red" variant="filled">
                                                REC
                                            </Badge>
                                        )}
                                        {status === "paused" && (
                                            <Badge color="yellow" variant="filled">
                                                PAUSED
                                            </Badge>
                                        )}
                                        {status === "countdown" && (
                                            <Badge color="blue" variant="filled">
                                                Starting in {countdownLeft}…
                                            </Badge>
                                        )}
                                        {status === "recorded" && (
                                            <Badge color="teal" variant="light">
                                                Recorded
                                            </Badge>
                                        )}
                                        <Text fw={600} ff="monospace">
                                            {formatRecordingClock(
                                                clip ? clip.durationSec : elapsedSec,
                                            )}
                                        </Text>
                                    </Group>

                                    <Group gap="xs">
                                        {status === "idle" || status === "recorded" ? (
                                            <Button
                                                color="red"
                                                leftSection={<IconPlayerRecord size={16} />}
                                                onClick={beginCapture}
                                                loading={isStarting}
                                                disabled={
                                                    isStarting ||
                                                    exportPhase !== null ||
                                                    (!screenSupported && !webcamSupported)
                                                }
                                            >
                                                {clip ? "Record new" : "Start recording"}
                                            </Button>
                                        ) : null}

                                        {status === "countdown" && (
                                            <Button
                                                variant="light"
                                                color="gray"
                                                onClick={stopRecording}
                                            >
                                                Cancel
                                            </Button>
                                        )}

                                        {isRecordingOrPaused && (
                                            <>
                                                <Button
                                                    variant="light"
                                                    color="yellow"
                                                    leftSection={
                                                        status === "paused" ? (
                                                            <IconPlayerPlay size={16} />
                                                        ) : (
                                                            <IconPlayerPause size={16} />
                                                        )
                                                    }
                                                    onClick={handlePauseResume}
                                                >
                                                    {status === "paused" ? "Resume" : "Pause"}
                                                </Button>
                                                <Button
                                                    color="dark"
                                                    leftSection={<IconPlayerStop size={16} />}
                                                    onClick={stopRecording}
                                                >
                                                    Stop
                                                </Button>
                                            </>
                                        )}
                                    </Group>
                                </Group>

                                <Box
                                    style={{
                                        background: "#0d0f12",
                                        borderRadius: "var(--mantine-radius-md)",
                                        overflow: "hidden",
                                        minHeight: 300,
                                        display: "flex",
                                        alignItems: "center",
                                        justifyContent: "center",
                                        position: "relative",
                                    }}
                                >
                                    {clip ? (
                                        <video
                                            controls
                                            src={clip.url}
                                            style={{ width: "100%", maxHeight: 420 }}
                                        />
                                    ) : (
                                        <>
                                            <video
                                                ref={liveVideoRef}
                                                muted
                                                playsInline
                                                style={{
                                                    width: "100%",
                                                    maxHeight: 420,
                                                    display:
                                                        isRecordingOrPaused ||
                                                        status === "countdown"
                                                            ? "block"
                                                            : "none",
                                                }}
                                            />
                                            {status === "idle" && (
                                                <Stack align="center" gap="xs" p="xl">
                                                    {captureMode === "webcam" ? (
                                                        <IconCamera size={44} color="#868e96" />
                                                    ) : (
                                                        <IconScreenShare
                                                            size={44}
                                                            color="#868e96"
                                                        />
                                                    )}
                                                    <Text size="sm" c="dimmed" ta="center">
                                                        Click &ldquo;Start recording&rdquo; to
                                                        select a screen, window, or tab. Everything
                                                        stays in your browser memory.
                                                    </Text>
                                                </Stack>
                                            )}
                                        </>
                                    )}
                                </Box>

                                {exportPhase && (
                                    <MediaProgress
                                        label={EXPORT_PHASE_LABELS[exportPhase]}
                                        value={exportProgress}
                                        detail={exportDetail}
                                        onCancel={() => abortExportRef.current?.abort()}
                                    />
                                )}

                                {clip && (
                                    <Stack gap="sm">
                                        <Group justify="space-between" wrap="wrap">
                                            <Text size="xs" c="dimmed">
                                                Recorded {clip.extension.toUpperCase()} ·{" "}
                                                {formatFileSize(clip.blob.size)} ·{" "}
                                                {formatAudioTimestamp(clip.durationSec)}
                                            </Text>
                                            <Button
                                                size="xs"
                                                variant="subtle"
                                                color="red"
                                                leftSection={<IconTrash size={14} />}
                                                onClick={handleDiscard}
                                                disabled={exportPhase !== null}
                                            >
                                                Discard
                                            </Button>
                                        </Group>

                                        <Switch
                                            size="xs"
                                            label="Trim start / end when exporting to MP4"
                                            checked={trimEnabled}
                                            onChange={(e) =>
                                                setTrimEnabled(e.currentTarget.checked)
                                            }
                                            disabled={exportPhase !== null}
                                        />

                                        {trimEnabled && (
                                            <RangeSlider
                                                min={0}
                                                max={Math.max(0.2, clip.durationSec)}
                                                step={0.1}
                                                minRange={0.1}
                                                value={trimRange}
                                                onChange={setTrimRange}
                                                label={formatAudioTimestamp}
                                                disabled={exportPhase !== null}
                                            />
                                        )}

                                        <Group grow>
                                            <Button
                                                variant="light"
                                                leftSection={<IconDownload size={16} />}
                                                onClick={() =>
                                                    downloadBlob(
                                                        clip.blob,
                                                        buildScreenRecordingFileName(
                                                            clip.extension,
                                                        ),
                                                    )
                                                }
                                                disabled={exportPhase !== null}
                                            >
                                                Instant download ({clip.extension.toUpperCase()})
                                            </Button>
                                            <Button
                                                leftSection={<IconMovie size={16} />}
                                                onClick={handleExportMp4}
                                                loading={exportPhase !== null}
                                                disabled={exportPhase !== null}
                                            >
                                                Convert &amp; download MP4
                                            </Button>
                                        </Group>
                                    </Stack>
                                )}
                            </Stack>
                        </Card>
                    </Grid.Col>
                </Grid>
            </Stack>
        </Container>
    );
}

export default ScreenRecorder;
