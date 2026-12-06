import {
    Accordion,
    Alert,
    Box,
    Button,
    Container,
    Group,
    LoadingOverlay,
    SegmentedControl,
    Select,
    SimpleGrid,
    Stack,
    Text,
    ThemeIcon,
    Title,
} from "@mantine/core";
import type { FileWithPath } from "@mantine/dropzone";
import {
    IconAlertTriangle,
    IconClock,
    IconDownload,
    IconMovie,
    IconReload,
    IconScissors,
    IconShieldCheck,
} from "@tabler/icons-react";
import { useEffect, useRef, useState } from "react";
import { Helmet } from "react-helmet-async";
import toast from "react-hot-toast";
import MediaDropZone from "../../components/tools/media/MediaDropZone";
import MediaProgress from "../../components/tools/media/MediaProgress";
import VideoTrimControls from "../../components/tools/media/VideoTrimControls";
import type {
    QuickTrimContainer,
    QuickTrimMode,
    QuickTrimPhase,
    QuickTrimResult,
} from "../../types/quickTrim";
import type { VideoClip } from "../../types/videoEditor";
import { formatAudioTimestamp, formatFileSize } from "../../utils/audioExtractorUtils";
import { downloadBlob } from "../../utils/downloadFile";
import { CopyNotSupportedError, quickTrimVideo } from "../../utils/quickTrim";
import { createVideoClip, disposeVideoClip } from "../../utils/videoEditorUtils";

const PHASE_LABELS: Record<QuickTrimPhase, string> = {
    loading: "Loading the local video engine…",
    preparing: "Preparing the video…",
    cutting: "Cutting the clip…",
    probing: "Checking the result…",
};

const MODE_OPTIONS = [
    { value: "copy", label: "Fast cut" },
    { value: "precise", label: "Precise cut" },
];

interface TrimResultView extends QuickTrimResult {
    url: string;
}

function QuickTrim() {
    const [clip, setClip] = useState<VideoClip | null>(null);
    const [range, setRange] = useState({ start: 0, end: 0 });
    const [mode, setMode] = useState<QuickTrimMode>("copy");
    const [container, setContainer] = useState<QuickTrimContainer>("source");
    const [loadingFile, setLoadingFile] = useState(false);
    const [phase, setPhase] = useState<QuickTrimPhase | null>(null);
    const [progress, setProgress] = useState(0);
    const [error, setError] = useState<string | null>(null);
    const [canRetryPrecise, setCanRetryPrecise] = useState(false);
    const [result, setResult] = useState<TrimResultView | null>(null);
    const abortRef = useRef<AbortController | null>(null);
    const clipRef = useRef<VideoClip | null>(null);

    const busy = phase !== null;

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
            if (clipRef.current) {
                disposeVideoClip(clipRef.current);
            }
        },
        [],
    );

    const containerOptions = [
        { value: "source", label: "Same as source" },
        { value: "mp4", label: "MP4" },
        { value: "mkv", label: "MKV — safest for copying" },
        { value: "mov", label: "MOV" },
        { value: "webm", label: "WebM", disabled: mode === "precise" },
    ];

    async function addFiles(files: FileWithPath[]) {
        const file = files[0];
        if (!file || loadingFile || busy) {
            return;
        }

        setLoadingFile(true);
        setError(null);
        setCanRetryPrecise(false);
        setResult(null);

        try {
            const next = await createVideoClip(file);
            setClip(next);
            setRange({ start: 0, end: next.duration });
        } catch {
            toast.error("This video cannot be previewed by your browser.");
        } finally {
            setLoadingFile(false);
        }
    }

    function resetAll() {
        abortRef.current?.abort();
        if (clip) {
            disposeVideoClip(clip);
        }
        setClip(null);
        setResult(null);
        setError(null);
        setCanRetryPrecise(false);
        setProgress(0);
        setPhase(null);
        setRange({ start: 0, end: 0 });
    }

    async function handleCut(modeOverride?: QuickTrimMode) {
        if (!clip || busy) {
            return;
        }

        const activeMode = modeOverride ?? mode;
        if (activeMode !== mode) {
            setMode(activeMode);
        }

        const controller = new AbortController();
        abortRef.current = controller;
        setError(null);
        setCanRetryPrecise(false);
        setResult(null);
        setProgress(0);
        setPhase("loading");

        try {
            const next = await quickTrimVideo(
                clip.file,
                range,
                clip.duration,
                activeMode,
                container,
                {
                    onPhase: setPhase,
                    onProgress: setProgress,
                },
                controller.signal,
            );
            setResult({ ...next, url: URL.createObjectURL(next.blob) });
            toast.success("Your clip is ready.");
        } catch (caught) {
            if (
                controller.signal.aborted ||
                (caught instanceof DOMException && caught.name === "AbortError")
            ) {
                toast("Trim cancelled");
            } else if (caught instanceof CopyNotSupportedError) {
                setError(caught.message);
                setCanRetryPrecise(true);
            } else {
                setError(
                    caught instanceof Error
                        ? caught.message
                        : "The video could not be trimmed. Try a shorter range.",
                );
            }
        } finally {
            abortRef.current = null;
            setPhase(null);
            setProgress(0);
        }
    }

    function changeMode(value: string) {
        const nextMode = value as QuickTrimMode;
        setMode(nextMode);
        if (nextMode === "precise" && container === "webm") {
            setContainer("mp4");
        }
    }

    return (
        <>
            <Helmet>
                <title>Quick Video Trimmer | Local Tools</title>
            </Helmet>

            <Container size="lg">
                <Title order={1} ta="center" fw={300} mt={12}>
                    <IconScissors size={30} /> Quick Video Trimmer
                </Title>
                <Text ta="center" fz="lg" c="dimmed" mb="xl">
                    Cut a clip in seconds without re-encoding — nothing leaves this device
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
                                    {formatFileSize(result.blob.size)} · requested{" "}
                                    {formatAudioTimestamp(result.requestedDuration)}
                                    {result.actualDuration !== null
                                        ? ` · actual ${formatAudioTimestamp(result.actualDuration)}`
                                        : ""}
                                </Text>
                            </Stack>

                            <Group>
                                <Button
                                    variant="light"
                                    leftSection={<IconReload size={16} />}
                                    onClick={resetAll}
                                >
                                    Trim another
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
                        <VideoTrimControls
                            src={clip.objectUrl}
                            duration={clip.duration}
                            value={range}
                            onChange={setRange}
                            disabled={busy}
                        />

                        <Accordion defaultValue="settings">
                            <Accordion.Item value="settings">
                                <Accordion.Control>Cut settings</Accordion.Control>
                                <Accordion.Panel>
                                    <SimpleGrid cols={{ base: 1, sm: 2 }} spacing="md">
                                        <Stack gap={6}>
                                            <Text fw={500} fz={14}>
                                                Cut mode
                                            </Text>
                                            <SegmentedControl
                                                fullWidth
                                                data={MODE_OPTIONS}
                                                value={mode}
                                                onChange={changeMode}
                                                disabled={busy}
                                            />
                                        </Stack>

                                        <Select
                                            label="Output container"
                                            description="Same as source keeps the original format"
                                            data={containerOptions}
                                            value={container}
                                            allowDeselect={false}
                                            onChange={(value) =>
                                                value && setContainer(value as QuickTrimContainer)
                                            }
                                            disabled={busy}
                                        />
                                    </SimpleGrid>

                                    <Text c="dimmed" fz={12} mt={14}>
                                        {mode === "copy"
                                            ? "Fast cut copies the existing streams, so it is almost instant. The clip starts at the nearest keyframe before your start time and ends at the requested time."
                                            : "Precise cut re-encodes the clip for frame-accurate edges. It is slower, especially for long or high-resolution videos."}
                                    </Text>
                                </Accordion.Panel>
                            </Accordion.Item>
                        </Accordion>

                        {busy && (
                            <MediaProgress
                                label={
                                    phase === "cutting"
                                        ? `${PHASE_LABELS.cutting} ${Math.round(progress)}%`
                                        : PHASE_LABELS[phase ?? "loading"]
                                }
                                value={phase === "probing" ? 99 : progress}
                                onCancel={() => abortRef.current?.abort()}
                            />
                        )}

                        {error && (
                            <Alert
                                color="red"
                                variant="light"
                                icon={<IconAlertTriangle />}
                                title="This cut did not finish"
                            >
                                <Text size="sm">{error}</Text>
                                {canRetryPrecise && (
                                    <Button
                                        mt="sm"
                                        size="compact-sm"
                                        variant="light"
                                        leftSection={<IconScissors size={14} />}
                                        onClick={() => void handleCut("precise")}
                                    >
                                        Retry with precise cut
                                    </Button>
                                )}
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
                                leftSection={<IconScissors size={16} />}
                                onClick={() => void handleCut()}
                                loading={busy}
                                disabled={busy || range.end - range.start < 0.1}
                            >
                                Cut video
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
                            <MediaDropZone onFiles={addFiles} maxFiles={1} disabled={loadingFile} />
                        </Box>

                        <SimpleGrid cols={{ base: 1, sm: 3 }} spacing="md">
                            {[
                                {
                                    icon: <IconClock size={18} />,
                                    title: "Near-instant cuts",
                                    text: "Stream copy removes the re-encoding step, so a 30 second cut finishes in a moment.",
                                },
                                {
                                    icon: <IconShieldCheck size={18} />,
                                    title: "Private by default",
                                    text: "The file is mounted into the browser's own ffmpeg engine. Nothing is uploaded.",
                                },
                                {
                                    icon: <IconMovie size={18} />,
                                    title: "MP4, MKV, MOV, WebM",
                                    text: "Keep the source container or convert the cut to a friendlier format.",
                                },
                            ].map((item) => (
                                <Box
                                    key={item.title}
                                    p="md"
                                    style={{
                                        border: "1px solid var(--mantine-color-default-border)",
                                        borderRadius: 10,
                                    }}
                                >
                                    <Group gap={8} mb={6}>
                                        <ThemeIcon
                                            size={28}
                                            radius="md"
                                            variant="light"
                                            color="blue"
                                        >
                                            {item.icon}
                                        </ThemeIcon>
                                        <Text fw={600} size="sm">
                                            {item.title}
                                        </Text>
                                    </Group>
                                    <Text size="xs" c="dimmed">
                                        {item.text}
                                    </Text>
                                </Box>
                            ))}
                        </SimpleGrid>
                    </Stack>
                )}
            </Container>
        </>
    );
}

export default QuickTrim;
