import {
    Alert,
    Badge,
    Button,
    Card,
    Container,
    Group,
    Progress,
    RangeSlider,
    Select,
    Stack,
    Text,
} from "@mantine/core";
import {
    IconAlertCircle,
    IconDownload,
    IconMicrophone,
    IconPlayerPause,
    IconPlayerPlay,
    IconPlayerRecord,
    IconPlayerStop,
    IconScissors,
    IconShieldCheck,
    IconTrash,
} from "@tabler/icons-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Helmet } from "react-helmet-async";
import toast from "react-hot-toast";

import WaveformCanvas from "../../components/tools/VoiceRecorder/WaveformCanvas";
import type { AudioFormatId } from "../../types/audioExtractor";
import type {
    MicrophoneDevice,
    RecordedClip,
    RecordingStatus,
    VoiceExportPhase,
} from "../../types/voiceRecorder";
import {
    AUDIO_FORMATS,
    formatAudioTimestamp,
    formatFileSize,
    getAudioFormat,
} from "../../utils/audioExtractorUtils";
import { downloadBlob } from "../../utils/downloadFile";
import { exportRecordedVoice } from "../../utils/voiceRecorderExport";
import {
    buildRecordingFileName,
    clampTrimRange,
    extractWaveformPeaks,
    formatRecordingClock,
    MIN_VOICE_TRIM_DURATION,
    normalizeMediaDevices,
    pickSupportedRecordingMimeType,
} from "../../utils/voiceRecorderUtils";

const LIVE_BAR_COUNT = 72;
const STATIC_BAR_COUNT = 96;
const IDLE_BARS = Array.from({ length: LIVE_BAR_COUNT }, () => 0.06);

function VoiceRecorder() {
    const [status, setStatus] = useState<RecordingStatus>("idle");
    const [isStarting, setIsStarting] = useState(false);
    const [elapsedSec, setElapsedSec] = useState(0);
    const [liveBars, setLiveBars] = useState<number[]>(IDLE_BARS);
    const [clip, setClip] = useState<RecordedClip | null>(null);
    const [trimRange, setTrimRange] = useState<[number, number]>([0, 0]);
    const [playheadSec, setPlayheadSec] = useState(0);
    const [isPlaying, setIsPlaying] = useState(false);

    const [devices, setDevices] = useState<MicrophoneDevice[]>([]);
    const [selectedDeviceId, setSelectedDeviceId] = useState<string>("");
    const [micError, setMicError] = useState<string | null>(null);

    const [formatId, setFormatId] = useState<AudioFormatId>("wav");
    const [quality, setQuality] = useState<string>("");
    const [exportPhase, setExportPhase] = useState<VoiceExportPhase>("idle");
    const [exportProgress, setExportProgress] = useState(0);

    const mediaRecorderRef = useRef<MediaRecorder | null>(null);
    const streamRef = useRef<MediaStream | null>(null);
    const audioContextRef = useRef<AudioContext | null>(null);
    const analyserRef = useRef<AnalyserNode | null>(null);
    const chunksRef = useRef<Blob[]>([]);
    const rafRef = useRef<number | null>(null);
    const timerStartRef = useRef<number>(0);
    const accumulatedMsRef = useRef<number>(0);
    const audioElRef = useRef<HTMLAudioElement | null>(null);
    const exportAbortRef = useRef<AbortController | null>(null);
    const clipUrlRef = useRef<string | null>(null);
    const mountedRef = useRef(true);
    const startingRef = useRef(false);

    const selectedFormat = useMemo(() => getAudioFormat(formatId), [formatId]);

    const releaseCaptureResources = useCallback((detachRecorder = false) => {
        if (rafRef.current !== null) {
            cancelAnimationFrame(rafRef.current);
            rafRef.current = null;
        }
        if (detachRecorder && mediaRecorderRef.current) {
            mediaRecorderRef.current.ondataavailable = null;
            mediaRecorderRef.current.onstop = null;
        }
        if (streamRef.current) {
            for (const track of streamRef.current.getTracks()) {
                track.stop();
            }
            streamRef.current = null;
        }
        if (audioContextRef.current) {
            audioContextRef.current.close().catch(() => undefined);
            audioContextRef.current = null;
        }
        analyserRef.current = null;
        mediaRecorderRef.current = null;
    }, []);

    const refreshMicrophones = useCallback(async () => {
        if (typeof navigator === "undefined" || !navigator.mediaDevices?.enumerateDevices) {
            return;
        }
        try {
            const list = await navigator.mediaDevices.enumerateDevices();
            const mics = normalizeMediaDevices(list, "audioinput", "Microphone");
            setDevices(mics);
            setSelectedDeviceId((prev) =>
                prev && !mics.some((device) => device.deviceId === prev) ? "" : prev,
            );
        } catch {
            // Permission may not be granted yet; ignore silently.
        }
    }, []);

    useEffect(() => {
        mountedRef.current = true;
        refreshMicrophones().catch(() => undefined);
        return () => {
            mountedRef.current = false;
            exportAbortRef.current?.abort();
            releaseCaptureResources(true);
            if (clipUrlRef.current) {
                URL.revokeObjectURL(clipUrlRef.current);
                clipUrlRef.current = null;
            }
        };
    }, [refreshMicrophones, releaseCaptureResources]);

    const handleFormatChange = (nextValue: string | null) => {
        if (!nextValue) {
            return;
        }
        const nextId = nextValue as AudioFormatId;
        const nextFormat = getAudioFormat(nextId);
        setFormatId(nextId);
        setQuality(nextFormat.defaultQuality);
    };

    const startMeterLoop = useCallback(() => {
        const tick = () => {
            const analyser = analyserRef.current;
            const recorder = mediaRecorderRef.current;
            if (!analyser || !recorder) {
                return;
            }

            if (recorder.state === "recording") {
                const nowMs =
                    accumulatedMsRef.current + (performance.now() - timerStartRef.current);
                setElapsedSec(nowMs / 1000);

                const data = new Uint8Array(analyser.fftSize);
                analyser.getByteTimeDomainData(data);
                let sumSquares = 0;
                for (let index = 0; index < data.length; index += 1) {
                    const centered = (data[index] - 128) / 128;
                    sumSquares += centered * centered;
                }
                const rms = Math.sqrt(sumSquares / data.length);
                const level = Math.min(1, Math.max(0.06, rms * 3.8));

                setLiveBars((previous) => [...previous.slice(1), level]);
            }

            rafRef.current = requestAnimationFrame(tick);
        };

        rafRef.current = requestAnimationFrame(tick);
    }, []);

    const finalizeRecording = useCallback(
        async (blob: Blob, fallbackDurationSec: number, mimeType: string) => {
            if (!mountedRef.current) {
                return;
            }
            if (clipUrlRef.current) {
                URL.revokeObjectURL(clipUrlRef.current);
            }
            const url = URL.createObjectURL(blob);
            clipUrlRef.current = url;

            let duration = fallbackDurationSec;
            let sampleRate = 48000;
            let channelCount = 1;
            let channels: Float32Array[] | null = null;
            let peaks = Array.from({ length: STATIC_BAR_COUNT }, () => 0.25);

            try {
                const AudioCtx =
                    window.AudioContext ||
                    (window as unknown as { webkitAudioContext?: typeof AudioContext })
                        .webkitAudioContext;
                if (AudioCtx) {
                    const decodeCtx = new AudioCtx();
                    try {
                        const arrayBuffer = await blob.arrayBuffer();
                        const decoded = await decodeCtx.decodeAudioData(arrayBuffer);
                        duration = decoded.duration || fallbackDurationSec;
                        sampleRate = decoded.sampleRate;
                        channelCount = decoded.numberOfChannels;
                        channels = Array.from({ length: decoded.numberOfChannels }, (_, index) =>
                            decoded.getChannelData(index).slice(),
                        );
                        peaks = extractWaveformPeaks(channels[0], STATIC_BAR_COUNT);
                    } finally {
                        await decodeCtx.close().catch(() => undefined);
                    }
                }
            } catch {
                // Keep MediaRecorder blob & fallback duration if decodeAudioData fails.
            }

            if (!mountedRef.current) {
                URL.revokeObjectURL(url);
                if (clipUrlRef.current === url) {
                    clipUrlRef.current = null;
                }
                return;
            }

            const safeDuration = Math.max(MIN_VOICE_TRIM_DURATION, duration);
            setClip({
                blob,
                url,
                mimeType: mimeType || blob.type || "audio/webm",
                duration: safeDuration,
                peaks,
                sampleRate,
                channelCount,
                channels,
            });
            setTrimRange([0, safeDuration]);
            setPlayheadSec(0);
            setStatus("recorded");
        },
        [],
    );

    const handleStartRecording = async () => {
        if (startingRef.current || status !== "idle") {
            return;
        }
        setMicError(null);

        if (typeof navigator === "undefined" || !navigator.mediaDevices?.getUserMedia) {
            setMicError("Your browser does not support microphone recording.");
            return;
        }
        if (typeof MediaRecorder === "undefined") {
            setMicError("MediaRecorder is unavailable in this browser.");
            return;
        }

        startingRef.current = true;
        setIsStarting(true);

        try {
            const audioConstraints: MediaTrackConstraints = selectedDeviceId
                ? { deviceId: { exact: selectedDeviceId } }
                : { echoCancellation: true, noiseSuppression: true };
            const stream = await navigator.mediaDevices.getUserMedia({ audio: audioConstraints });
            if (!mountedRef.current) {
                for (const track of stream.getTracks()) {
                    track.stop();
                }
                return;
            }
            streamRef.current = stream;

            await refreshMicrophones();
            if (!mountedRef.current) {
                releaseCaptureResources(true);
                return;
            }

            const mimeType = pickSupportedRecordingMimeType((candidate) =>
                MediaRecorder.isTypeSupported(candidate),
            );
            const recorder = mimeType
                ? new MediaRecorder(stream, { mimeType })
                : new MediaRecorder(stream);

            chunksRef.current = [];
            accumulatedMsRef.current = 0;
            timerStartRef.current = performance.now();
            setElapsedSec(0);
            setLiveBars(IDLE_BARS);

            recorder.ondataavailable = (event) => {
                if (event.data && event.data.size > 0) {
                    chunksRef.current.push(event.data);
                }
            };

            recorder.onstop = () => {
                if (timerStartRef.current > 0) {
                    accumulatedMsRef.current += performance.now() - timerStartRef.current;
                    timerStartRef.current = 0;
                }
                const totalSec = accumulatedMsRef.current / 1000;
                const finalMime = recorder.mimeType || mimeType || "audio/webm";
                const recordedBlob = new Blob(chunksRef.current, { type: finalMime });
                chunksRef.current = [];
                releaseCaptureResources();
                if (!mountedRef.current) {
                    return;
                }
                finalizeRecording(recordedBlob, totalSec, finalMime).catch(() => {
                    toast.error("Could not process the recorded audio.");
                    setStatus("idle");
                });
            };

            const AudioCtx =
                window.AudioContext ||
                (window as unknown as { webkitAudioContext?: typeof AudioContext })
                    .webkitAudioContext;
            if (AudioCtx) {
                const ctx = new AudioCtx();
                if (ctx.state === "suspended") {
                    void ctx.resume().catch(() => undefined);
                }
                const source = ctx.createMediaStreamSource(stream);
                const analyser = ctx.createAnalyser();
                analyser.fftSize = 1024;
                source.connect(analyser);
                audioContextRef.current = ctx;
                analyserRef.current = analyser;
            }

            mediaRecorderRef.current = recorder;
            recorder.start(100);
            setStatus("recording");
            startMeterLoop();
        } catch (error) {
            releaseCaptureResources();
            if (!mountedRef.current) {
                return;
            }
            const message =
                error instanceof DOMException && error.name === "NotAllowedError"
                    ? "Microphone permission was denied. Allow microphone access in your browser settings and try again."
                    : error instanceof Error
                      ? error.message
                      : "Unable to access microphone.";
            setMicError(message);
        } finally {
            startingRef.current = false;
            if (mountedRef.current) {
                setIsStarting(false);
            }
        }
    };

    const handlePauseResume = () => {
        const recorder = mediaRecorderRef.current;
        if (!recorder) {
            return;
        }
        if (recorder.state === "recording") {
            if (timerStartRef.current > 0) {
                accumulatedMsRef.current += performance.now() - timerStartRef.current;
                timerStartRef.current = 0;
            }
            recorder.pause();
            setStatus("paused");
        } else if (recorder.state === "paused") {
            timerStartRef.current = performance.now();
            recorder.resume();
            setStatus("recording");
        }
    };

    const handleStopRecording = () => {
        const recorder = mediaRecorderRef.current;
        if (!recorder) {
            return;
        }
        if (recorder.state === "recording" && timerStartRef.current > 0) {
            accumulatedMsRef.current += performance.now() - timerStartRef.current;
            timerStartRef.current = 0;
        }
        if (recorder.state !== "inactive") {
            recorder.stop();
        }
    };

    const handleDiscard = () => {
        exportAbortRef.current?.abort();
        releaseCaptureResources();
        if (audioElRef.current) {
            audioElRef.current.pause();
        }
        if (clipUrlRef.current) {
            URL.revokeObjectURL(clipUrlRef.current);
            clipUrlRef.current = null;
        }
        setClip(null);
        setElapsedSec(0);
        setTrimRange([0, 0]);
        setPlayheadSec(0);
        setIsPlaying(false);
        setLiveBars(IDLE_BARS);
        setExportPhase("idle");
        setExportProgress(0);
        setStatus("idle");
    };

    const handleTogglePlayback = () => {
        const audio = audioElRef.current;
        if (!audio || !clip) {
            return;
        }
        if (isPlaying) {
            audio.pause();
            setIsPlaying(false);
            return;
        }
        const [start, end] = trimRange;
        if (audio.currentTime < start || audio.currentTime >= end - 0.05) {
            audio.currentTime = start;
        }
        audio
            .play()
            .then(() => setIsPlaying(true))
            .catch(() => toast.error("Could not start audio playback."));
    };

    const handleExport = async () => {
        if (!clip) {
            return;
        }
        exportAbortRef.current?.abort();
        const controller = new AbortController();
        exportAbortRef.current = controller;
        setExportProgress(0);

        try {
            const clamped = clampTrimRange(trimRange[0], trimRange[1], clip.duration);
            const blob = await exportRecordedVoice({
                clip,
                formatId,
                quality: selectedFormat.qualities.length > 0 ? quality : "",
                trimRange: clamped,
                onPhase: setExportPhase,
                onProgress: (ratio) => setExportProgress(Math.round(ratio * 100)),
                signal: controller.signal,
            });
            const fileName = buildRecordingFileName(selectedFormat.extension);
            downloadBlob(blob, fileName);
            toast.success(`Downloaded ${fileName}`);
        } catch (error) {
            if (!(error instanceof DOMException && error.name === "AbortError")) {
                toast.error(error instanceof Error ? error.message : "Failed to export recording.");
            }
        } finally {
            setExportPhase("idle");
            setExportProgress(0);
        }
    };

    const isExporting = exportPhase !== "idle";
    const trimDuration = Math.max(0, trimRange[1] - trimRange[0]);
    const trimStartRatio = clip && clip.duration > 0 ? trimRange[0] / clip.duration : 0;
    const trimEndRatio = clip && clip.duration > 0 ? trimRange[1] / clip.duration : 1;
    const playheadRatio = clip && clip.duration > 0 ? playheadSec / clip.duration : undefined;

    return (
        <>
            <Helmet>
                <title>Voice Recorder | Local Tools</title>
            </Helmet>

            <Container size="lg">
                <Text ta="center" fz={38} fw={300} mb={32} mt={12}>
                    <IconMicrophone size={30} /> Voice Recorder
                </Text>

                <Text ta="center" fz={22} fw={300} mt={-34} mb={28} c="dimmed">
                    Record voice memos, trim clips, and export locally without uploading audio
                </Text>

                <Stack gap="lg">
                    {micError && (
                        <Alert
                            icon={<IconAlertCircle size={18} />}
                            color="red"
                            title="Microphone unavailable"
                            withCloseButton
                            onClose={() => setMicError(null)}
                        >
                            {micError}
                        </Alert>
                    )}

                    <Card withBorder radius="md" p="lg">
                        <Stack gap="md">
                            <Group justify="space-between" align="center" wrap="wrap">
                                <Group gap="sm">
                                    <Badge
                                        size="lg"
                                        variant="light"
                                        color={
                                            status === "recording"
                                                ? "red"
                                                : status === "paused"
                                                  ? "yellow"
                                                  : status === "recorded"
                                                    ? "blue"
                                                    : "gray"
                                        }
                                    >
                                        {status === "recording"
                                            ? "Recording"
                                            : status === "paused"
                                              ? "Paused"
                                              : status === "recorded"
                                                ? "Ready to export"
                                                : "Idle"}
                                    </Badge>
                                    <Text fw={600} fz={24} ff="monospace">
                                        {status === "recorded" && clip
                                            ? formatRecordingClock(clip.duration)
                                            : formatRecordingClock(elapsedSec)}
                                    </Text>
                                </Group>

                                {status === "idle" && devices.length > 0 && (
                                    <Select
                                        aria-label="Microphone input device"
                                        placeholder="Default microphone"
                                        value={selectedDeviceId}
                                        onChange={(value) => setSelectedDeviceId(value ?? "")}
                                        data={[
                                            { value: "", label: "Default microphone" },
                                            ...devices.map((device) => ({
                                                value: device.deviceId,
                                                label: device.label,
                                            })),
                                        ]}
                                        w={{ base: "100%", sm: 260 }}
                                        size="sm"
                                    />
                                )}
                            </Group>

                            <WaveformCanvas
                                bars={status === "recorded" && clip ? clip.peaks : liveBars}
                                mode={
                                    status === "recording"
                                        ? "live"
                                        : status === "paused"
                                          ? "paused"
                                          : status === "recorded"
                                            ? "recorded"
                                            : "idle"
                                }
                                trimStartRatio={trimStartRatio}
                                trimEndRatio={trimEndRatio}
                                playheadRatio={playheadRatio}
                            />

                            <Group justify="center" gap="sm" wrap="wrap">
                                {status === "idle" && (
                                    <Button
                                        size="md"
                                        color="red"
                                        leftSection={<IconPlayerRecord size={18} />}
                                        onClick={handleStartRecording}
                                        loading={isStarting}
                                        disabled={isStarting}
                                    >
                                        Start Recording
                                    </Button>
                                )}

                                {(status === "recording" || status === "paused") && (
                                    <>
                                        <Button
                                            size="md"
                                            variant="light"
                                            color={status === "paused" ? "green" : "yellow"}
                                            leftSection={
                                                status === "paused" ? (
                                                    <IconPlayerRecord size={18} />
                                                ) : (
                                                    <IconPlayerPause size={18} />
                                                )
                                            }
                                            onClick={handlePauseResume}
                                        >
                                            {status === "paused" ? "Resume" : "Pause"}
                                        </Button>
                                        <Button
                                            size="md"
                                            color="dark"
                                            leftSection={<IconPlayerStop size={18} />}
                                            onClick={handleStopRecording}
                                        >
                                            Stop
                                        </Button>
                                    </>
                                )}

                                {status === "recorded" && clip && (
                                    <>
                                        <Button
                                            size="md"
                                            variant="light"
                                            leftSection={
                                                isPlaying ? (
                                                    <IconPlayerPause size={18} />
                                                ) : (
                                                    <IconPlayerPlay size={18} />
                                                )
                                            }
                                            onClick={handleTogglePlayback}
                                        >
                                            {isPlaying ? "Pause Preview" : "Play Selection"}
                                        </Button>
                                        <Button
                                            size="md"
                                            variant="subtle"
                                            color="red"
                                            leftSection={<IconTrash size={18} />}
                                            onClick={handleDiscard}
                                            disabled={isExporting}
                                        >
                                            Record New
                                        </Button>
                                    </>
                                )}
                            </Group>
                        </Stack>
                    </Card>

                    {status === "recorded" && clip && (
                        <Card withBorder radius="md" p="lg">
                            <audio
                                ref={audioElRef}
                                src={clip.url}
                                onTimeUpdate={(event) => {
                                    const current = event.currentTarget.currentTime;
                                    setPlayheadSec(current);
                                    if (current >= trimRange[1]) {
                                        event.currentTarget.pause();
                                        setIsPlaying(false);
                                    }
                                }}
                                onEnded={() => setIsPlaying(false)}
                                style={{ display: "none" }}
                            />

                            <Stack gap="md">
                                <Group justify="space-between" align="center" wrap="wrap">
                                    <Group gap="xs">
                                        <IconScissors size={18} />
                                        <Text fw={500}>Trim Selection</Text>
                                    </Group>
                                    <Text size="sm" c="dimmed" ff="monospace">
                                        {formatAudioTimestamp(trimRange[0])} –{" "}
                                        {formatAudioTimestamp(trimRange[1])} (
                                        {formatAudioTimestamp(trimDuration)})
                                    </Text>
                                </Group>

                                <RangeSlider
                                    min={0}
                                    max={clip.duration}
                                    step={0.05}
                                    minRange={MIN_VOICE_TRIM_DURATION}
                                    value={trimRange}
                                    onChange={(next) => {
                                        const startChanged = next[0] !== trimRange[0];
                                        setTrimRange(next);
                                        if (audioElRef.current) {
                                            const current = audioElRef.current.currentTime;
                                            if (
                                                startChanged ||
                                                current < next[0] ||
                                                current > next[1]
                                            ) {
                                                audioElRef.current.currentTime = next[0];
                                                setPlayheadSec(next[0]);
                                            }
                                        }
                                    }}
                                    label={(value) => formatAudioTimestamp(value)}
                                />

                                <Group
                                    align="flex-end"
                                    justify="space-between"
                                    wrap="wrap"
                                    gap="md"
                                >
                                    <Group gap="md" wrap="wrap">
                                        <Select
                                            label="Output format"
                                            value={formatId}
                                            onChange={handleFormatChange}
                                            data={AUDIO_FORMATS.map((fmt) => ({
                                                value: fmt.id,
                                                label:
                                                    fmt.id === "wav"
                                                        ? "WAV (Instant PCM)"
                                                        : fmt.label,
                                            }))}
                                            w={200}
                                            disabled={isExporting}
                                        />

                                        {selectedFormat.qualities.length > 0 && (
                                            <Select
                                                label={selectedFormat.qualityLabel}
                                                value={quality || selectedFormat.defaultQuality}
                                                onChange={(value) =>
                                                    setQuality(
                                                        value ?? selectedFormat.defaultQuality,
                                                    )
                                                }
                                                data={selectedFormat.qualities}
                                                w={220}
                                                disabled={isExporting}
                                            />
                                        )}
                                    </Group>

                                    <Group gap="sm">
                                        <Text size="sm" c="dimmed">
                                            Raw capture: {formatFileSize(clip.blob.size)}
                                        </Text>
                                        <Button
                                            leftSection={<IconDownload size={18} />}
                                            onClick={handleExport}
                                            loading={isExporting}
                                        >
                                            Export {selectedFormat.extension.toUpperCase()}
                                        </Button>
                                    </Group>
                                </Group>

                                {isExporting && (
                                    <Stack gap={4}>
                                        <Text size="xs" c="dimmed">
                                            {exportPhase === "loading"
                                                ? "Loading local audio encoder..."
                                                : `Encoding ${selectedFormat.label}... ${exportProgress}%`}
                                        </Text>
                                        <Progress value={exportProgress} animated />
                                    </Stack>
                                )}
                            </Stack>
                        </Card>
                    )}

                    <Group justify="center" gap="xs">
                        <IconShieldCheck size={16} color="var(--mantine-color-teal-6)" />
                        <Text size="sm" c="dimmed">
                            Audio is recorded and encoded 100% locally in your browser. Nothing is
                            sent to a server.
                        </Text>
                    </Group>
                </Stack>
            </Container>
        </>
    );
}

export default VoiceRecorder;
