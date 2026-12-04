import {
    Accordion,
    Alert,
    Badge,
    Box,
    Button,
    Container,
    Grid,
    Group,
    Loader,
    LoadingOverlay,
    SegmentedControl,
    Select,
    Stack,
    Switch,
    Text,
    Title,
} from "@mantine/core";
import type { FileWithPath } from "@mantine/dropzone";
import {
    IconAlertTriangle,
    IconArrowsMinimize,
    IconDownload,
    IconReload,
    IconShieldCheck,
} from "@tabler/icons-react";
import { useEffect, useRef, useState } from "react";
import { Helmet } from "react-helmet-async";
import toast from "react-hot-toast";
import MediaDropZone from "../../components/tools/media/MediaDropZone";
import MediaProgress from "../../components/tools/media/MediaProgress";
import VideoTrimControls from "../../components/tools/media/VideoTrimControls";
import type { MediaInfo } from "../../types/media";
import type { VideoClip } from "../../types/videoEditor";
import type {
    CompressAudio,
    CompressContainer,
    CompressMode,
    CompressPhase,
    CompressQuality,
    CompressSettings,
    CompressSpeed,
} from "../../types/videoCompress";
import { formatAudioDuration, formatFileSize } from "../../utils/audioExtractorUtils";
import { downloadBlob } from "../../utils/downloadFile";
import { createMediaEngine } from "../../utils/ffmpegEngine";
import { canCopyToContainer, probeMedia } from "../../utils/mediaProbe";
import { compressVideo } from "../../utils/videoCompress";
import {
    HEIGHT_OPTIONS,
    QUALITY_PRESETS,
    SPEED_PRESETS,
    getCompressWarnings,
    resolveCompressContainer,
    validateCompressSettings,
} from "../../utils/videoCompressUtils";
import { createVideoClip, disposeVideoClip } from "../../utils/videoEditorUtils";

const PHASE_LABELS: Record<CompressPhase, string> = {
    loading: "Loading the local video engine…",
    analyzing: "Reading the video…",
    preparing: "Preparing the encoder…",
    encoding: "Compressing the video…",
    finishing: "Checking the result…",
};

const MODE_OPTIONS = [
    { value: "reencode", label: "Re-encode" },
    { value: "copy", label: "Stream copy" },
];

interface CompressResultView {
    blob: Blob;
    fileName: string;
    mimeType: string;
    duration: number | null;
    url: string;
}

function VideoCompress() {
    const [clip, setClip] = useState<VideoClip | null>(null);
    const [info, setInfo] = useState<MediaInfo | null>(null);
    const [loadingFile, setLoadingFile] = useState(false);
    const [analyzing, setAnalyzing] = useState(false);
    const [container, setContainer] = useState<CompressContainer>("mp4");
    const [mode, setMode] = useState<CompressMode>("reencode");
    const [height, setHeight] = useState(720);
    const [quality, setQuality] = useState<CompressQuality>("balanced");
    const [speed, setSpeed] = useState<CompressSpeed>("fast");
    const [audio, setAudio] = useState<CompressAudio>("keep");
    const [trimEnabled, setTrimEnabled] = useState(false);
    const [trim, setTrim] = useState({ start: 0, end: 0 });
    const [phase, setPhase] = useState<CompressPhase | null>(null);
    const [progress, setProgress] = useState(0);
    const [error, setError] = useState<string | null>(null);
    const [result, setResult] = useState<CompressResultView | null>(null);
    const abortRef = useRef<AbortController | null>(null);
    const analyzeRef = useRef<AbortController | null>(null);
    const clipRef = useRef<VideoClip | null>(null);

    const busy = phase !== null;
    const settings: CompressSettings = {
        container,
        mode,
        height,
        quality,
        speed,
        audio,
        trim: trimEnabled ? trim : null,
    };
    const target = clip ? resolveCompressContainer(container, clip.file.name, mode) : "mp4";
    const copyCompatibility = info ? canCopyToContainer(info, target) : null;
    const copyBlocked = mode === "copy" && copyCompatibility?.ok === false;
    const warnings = info ? getCompressWarnings(settings, info, target) : [];
    const canRun = info !== null && !analyzing && !copyBlocked;

    useEffect(() => {
        clipRef.current = clip;
    }, [clip]);

    useEffect(() => {
        if (!result) {
            return;
        }
        return () => URL.revokeObjectURL(result.url);
    }, [result]);

    useEffect(
        () => () => {
            abortRef.current?.abort();
            analyzeRef.current?.abort();
            if (clipRef.current) {
                disposeVideoClip(clipRef.current);
            }
        },
        [],
    );

    async function analyze(file: File, created: VideoClip) {
        setAnalyzing(true);
        const controller = new AbortController();
        analyzeRef.current = controller;

        try {
            const engine = await createMediaEngine({ files: [file], signal: controller.signal });
            try {
                const inputPath = engine.inputPaths[0];
                if (!inputPath) {
                    throw new Error("The video could not be prepared.");
                }
                const probed = await probeMedia(engine, inputPath);
                if (!controller.signal.aborted) {
                    setInfo(probed);
                }
            } finally {
                await engine.dispose();
            }
        } catch {
            if (!controller.signal.aborted) {
                toast.error("The local engine could not read this video.");
                disposeVideoClip(created);
                setClip(null);
            }
        } finally {
            if (analyzeRef.current === controller) {
                analyzeRef.current = null;
            }
            setAnalyzing(false);
        }
    }

    async function addFiles(files: FileWithPath[]) {
        const file = files[0];
        if (!file || loadingFile || busy) {
            return;
        }

        setLoadingFile(true);
        setError(null);
        setResult(null);
        setInfo(null);

        try {
            const next = await createVideoClip(file);
            setClip(next);
            setTrim({ start: 0, end: next.duration });
            setTrimEnabled(false);
            void analyze(file, next);
        } catch {
            toast.error("This video cannot be previewed by your browser.");
        } finally {
            setLoadingFile(false);
        }
    }

    function resetAll() {
        abortRef.current?.abort();
        analyzeRef.current?.abort();
        if (clip) {
            disposeVideoClip(clip);
        }
        setClip(null);
        setInfo(null);
        setResult(null);
        setError(null);
        setProgress(0);
        setPhase(null);
        setTrimEnabled(false);
        setTrim({ start: 0, end: 0 });
    }

    async function handleCompress() {
        if (!clip || !info || busy) {
            return;
        }

        const controller = new AbortController();
        abortRef.current = controller;
        setError(null);
        setResult(null);
        setProgress(0);

        try {
            validateCompressSettings(settings, info, target);
            setPhase("loading");
            const next = await compressVideo(
                clip.file,
                settings,
                info,
                { onPhase: setPhase, onProgress: setProgress },
                controller.signal,
            );
            setResult({ ...next, url: URL.createObjectURL(next.blob) });
            toast.success("Your compressed video is ready.");
        } catch (caught) {
            if (
                controller.signal.aborted ||
                (caught instanceof DOMException && caught.name === "AbortError")
            ) {
                toast("Compression cancelled");
            } else {
                setError(
                    caught instanceof Error
                        ? caught.message
                        : "The video could not be compressed. Try a smaller resolution.",
                );
            }
        } finally {
            abortRef.current = null;
            setPhase(null);
            setProgress(0);
        }
    }

    const savedBytes = result && clip ? clip.file.size - result.blob.size : 0;
    const savedPercent =
        result && clip && clip.file.size > 0
            ? Math.round((savedBytes / clip.file.size) * 100)
            : 0;

    return (
        <>
            <Helmet>
                <title>Compress Video | Local Tools</title>
            </Helmet>

            <Container size="lg">
                <Title order={1} ta="center" fw={300} mt={12}>
                    <IconArrowsMinimize size={28} /> Compress Video
                </Title>
                <Text ta="center" fz="lg" c="dimmed" mb="xl">
                    Shrink or convert a video to MP4, MKV, or WebM — entirely on this device
                </Text>

                {result ? (
                    <Stack gap="md">
                        <Box bg="black" p="xs" style={{ borderRadius: 8, overflow: "hidden" }}>
                            <video
                                src={result.url}
                                controls
                                style={{ width: "100%", maxHeight: 420, display: "block" }}
                            />
                        </Box>

                        <Group justify="space-between" align="center" wrap="wrap">
                            <Stack gap={2}>
                                <Text fw={600}>{result.fileName}</Text>
                                <Text size="sm" c="dimmed">
                                    {formatFileSize(result.blob.size)} · from{" "}
                                    {formatFileSize(clip?.file.size ?? 0)}
                                    {savedBytes > 0
                                        ? ` · ${savedPercent}% smaller`
                                        : savedBytes < 0
                                          ? ` · ${Math.abs(savedPercent)}% larger`
                                          : ""}
                                    {result.duration !== null
                                        ? ` · ${formatAudioDuration(result.duration)}`
                                        : ""}
                                </Text>
                            </Stack>

                            <Group>
                                <Button
                                    variant="light"
                                    leftSection={<IconReload size={16} />}
                                    onClick={resetAll}
                                >
                                    Start over
                                </Button>
                                <Button
                                    leftSection={<IconDownload size={16} />}
                                    onClick={() => downloadBlob(result.blob, result.fileName)}
                                >
                                    Download
                                </Button>
                            </Group>
                        </Group>
                    </Stack>
                ) : clip ? (
                    <Stack gap="lg">
                        <Group justify="space-between" align="center" wrap="wrap">
                            <Stack gap={4}>
                                <Group gap="xs">
                                    <Text fw={600}>{clip.file.name}</Text>
                                    {info?.video ? (
                                        <Badge variant="light" color="blue" radius="sm">
                                            {info.video.width}×{info.video.height}
                                        </Badge>
                                    ) : (
                                        <Badge variant="light" color="gray" radius="sm">
                                            Reading…
                                        </Badge>
                                    )}
                                    <Badge variant="light" color="gray" radius="sm">
                                        {formatFileSize(clip.file.size)}
                                    </Badge>
                                </Group>
                                <Text size="sm" c="dimmed">
                                    {formatAudioDuration(clip.duration)}
                                    {info?.video?.codec
                                        ? ` · ${info.video.codec.toUpperCase()}`
                                        : ""}
                                    {info ? (info.audio ? " · with audio" : " · no audio") : ""}
                                </Text>
                            </Stack>

                            <Switch
                                label="Trim before compressing"
                                checked={trimEnabled}
                                onChange={(event) => setTrimEnabled(event.currentTarget.checked)}
                                disabled={busy}
                            />
                        </Group>

                        {trimEnabled ? (
                            <VideoTrimControls
                                src={clip.objectUrl}
                                duration={clip.duration}
                                value={trim}
                                onChange={setTrim}
                                disabled={busy}
                            />
                        ) : (
                            <Box bg="black" p="xs" style={{ borderRadius: 8, overflow: "hidden" }}>
                                <video
                                    src={clip.objectUrl}
                                    controls
                                    style={{
                                        width: "100%",
                                        maxHeight: 340,
                                        display: "block",
                                    }}
                                />
                            </Box>
                        )}

                        {analyzing && (
                            <Alert color="blue" variant="light" icon={<Loader size="xs" />}>
                                <Text size="sm">
                                    Reading the video details so the right container and codecs can
                                    be picked…
                                </Text>
                            </Alert>
                        )}

                        <Accordion defaultValue="settings">
                            <Accordion.Item value="settings">
                                <Accordion.Control>Output settings</Accordion.Control>
                                <Accordion.Panel>
                                    <Grid>
                                        <Grid.Col span={{ base: 12, sm: 4 }}>
                                            <Select
                                                label="Container"
                                                description={`Output: ${target.toUpperCase()}`}
                                                data={[
                                                    {
                                                        value: "source",
                                                        label: "Same as source",
                                                    },
                                                    { value: "mp4", label: "MP4" },
                                                    { value: "mov", label: "MOV" },
                                                    { value: "mkv", label: "MKV" },
                                                    { value: "webm", label: "WebM" },
                                                ]}
                                                value={container}
                                                allowDeselect={false}
                                                onChange={(value) =>
                                                    value &&
                                                    setContainer(value as CompressContainer)
                                                }
                                                disabled={busy}
                                            />
                                        </Grid.Col>

                                        <Grid.Col span={{ base: 12, sm: 4 }}>
                                            <Text fw={500} fz={14} mb={6}>
                                                Mode
                                            </Text>
                                            <SegmentedControl
                                                fullWidth
                                                data={MODE_OPTIONS}
                                                value={mode}
                                                onChange={(value) => setMode(value as CompressMode)}
                                                disabled={busy}
                                            />
                                        </Grid.Col>

                                        <Grid.Col span={{ base: 6, sm: 4 }}>
                                            <Select
                                                label="Audio"
                                                data={[
                                                    { value: "keep", label: "Keep audio" },
                                                    { value: "mute", label: "Remove audio" },
                                                ]}
                                                value={audio}
                                                allowDeselect={false}
                                                onChange={(value) =>
                                                    value && setAudio(value as CompressAudio)
                                                }
                                                disabled={busy}
                                            />
                                        </Grid.Col>

                                        <Grid.Col span={{ base: 6, sm: 4 }}>
                                            <Select
                                                label="Resolution"
                                                data={HEIGHT_OPTIONS.map((option) => ({
                                                    value: String(option.value),
                                                    label: option.label,
                                                }))}
                                                value={String(height)}
                                                allowDeselect={false}
                                                onChange={(value) =>
                                                    value && setHeight(Number(value))
                                                }
                                                disabled={busy || mode === "copy"}
                                            />
                                        </Grid.Col>

                                        <Grid.Col span={{ base: 6, sm: 4 }}>
                                            <Select
                                                label="Quality"
                                                data={Object.entries(QUALITY_PRESETS).map(
                                                    ([value, preset]) => ({
                                                        value,
                                                        label: preset.label,
                                                    }),
                                                )}
                                                value={quality}
                                                allowDeselect={false}
                                                onChange={(value) =>
                                                    value && setQuality(value as CompressQuality)
                                                }
                                                disabled={busy || mode === "copy"}
                                            />
                                        </Grid.Col>

                                        <Grid.Col span={{ base: 6, sm: 4 }}>
                                            <Select
                                                label="Encoder speed"
                                                data={Object.entries(SPEED_PRESETS).map(
                                                    ([value, preset]) => ({
                                                        value,
                                                        label: preset.label,
                                                    }),
                                                )}
                                                value={speed}
                                                allowDeselect={false}
                                                onChange={(value) =>
                                                    value && setSpeed(value as CompressSpeed)
                                                }
                                                disabled={busy || mode === "copy"}
                                            />
                                        </Grid.Col>
                                    </Grid>

                                    <Text c="dimmed" fz={12} mt={14}>
                                        {mode === "copy"
                                            ? "Stream copy keeps the original video and audio data, so it is nearly instant. It only works when the source codecs fit the chosen container."
                                            : "Re-encoding decodes and rebuilds every frame, so the result is smaller but takes longer. Metadata is removed from the output."}
                                    </Text>
                                </Accordion.Panel>
                            </Accordion.Item>
                        </Accordion>

                        {copyBlocked && copyCompatibility?.reason && (
                            <Alert
                                color="red"
                                variant="light"
                                icon={<IconAlertTriangle />}
                                title="Stream copy is not possible"
                            >
                                <Text size="sm">{copyCompatibility.reason}</Text>
                            </Alert>
                        )}

                        {!copyBlocked &&
                            warnings.map((warning) => (
                                <Alert
                                    key={warning}
                                    color="yellow"
                                    variant="light"
                                    icon={<IconAlertTriangle />}
                                >
                                    <Text size="sm">{warning}</Text>
                                </Alert>
                            ))}

                        {busy && (
                            <MediaProgress
                                label={
                                    phase === "loading"
                                        ? PHASE_LABELS.loading
                                        : `${PHASE_LABELS[phase ?? "encoding"]} ${Math.round(progress)}%`
                                }
                                value={progress}
                                onCancel={() => abortRef.current?.abort()}
                                detail={trimEnabled ? "The trimmed range is encoded." : undefined}
                            />
                        )}

                        {error && (
                            <Alert
                                color="red"
                                variant="light"
                                icon={<IconAlertTriangle />}
                                title="The video could not be compressed"
                            >
                                <Text size="sm">{error}</Text>
                            </Alert>
                        )}

                        <Group justify="space-between">
                            <Button
                                variant="light"
                                color="red"
                                leftSection={<IconReload size={16} />}
                                onClick={resetAll}
                                disabled={busy}
                            >
                                Choose another video
                            </Button>
                            <Button
                                leftSection={<IconArrowsMinimize size={16} />}
                                onClick={() => void handleCompress()}
                                loading={busy}
                                disabled={busy || !canRun}
                            >
                                Compress video
                            </Button>
                        </Group>
                    </Stack>
                ) : (
                    <Stack gap="lg">
                        <Box pos="relative">
                            <LoadingOverlay
                                visible={loadingFile}
                                overlayProps={{ blur: 2 }}
                                loaderProps={{ children: "Reading the video…" }}
                            />
                            <MediaDropZone
                                onFiles={addFiles}
                                maxFiles={1}
                                disabled={loadingFile}
                                subtitle="MP4, MOV, MKV, and WebM · the source codecs are detected locally"
                            />
                        </Box>

                        <Group justify="center" gap={6}>
                            <IconShieldCheck size={15} color="var(--mantine-color-teal-6)" />
                            <Text size="xs" c="dimmed">
                                Compression runs in this tab. Nothing is uploaded, and the output
                                metadata is removed.
                            </Text>
                        </Group>
                    </Stack>
                )}
            </Container>
        </>
    );
}

export default VideoCompress;
