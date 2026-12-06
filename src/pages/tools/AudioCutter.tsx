import {
    Alert,
    Badge,
    Box,
    Button,
    Card,
    Container,
    Grid,
    Group,
    NumberInput,
    RangeSlider,
    SegmentedControl,
    Select,
    Slider,
    Stack,
    Switch,
    Text,
    Title,
} from "@mantine/core";
import { Dropzone, type FileRejection, type FileWithPath } from "@mantine/dropzone";
import {
    IconAlertTriangle,
    IconDownload,
    IconFileZip,
    IconPin,
    IconPlayerPause,
    IconPlayerPlay,
    IconReload,
    IconScissors,
    IconShieldCheck,
    IconTrash,
    IconUpload,
    IconWaveSine,
    IconX,
} from "@tabler/icons-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { Helmet } from "react-helmet-async";
import toast from "react-hot-toast";
import InteractiveWaveform from "../../components/tools/AudioCutter/InteractiveWaveform";
import MediaProgress from "../../components/tools/media/MediaProgress";
import TimeField from "../../components/tools/media/TimeField";
import type {
    AudioCutterMode,
    AudioCutterPhase,
    AudioCutterSegmentResult,
    AudioSegment,
    AudioSplitStrategy,
} from "../../types/audioCutter";
import type { AudioFormatId } from "../../types/audioExtractor";
import { detectAudioSilences, exportCutAudio, exportSplitAudio } from "../../utils/audioCutter";
import {
    buildEqualDurationSegments,
    buildEqualPartsSegments,
    buildMarkerSegments,
    MIN_CUT_DURATION,
} from "../../utils/audioCutterUtils";
import {
    AUDIO_FORMATS,
    formatAudioDuration,
    formatAudioTimestamp,
    formatFileSize,
    getAudioFormat,
} from "../../utils/audioExtractorUtils";
import { defaultZipName, downloadBlob, toDownloadFileZip } from "../../utils/downloadFile";
import { MAX_MEDIA_FILE_SIZE } from "../../utils/mediaFiles";
import { extractWaveformPeaks } from "../../utils/voiceRecorderUtils";

const WAVEFORM_BARS = 140;
const FALLBACK_BARS = Array.from(
    { length: WAVEFORM_BARS },
    (_, i) => 0.2 + 0.35 * Math.abs(Math.sin(i * 0.25)),
);

const PHASE_LABELS: Record<AudioCutterPhase, string> = {
    loading: "Loading the local audio engine…",
    analyzing: "Scanning audio for silent gaps…",
    processing: "Cutting and encoding audio…",
    finishing: "Preparing download…",
};

interface SegmentResultView extends AudioCutterSegmentResult {
    url: string;
}

function rejectionMessage(rejections: FileRejection[]): string {
    const error = rejections[0]?.errors?.[0];
    if (error?.code === "file-too-large") {
        return "Choose an audio file under 2 GB.";
    }
    return error?.message ?? "Please choose a valid audio file.";
}

function AudioCutter() {
    const [file, setFile] = useState<File | null>(null);
    const [sourceUrl, setSourceUrl] = useState<string | null>(null);
    const [duration, setDuration] = useState(0);
    const [bars, setBars] = useState<number[]>(FALLBACK_BARS);
    const [waveformDecoded, setWaveformDecoded] = useState(false);

    const [mode, setMode] = useState<AudioCutterMode>("keep");
    const [selection, setSelection] = useState<[number, number]>([0, 0]);
    const [playhead, setPlayhead] = useState(0);
    const [isPlaying, setIsPlaying] = useState(false);

    // Split settings
    const [splitStrategy, setSplitStrategy] = useState<AudioSplitStrategy>("equal-duration");
    const [chunkSeconds, setChunkSeconds] = useState(30);
    const [partCount, setPartCount] = useState(3);
    const [markers, setMarkers] = useState<number[]>([]);
    const [silenceNoiseDb, setSilenceNoiseDb] = useState(-35);
    const [silenceMinSec, setSilenceMinSec] = useState(0.6);
    const [silenceMinSegmentSec, setSilenceMinSegmentSec] = useState(1.0);
    const [silenceSegments, setSilenceSegments] = useState<AudioSegment[]>([]);

    // Export settings
    const [fadeInSec, setFadeInSec] = useState(0);
    const [fadeOutSec, setFadeOutSec] = useState(0);
    const [formatId, setFormatId] = useState<AudioFormatId>("mp3");
    const [quality, setQuality] = useState("192");
    const [ringtoneM4r, setRingtoneM4r] = useState(false);

    const [phase, setPhase] = useState<AudioCutterPhase | null>(null);
    const [progress, setProgress] = useState(0);
    const [detail, setDetail] = useState<string | undefined>(undefined);
    const [error, setError] = useState<string | null>(null);
    const [results, setResults] = useState<SegmentResultView[]>([]);
    const [zipping, setZipping] = useState(false);

    const audioRef = useRef<HTMLAudioElement | null>(null);
    const abortRef = useRef<AbortController | null>(null);
    const sourceUrlRef = useRef<string | null>(null);
    const resultsRef = useRef<SegmentResultView[]>([]);
    const stopAtRef = useRef<number | null>(null);
    const loadIdRef = useRef(0);
    const selectionInitializedForLoadRef = useRef(-1);

    const isWorking = phase !== null;
    const selectedFormat = useMemo(() => getAudioFormat(formatId), [formatId]);

    const activeSplitSegments = useMemo<AudioSegment[]>(() => {
        if (duration <= 0) {
            return [];
        }
        switch (splitStrategy) {
            case "equal-duration":
                return buildEqualDurationSegments(duration, chunkSeconds);
            case "equal-parts":
                return buildEqualPartsSegments(duration, partCount);
            case "markers":
                return buildMarkerSegments(duration, markers);
            case "silence":
                return silenceSegments;
        }
    }, [duration, splitStrategy, chunkSeconds, partCount, markers, silenceSegments]);

    const visibleMarkers = useMemo(() => {
        if (splitStrategy === "markers") {
            return markers;
        }
        return activeSplitSegments.slice(1).map((seg) => seg.start);
    }, [splitStrategy, markers, activeSplitSegments]);

    const revokeResults = (list: SegmentResultView[]) => {
        for (const item of list) {
            URL.revokeObjectURL(item.url);
        }
    };

    useEffect(() => {
        sourceUrlRef.current = sourceUrl;
    }, [sourceUrl]);

    useEffect(() => {
        resultsRef.current = results;
    }, [results]);

    useEffect(() => {
        return () => {
            loadIdRef.current += 1;
            abortRef.current?.abort();
            if (sourceUrlRef.current) {
                URL.revokeObjectURL(sourceUrlRef.current);
            }
            revokeResults(resultsRef.current);
        };
    }, []);

    // Sync playhead while playing
    useEffect(() => {
        if (!isPlaying) {
            return;
        }
        let rafId = 0;
        const tick = () => {
            const audio = audioRef.current;
            if (audio) {
                setPlayhead(audio.currentTime);
                if (stopAtRef.current !== null && audio.currentTime >= stopAtRef.current) {
                    audio.pause();
                    stopAtRef.current = null;
                    setIsPlaying(false);
                    return;
                }
            }
            rafId = requestAnimationFrame(tick);
        };
        rafId = requestAnimationFrame(tick);
        return () => cancelAnimationFrame(rafId);
    }, [isPlaying]);

    const handleFileDrop = async (files: FileWithPath[]) => {
        const picked = files[0];
        if (!picked) {
            return;
        }

        const currentLoadId = loadIdRef.current + 1;
        loadIdRef.current = currentLoadId;
        selectionInitializedForLoadRef.current = -1;

        abortRef.current?.abort();
        if (sourceUrl) {
            URL.revokeObjectURL(sourceUrl);
        }
        revokeResults(results);
        setResults([]);
        setError(null);
        setDuration(0);
        setSelection([0, 0]);
        setMarkers([]);
        setSilenceSegments([]);
        setIsPlaying(false);
        setPlayhead(0);

        const nextUrl = URL.createObjectURL(picked);
        setFile(picked);
        setSourceUrl(nextUrl);
        setWaveformDecoded(false);
        setBars(FALLBACK_BARS);

        // Decode waveform peaks with Web Audio API when browser supports codec
        try {
            const AudioCtx =
                window.AudioContext ||
                (window as unknown as { webkitAudioContext: typeof AudioContext })
                    .webkitAudioContext;
            if (AudioCtx) {
                const ctx = new AudioCtx();
                try {
                    const buf = await picked.arrayBuffer();
                    const decoded = await ctx.decodeAudioData(buf.slice(0));
                    if (loadIdRef.current !== currentLoadId) {
                        return;
                    }
                    const channel = decoded.getChannelData(0);
                    setBars(extractWaveformPeaks(channel, WAVEFORM_BARS));
                    setWaveformDecoded(true);
                    if (Number.isFinite(decoded.duration) && decoded.duration > 0) {
                        setDuration(decoded.duration);
                        if (selectionInitializedForLoadRef.current !== currentLoadId) {
                            selectionInitializedForLoadRef.current = currentLoadId;
                            const end = Math.min(
                                decoded.duration,
                                Math.floor(decoded.duration * 100) / 100 || decoded.duration,
                            );
                            setSelection([0, end]);
                        }
                    }
                } finally {
                    await ctx.close().catch(() => undefined);
                }
            }
        } catch {
            // Browser could not decode natively; <audio> metadata or FFmpeg will still handle it.
        }

        if (loadIdRef.current === currentLoadId) {
            toast.success(`Loaded ${picked.name}`);
        }
    };

    const handleReset = () => {
        loadIdRef.current += 1;
        selectionInitializedForLoadRef.current = -1;
        abortRef.current?.abort();
        audioRef.current?.pause();
        stopAtRef.current = null;
        if (sourceUrl) {
            URL.revokeObjectURL(sourceUrl);
        }
        revokeResults(results);
        setFile(null);
        setSourceUrl(null);
        setDuration(0);
        setSelection([0, 0]);
        setPlayhead(0);
        setIsPlaying(false);
        setMarkers([]);
        setSilenceSegments([]);
        setResults([]);
        setError(null);
        setPhase(null);
    };

    const handleSeek = (seconds: number) => {
        stopAtRef.current = null;
        setPlayhead(seconds);
        if (audioRef.current) {
            audioRef.current.currentTime = seconds;
        }
    };

    const handleTogglePlay = (playSelectionOnly = false) => {
        const audio = audioRef.current;
        if (!audio || duration <= 0) {
            return;
        }

        if (isPlaying && !playSelectionOnly) {
            audio.pause();
            stopAtRef.current = null;
            setIsPlaying(false);
            return;
        }

        if (playSelectionOnly && mode !== "split") {
            audio.currentTime = selection[0];
            stopAtRef.current = selection[1];
            setPlayhead(selection[0]);
        } else {
            stopAtRef.current = null;
        }

        void audio
            .play()
            .then(() => setIsPlaying(true))
            .catch(() => toast.error("Playback failed in this browser"));
    };

    const handleAddMarker = () => {
        if (duration <= 0) {
            return;
        }
        const pos = Number(playhead.toFixed(2));
        if (pos <= 0.1 || pos >= duration - 0.1) {
            toast.error("Move the playhead inside the track before adding a split marker.");
            return;
        }
        setMarkers((current) => {
            if (current.some((item) => Math.abs(item - pos) < 0.15)) {
                return current;
            }
            return [...current, pos].sort((a, b) => a - b);
        });
    };

    const handleDetectSilence = async () => {
        if (!file || isWorking) {
            return;
        }
        abortRef.current?.abort();
        const controller = new AbortController();
        abortRef.current = controller;
        setError(null);
        setPhase("loading");
        setProgress(0);

        try {
            const detected = await detectAudioSilences(
                file,
                duration > 0 ? duration : null,
                {
                    noiseDb: silenceNoiseDb,
                    minSilenceSec: silenceMinSec,
                    minSegmentSec: silenceMinSegmentSec,
                },
                { onPhase: setPhase, onProgress: setProgress, onDetail: setDetail },
                controller.signal,
            );
            if (detected.duration > 0 && duration <= 0) {
                setDuration(detected.duration);
                const end = Math.min(
                    detected.duration,
                    Math.floor(detected.duration * 100) / 100 || detected.duration,
                );
                setSelection([0, end]);
            }
            setSilenceSegments(detected.segments);
            toast.success(
                `Found ${detected.segments.length} non-silent segment${detected.segments.length === 1 ? "" : "s"}`,
            );
        } catch (err) {
            if (err instanceof DOMException && err.name === "AbortError") {
                toast("Silence scan cancelled");
            } else {
                const msg = err instanceof Error ? err.message : "Could not detect silence.";
                setError(msg);
                toast.error(msg);
            }
        } finally {
            setPhase(null);
            setDetail(undefined);
        }
    };

    const handleExport = async () => {
        if (!file || isWorking || duration <= 0) {
            return;
        }

        abortRef.current?.abort();
        const controller = new AbortController();
        abortRef.current = controller;

        revokeResults(results);
        setResults([]);
        setError(null);
        setPhase("loading");
        setProgress(0);

        const exportOptions = {
            formatId,
            quality,
            fadeInSec,
            fadeOutSec,
            ringtoneM4r,
        };

        try {
            if (mode === "split") {
                const parts = await exportSplitAudio(
                    file,
                    activeSplitSegments,
                    exportOptions,
                    { onPhase: setPhase, onProgress: setProgress, onDetail: setDetail },
                    controller.signal,
                );
                setResults(parts.map((part) => ({ ...part, url: URL.createObjectURL(part.blob) })));
                toast.success(`Exported ${parts.length} audio parts`);
            } else {
                const cut = await exportCutAudio(
                    file,
                    mode,
                    selection[0],
                    selection[1],
                    duration,
                    exportOptions,
                    { onPhase: setPhase, onProgress: setProgress, onDetail: setDetail },
                    controller.signal,
                );
                setResults([{ ...cut, url: URL.createObjectURL(cut.blob) }]);
                toast.success("Audio export ready");
            }
        } catch (err) {
            if (err instanceof DOMException && err.name === "AbortError") {
                toast("Export cancelled");
            } else {
                const msg = err instanceof Error ? err.message : "Audio export failed.";
                setError(msg);
                toast.error(msg);
            }
        } finally {
            setPhase(null);
            setDetail(undefined);
        }
    };

    const handleDownloadZip = async () => {
        if (results.length === 0 || zipping) {
            return;
        }
        setZipping(true);
        try {
            await toDownloadFileZip(
                results.map((item) => ({ name: item.fileName, blob: item.blob })),
                defaultZipName("local-tools-audio-parts"),
            );
        } finally {
            setZipping(false);
        }
    };

    return (
        <Container size="lg" py="md">
            <Helmet>
                <title>Waveform Audio Cutter &amp; Splitter — Local Tools</title>
                <meta
                    name="description"
                    content="Trim audio, cut out middle sections, add fades, or split into chunks and silent segments locally in your browser."
                />
            </Helmet>

            <Stack gap="lg">
                <Group justify="space-between" align="flex-start" wrap="wrap">
                    <div>
                        <Title order={2}>Waveform Audio Cutter &amp; Splitter</Title>
                        <Text c="dimmed" size="sm" mt={4}>
                            Trim tracks, excise middle sections, add smooth fades, or split by
                            duration, markers, or silence.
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

                {!file ? (
                    <Dropzone
                        onDrop={handleFileDrop}
                        onReject={(rejections) => toast.error(rejectionMessage(rejections))}
                        accept={["audio/*"]}
                        maxFiles={1}
                        maxSize={MAX_MEDIA_FILE_SIZE}
                    >
                        <Group
                            justify="center"
                            gap="xl"
                            mih={200}
                            style={{ pointerEvents: "none" }}
                        >
                            <Dropzone.Accept>
                                <IconUpload
                                    size={48}
                                    color="var(--mantine-color-blue-6)"
                                    stroke={1.5}
                                />
                            </Dropzone.Accept>
                            <Dropzone.Reject>
                                <IconX size={48} color="var(--mantine-color-red-6)" stroke={1.5} />
                            </Dropzone.Reject>
                            <Dropzone.Idle>
                                <IconWaveSine
                                    size={48}
                                    color="var(--mantine-color-dimmed)"
                                    stroke={1.5}
                                />
                            </Dropzone.Idle>
                            <div>
                                <Text size="xl" inline>
                                    Drop an audio file here or click to choose
                                </Text>
                                <Text size="sm" c="dimmed" inline mt={7}>
                                    MP3, WAV, M4A, FLAC, OGG, OPUS, WebM — click waveform to scrub
                                </Text>
                            </div>
                        </Group>
                    </Dropzone>
                ) : (
                    <>
                        {/* Hidden audio element for accurate playback */}
                        {sourceUrl && (
                            <audio
                                ref={audioRef}
                                src={sourceUrl}
                                preload="metadata"
                                onLoadedMetadata={(event) => {
                                    const d = event.currentTarget.duration;
                                    if (Number.isFinite(d) && d > 0 && duration <= 0) {
                                        setDuration(d);
                                        if (
                                            selectionInitializedForLoadRef.current !==
                                            loadIdRef.current
                                        ) {
                                            selectionInitializedForLoadRef.current =
                                                loadIdRef.current;
                                            const end = Math.min(d, Math.floor(d * 100) / 100 || d);
                                            setSelection([0, end]);
                                        }
                                    }
                                }}
                                onEnded={() => {
                                    setIsPlaying(false);
                                    stopAtRef.current = null;
                                }}
                                style={{ display: "none" }}
                            />
                        )}

                        <Card withBorder radius="md" p="md">
                            <Stack gap="md">
                                <Group justify="space-between" wrap="wrap">
                                    <Box>
                                        <Text fw={600}>{file.name}</Text>
                                        <Group gap="xs" mt={2}>
                                            <Text size="xs" c="dimmed">
                                                {formatFileSize(file.size)}
                                            </Text>
                                            {duration > 0 && (
                                                <Text size="xs" c="dimmed">
                                                    · {formatAudioDuration(duration)}
                                                </Text>
                                            )}
                                            {!waveformDecoded && (
                                                <Badge size="xs" variant="light" color="yellow">
                                                    Stylized waveform preview
                                                </Badge>
                                            )}
                                        </Group>
                                    </Box>
                                    <Button
                                        size="xs"
                                        variant="subtle"
                                        color="red"
                                        leftSection={<IconReload size={14} />}
                                        onClick={handleReset}
                                        disabled={isWorking}
                                    >
                                        Change file
                                    </Button>
                                </Group>

                                <InteractiveWaveform
                                    bars={bars}
                                    mode={mode}
                                    duration={duration}
                                    selectionStart={selection[0]}
                                    selectionEnd={selection[1]}
                                    splitMarkers={visibleMarkers}
                                    playheadSec={playhead}
                                    onSeek={handleSeek}
                                />

                                <Group justify="space-between" wrap="wrap">
                                    <Group gap="xs">
                                        <Button
                                            size="xs"
                                            variant="light"
                                            leftSection={
                                                isPlaying ? (
                                                    <IconPlayerPause size={14} />
                                                ) : (
                                                    <IconPlayerPlay size={14} />
                                                )
                                            }
                                            onClick={() => handleTogglePlay(false)}
                                            disabled={duration <= 0}
                                        >
                                            {isPlaying ? "Pause" : "Play"}
                                        </Button>
                                        {mode !== "split" && (
                                            <Button
                                                size="xs"
                                                variant="subtle"
                                                leftSection={<IconPlayerPlay size={14} />}
                                                onClick={() => handleTogglePlay(true)}
                                                disabled={duration <= 0}
                                            >
                                                Play selection
                                            </Button>
                                        )}
                                        {mode === "split" && splitStrategy === "markers" && (
                                            <Button
                                                size="xs"
                                                variant="light"
                                                color="yellow"
                                                leftSection={<IconPin size={14} />}
                                                onClick={handleAddMarker}
                                                disabled={duration <= 0}
                                            >
                                                Add marker at {formatAudioTimestamp(playhead)}
                                            </Button>
                                        )}
                                    </Group>

                                    <Text size="xs" c="dimmed" ff="monospace">
                                        {formatAudioTimestamp(playhead)} /{" "}
                                        {formatAudioTimestamp(duration)}
                                    </Text>
                                </Group>
                            </Stack>
                        </Card>

                        {error && (
                            <Alert
                                color="red"
                                icon={<IconAlertTriangle size={18} />}
                                title="Operation failed"
                                withCloseButton
                                onClose={() => setError(null)}
                            >
                                {error}
                            </Alert>
                        )}

                        {phase && (
                            <MediaProgress
                                label={PHASE_LABELS[phase]}
                                value={progress}
                                detail={detail}
                                onCancel={() => abortRef.current?.abort()}
                            />
                        )}

                        <Grid>
                            <Grid.Col span={{ base: 12, md: 7 }}>
                                <Card withBorder radius="md" p="md">
                                    <Stack gap="md">
                                        <SegmentedControl
                                            fullWidth
                                            value={mode}
                                            onChange={(val) => setMode(val as AudioCutterMode)}
                                            disabled={isWorking}
                                            data={[
                                                { value: "keep", label: "Trim (Keep selection)" },
                                                { value: "remove", label: "Cut out middle" },
                                                { value: "split", label: "Split into parts" },
                                            ]}
                                        />

                                        {mode !== "split" ? (
                                            <Stack gap="sm">
                                                <Text size="sm" c="dimmed">
                                                    {mode === "keep"
                                                        ? "Everything inside the blue selection will be kept."
                                                        : "Everything inside the red selection will be removed and the remaining audio joined."}
                                                </Text>

                                                <RangeSlider
                                                    min={0}
                                                    max={Math.max(MIN_CUT_DURATION, duration)}
                                                    step={0.05}
                                                    minRange={MIN_CUT_DURATION}
                                                    value={selection}
                                                    onChange={setSelection}
                                                    label={formatAudioTimestamp}
                                                    color={mode === "keep" ? "blue" : "red"}
                                                    disabled={isWorking || duration <= 0}
                                                />

                                                <Group grow>
                                                    <TimeField
                                                        label="Start"
                                                        value={selection[0]}
                                                        min={0}
                                                        max={Math.max(
                                                            0,
                                                            selection[1] - MIN_CUT_DURATION,
                                                        )}
                                                        onChange={(next) =>
                                                            setSelection([next, selection[1]])
                                                        }
                                                        disabled={isWorking || duration <= 0}
                                                    />
                                                    <TimeField
                                                        label="End"
                                                        value={selection[1]}
                                                        min={Math.min(
                                                            duration,
                                                            selection[0] + MIN_CUT_DURATION,
                                                        )}
                                                        max={duration}
                                                        onChange={(next) =>
                                                            setSelection([selection[0], next])
                                                        }
                                                        disabled={isWorking || duration <= 0}
                                                    />
                                                </Group>

                                                <Text size="xs" c="dimmed">
                                                    Result duration:{" "}
                                                    <strong>
                                                        {formatAudioTimestamp(
                                                            mode === "keep"
                                                                ? Math.max(
                                                                      0,
                                                                      selection[1] - selection[0],
                                                                  )
                                                                : Math.max(
                                                                      0,
                                                                      duration -
                                                                          (selection[1] -
                                                                              selection[0]),
                                                                  ),
                                                        )}
                                                    </strong>
                                                </Text>
                                            </Stack>
                                        ) : (
                                            <Stack gap="sm">
                                                <Select
                                                    label="Split method"
                                                    value={splitStrategy}
                                                    onChange={(val) =>
                                                        val &&
                                                        setSplitStrategy(val as AudioSplitStrategy)
                                                    }
                                                    data={[
                                                        {
                                                            value: "equal-duration",
                                                            label: "Equal duration chunks",
                                                        },
                                                        {
                                                            value: "equal-parts",
                                                            label: "Equal number of parts",
                                                        },
                                                        {
                                                            value: "markers",
                                                            label: "Manual split markers",
                                                        },
                                                        {
                                                            value: "silence",
                                                            label: "Auto-split by silence detection",
                                                        },
                                                    ]}
                                                    disabled={isWorking}
                                                    allowDeselect={false}
                                                />

                                                {splitStrategy === "equal-duration" && (
                                                    <NumberInput
                                                        label="Chunk duration (seconds)"
                                                        value={chunkSeconds}
                                                        onChange={(val) =>
                                                            typeof val === "number" &&
                                                            setChunkSeconds(val)
                                                        }
                                                        min={1}
                                                        max={3600}
                                                        disabled={isWorking}
                                                    />
                                                )}

                                                {splitStrategy === "equal-parts" && (
                                                    <NumberInput
                                                        label="Number of equal parts"
                                                        value={partCount}
                                                        onChange={(val) =>
                                                            typeof val === "number" &&
                                                            setPartCount(val)
                                                        }
                                                        min={2}
                                                        max={50}
                                                        disabled={isWorking}
                                                    />
                                                )}

                                                {splitStrategy === "markers" && (
                                                    <Stack gap="xs">
                                                        <Text size="xs" c="dimmed">
                                                            Click on the waveform to position the
                                                            playhead, then click &ldquo;Add
                                                            marker&rdquo;.
                                                        </Text>
                                                        {markers.length > 0 && (
                                                            <Group gap="xs">
                                                                {markers.map((marker) => (
                                                                    <Badge
                                                                        key={marker}
                                                                        variant="light"
                                                                        color="yellow"
                                                                        rightSection={
                                                                            <IconTrash
                                                                                size={12}
                                                                                style={{
                                                                                    cursor: "pointer",
                                                                                }}
                                                                                onClick={() =>
                                                                                    setMarkers(
                                                                                        (curr) =>
                                                                                            curr.filter(
                                                                                                (
                                                                                                    m,
                                                                                                ) =>
                                                                                                    m !==
                                                                                                    marker,
                                                                                            ),
                                                                                    )
                                                                                }
                                                                            />
                                                                        }
                                                                    >
                                                                        {formatAudioTimestamp(
                                                                            marker,
                                                                        )}
                                                                    </Badge>
                                                                ))}
                                                            </Group>
                                                        )}
                                                    </Stack>
                                                )}

                                                {splitStrategy === "silence" && (
                                                    <Stack gap="xs">
                                                        <Group grow>
                                                            <NumberInput
                                                                label="Silence threshold (dB)"
                                                                value={silenceNoiseDb}
                                                                onChange={(val) =>
                                                                    typeof val === "number" &&
                                                                    setSilenceNoiseDb(val)
                                                                }
                                                                min={-70}
                                                                max={-5}
                                                                disabled={isWorking}
                                                            />
                                                            <NumberInput
                                                                label="Min silence (s)"
                                                                value={silenceMinSec}
                                                                onChange={(val) =>
                                                                    typeof val === "number" &&
                                                                    setSilenceMinSec(val)
                                                                }
                                                                min={0.1}
                                                                max={10}
                                                                step={0.1}
                                                                decimalScale={1}
                                                                disabled={isWorking}
                                                            />
                                                            <NumberInput
                                                                label="Min clip (s)"
                                                                value={silenceMinSegmentSec}
                                                                onChange={(val) =>
                                                                    typeof val === "number" &&
                                                                    setSilenceMinSegmentSec(val)
                                                                }
                                                                min={0.2}
                                                                max={30}
                                                                step={0.1}
                                                                decimalScale={1}
                                                                disabled={isWorking}
                                                            />
                                                        </Group>
                                                        <Button
                                                            variant="light"
                                                            size="xs"
                                                            onClick={handleDetectSilence}
                                                            disabled={isWorking}
                                                        >
                                                            Scan for silent gaps
                                                        </Button>
                                                    </Stack>
                                                )}

                                                <Text size="xs" c="dimmed">
                                                    Segments queued:{" "}
                                                    <strong>{activeSplitSegments.length}</strong>
                                                </Text>
                                            </Stack>
                                        )}
                                    </Stack>
                                </Card>
                            </Grid.Col>

                            <Grid.Col span={{ base: 12, md: 5 }}>
                                <Card withBorder radius="md" p="md">
                                    <Stack gap="sm">
                                        <Text fw={600}>Export options</Text>

                                        <Select
                                            label="Output format"
                                            value={formatId}
                                            onChange={(val) => {
                                                if (!val) {
                                                    return;
                                                }
                                                const nextId = val as AudioFormatId;
                                                setFormatId(nextId);
                                                setQuality(getAudioFormat(nextId).defaultQuality);
                                                if (nextId !== "m4a") {
                                                    setRingtoneM4r(false);
                                                }
                                            }}
                                            data={AUDIO_FORMATS.map((fmt) => ({
                                                value: fmt.id,
                                                label: fmt.label,
                                            }))}
                                            disabled={isWorking}
                                            allowDeselect={false}
                                        />

                                        {selectedFormat.qualities.length > 0 && (
                                            <Select
                                                label={selectedFormat.qualityLabel}
                                                value={quality}
                                                onChange={(val) => val && setQuality(val)}
                                                data={selectedFormat.qualities}
                                                disabled={isWorking}
                                                allowDeselect={false}
                                            />
                                        )}

                                        {formatId === "m4a" && (
                                            <Switch
                                                label="Save as iPhone ringtone (.m4r)"
                                                checked={ringtoneM4r}
                                                onChange={(e) =>
                                                    setRingtoneM4r(e.currentTarget.checked)
                                                }
                                                disabled={isWorking}
                                            />
                                        )}

                                        <Box>
                                            <Group justify="space-between" mb={4}>
                                                <Text size="xs" fw={500}>
                                                    Fade in
                                                </Text>
                                                <Text size="xs" c="dimmed">
                                                    {fadeInSec.toFixed(1)}s
                                                </Text>
                                            </Group>
                                            <Slider
                                                min={0}
                                                max={5}
                                                step={0.1}
                                                value={fadeInSec}
                                                onChange={setFadeInSec}
                                                disabled={isWorking}
                                            />
                                        </Box>

                                        <Box>
                                            <Group justify="space-between" mb={4}>
                                                <Text size="xs" fw={500}>
                                                    Fade out
                                                </Text>
                                                <Text size="xs" c="dimmed">
                                                    {fadeOutSec.toFixed(1)}s
                                                </Text>
                                            </Group>
                                            <Slider
                                                min={0}
                                                max={5}
                                                step={0.1}
                                                value={fadeOutSec}
                                                onChange={setFadeOutSec}
                                                disabled={isWorking}
                                            />
                                        </Box>

                                        <Button
                                            mt="xs"
                                            leftSection={<IconScissors size={16} />}
                                            onClick={handleExport}
                                            disabled={
                                                isWorking ||
                                                duration <= 0 ||
                                                (mode === "split" &&
                                                    activeSplitSegments.length === 0)
                                            }
                                            loading={isWorking}
                                        >
                                            {mode === "split"
                                                ? `Export ${activeSplitSegments.length} part${activeSplitSegments.length === 1 ? "" : "s"}`
                                                : mode === "keep"
                                                  ? "Export trimmed clip"
                                                  : "Remove selection & export"}
                                        </Button>
                                    </Stack>
                                </Card>
                            </Grid.Col>
                        </Grid>

                        {results.length > 0 && (
                            <Card withBorder radius="md" p="md">
                                <Stack gap="md">
                                    <Group justify="space-between" wrap="wrap">
                                        <Text fw={600}>
                                            Exported audio ({results.length}{" "}
                                            {results.length === 1 ? "file" : "files"})
                                        </Text>
                                        {results.length > 1 && (
                                            <Button
                                                size="xs"
                                                variant="light"
                                                leftSection={<IconFileZip size={14} />}
                                                onClick={handleDownloadZip}
                                                loading={zipping}
                                            >
                                                Download all (ZIP)
                                            </Button>
                                        )}
                                    </Group>

                                    <Stack gap="sm">
                                        {results.map((item) => (
                                            <Card key={item.id} withBorder radius="sm" p="sm">
                                                <Stack gap="xs">
                                                    <Group justify="space-between" wrap="wrap">
                                                        <div>
                                                            <Text size="sm" fw={500}>
                                                                {item.fileName}
                                                            </Text>
                                                            <Text size="xs" c="dimmed">
                                                                {formatAudioTimestamp(item.start)} –{" "}
                                                                {formatAudioTimestamp(item.end)} (
                                                                {formatAudioDuration(item.duration)}
                                                                ) · {formatFileSize(item.blob.size)}
                                                            </Text>
                                                        </div>
                                                        <Button
                                                            size="xs"
                                                            variant="light"
                                                            leftSection={<IconDownload size={14} />}
                                                            onClick={() =>
                                                                downloadBlob(
                                                                    item.blob,
                                                                    item.fileName,
                                                                )
                                                            }
                                                        >
                                                            Download
                                                        </Button>
                                                    </Group>
                                                    <audio
                                                        controls
                                                        src={item.url}
                                                        style={{ width: "100%", height: 34 }}
                                                    />
                                                </Stack>
                                            </Card>
                                        ))}
                                    </Stack>
                                </Stack>
                            </Card>
                        )}
                    </>
                )}
            </Stack>
        </Container>
    );
}

export default AudioCutter;
