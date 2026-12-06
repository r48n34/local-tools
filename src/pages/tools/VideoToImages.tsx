import {
    Accordion,
    Alert,
    Box,
    Button,
    Container,
    Grid,
    Group,
    LoadingOverlay,
    NumberInput,
    SegmentedControl,
    Select,
    Stack,
    Text,
    Title,
} from "@mantine/core";
import type { FileWithPath } from "@mantine/dropzone";
import {
    IconAlertTriangle,
    IconDownload,
    IconFileZip,
    IconPhotoDown,
    IconReload,
} from "@tabler/icons-react";
import { useEffect, useRef, useState } from "react";
import { Helmet } from "react-helmet-async";
import toast from "react-hot-toast";
import FrameGrid from "../../components/tools/VideoToImages/FrameGrid";
import MediaDropZone from "../../components/tools/media/MediaDropZone";
import MediaProgress from "../../components/tools/media/MediaProgress";
import VideoTrimControls from "../../components/tools/media/VideoTrimControls";
import type {
    FrameExtractionResult,
    FrameFormat,
    FrameOutputMode,
    FramePhase,
    FrameSamplingMode,
    FrameSettings,
} from "../../types/videoToImages";
import type { VideoClip } from "../../types/videoEditor";
import { formatFileSize } from "../../utils/audioExtractorUtils";
import { downloadBlob, toDownloadFileZip } from "../../utils/downloadFile";
import { extractFrames } from "../../utils/videoToImages";
import {
    FRAME_QUALITY_OPTIONS,
    FRAME_WIDTH_OPTIONS,
    MAX_FRAMES,
    MAX_SHEET_FRAMES,
    SHEET_TILE_WIDTH_OPTIONS,
    estimateFrameCount,
    getFrameZipName,
    validateFrameSettings,
} from "../../utils/videoToImagesUtils";
import { createVideoClip, disposeVideoClip } from "../../utils/videoEditorUtils";

const PHASE_LABELS: Record<FramePhase, string> = {
    loading: "Loading the local video engine…",
    extracting: "Extracting frames…",
    collecting: "Collecting the images…",
};

const OUTPUT_OPTIONS = [
    { value: "frames", label: "Frame sequence" },
    { value: "sheet", label: "Contact sheet" },
];

const SAMPLING_OPTIONS = [
    { value: "interval", label: "Every N seconds" },
    { value: "count", label: "N frames" },
];

const FORMAT_OPTIONS: { value: FrameFormat; label: string }[] = [
    { value: "jpg", label: "JPEG" },
    { value: "png", label: "PNG" },
    { value: "webp", label: "WebP" },
];

interface FrameOutput {
    name: string;
    blob: Blob;
    size: number;
    url: string;
}

type SheetOutput = FrameOutput;

function VideoToImages() {
    const [clip, setClip] = useState<VideoClip | null>(null);
    const [range, setRange] = useState({ start: 0, end: 0 });
    const [outputMode, setOutputMode] = useState<FrameOutputMode>("frames");
    const [sampling, setSampling] = useState<FrameSamplingMode>("interval");
    const [intervalSeconds, setIntervalSeconds] = useState(1);
    const [count, setCount] = useState(12);
    const [format, setFormat] = useState<FrameFormat>("jpg");
    const [width, setWidth] = useState<number | null>(1280);
    const [tileWidth, setTileWidth] = useState(320);
    const [quality, setQuality] = useState(85);
    const [loadingFile, setLoadingFile] = useState(false);
    const [phase, setPhase] = useState<FramePhase | null>(null);
    const [progress, setProgress] = useState(0);
    const [error, setError] = useState<string | null>(null);
    const [frames, setFrames] = useState<FrameOutput[]>([]);
    const [sheet, setSheet] = useState<SheetOutput | null>(null);
    const abortRef = useRef<AbortController | null>(null);
    const clipRef = useRef<VideoClip | null>(null);
    const urlsRef = useRef<string[]>([]);

    const busy = phase !== null;
    const settings: FrameSettings = {
        outputMode,
        sampling: outputMode === "sheet" ? "count" : sampling,
        interval: intervalSeconds,
        count,
        format,
        width,
        tileWidth,
        quality,
        start: range.start,
        end: range.end,
    };
    const limit = outputMode === "sheet" ? MAX_SHEET_FRAMES : MAX_FRAMES;
    const estimated = estimateFrameCount(settings, clip?.duration ?? 0);
    const rawEstimate =
        settings.sampling === "count"
            ? count
            : Math.floor(Math.max(0, range.end - range.start) / Math.max(intervalSeconds, 0.1)) + 1;
    const capped = outputMode === "frames" && rawEstimate > MAX_FRAMES;
    const totalSize = frames.reduce((total, frame) => total + frame.size, 0);
    const hasResult = frames.length > 0 || sheet !== null;

    useEffect(() => {
        clipRef.current = clip;
    }, [clip]);

    useEffect(() => {
        const urls = urlsRef;
        return () => {
            abortRef.current?.abort();
            if (clipRef.current) {
                disposeVideoClip(clipRef.current);
            }
            urls.current.forEach((url) => URL.revokeObjectURL(url));
            urls.current = [];
        };
    }, []);

    function releaseUrls() {
        urlsRef.current.forEach((url) => URL.revokeObjectURL(url));
        urlsRef.current = [];
    }

    function applyResult(result: FrameExtractionResult) {
        releaseUrls();

        const nextFrames = result.frames.map((frame) => ({
            name: frame.name,
            blob: frame.blob,
            size: frame.blob.size,
            url: URL.createObjectURL(frame.blob),
        }));
        const nextSheet = result.sheet
            ? {
                  name: result.sheet.name,
                  blob: result.sheet.blob,
                  size: result.sheet.blob.size,
                  url: URL.createObjectURL(result.sheet.blob),
              }
            : null;

        urlsRef.current = [
            ...nextFrames.map((frame) => frame.url),
            ...(nextSheet ? [nextSheet.url] : []),
        ];
        setFrames(nextFrames);
        setSheet(nextSheet);
    }

    async function addFiles(files: FileWithPath[]) {
        const file = files[0];
        if (!file || loadingFile || busy) {
            return;
        }

        setLoadingFile(true);
        setError(null);
        releaseUrls();
        setFrames([]);
        setSheet(null);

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
        releaseUrls();
        setClip(null);
        setFrames([]);
        setSheet(null);
        setError(null);
        setProgress(0);
        setPhase(null);
        setRange({ start: 0, end: 0 });
    }

    function backToConfig() {
        releaseUrls();
        setFrames([]);
        setSheet(null);
        setError(null);
        setProgress(0);
    }

    async function handleExtract() {
        if (!clip || busy) {
            return;
        }

        const controller = new AbortController();
        abortRef.current = controller;
        setError(null);
        setProgress(0);

        try {
            validateFrameSettings(settings, clip.duration);
            setPhase("loading");
            const result = await extractFrames(
                clip.file,
                settings,
                clip.duration,
                { onPhase: setPhase, onProgress: setProgress },
                controller.signal,
            );
            applyResult(result);
            toast.success(
                result.sheet
                    ? "Contact sheet ready."
                    : `Extracted ${result.frames.length} frame${result.frames.length === 1 ? "" : "s"}.`,
            );
        } catch (caught) {
            if (
                controller.signal.aborted ||
                (caught instanceof DOMException && caught.name === "AbortError")
            ) {
                toast("Frame extraction cancelled");
            } else {
                setError(
                    caught instanceof Error
                        ? caught.message
                        : "The frames could not be extracted. Try a wider range.",
                );
            }
        } finally {
            abortRef.current = null;
            setPhase(null);
            setProgress(0);
        }
    }

    async function downloadZip() {
        if (frames.length === 0 || !clip) {
            return;
        }
        try {
            await toDownloadFileZip(
                frames.map((frame) => ({ name: frame.name, blob: frame.blob })),
                getFrameZipName(clip.file.name),
            );
            toast.success("ZIP archive downloaded");
        } catch {
            toast.error("Could not create the ZIP file.");
        }
    }

    return (
        <>
            <Helmet>
                <title>Video to Images | Local Tools</title>
            </Helmet>

            <Container size="lg">
                <Title order={1} ta="center" fw={300} mt={12}>
                    <IconPhotoDown size={30} /> Video to Images
                </Title>
                <Text ta="center" fz="lg" c="dimmed" mb="xl">
                    Grab frames or a contact sheet from a video — decoded on this device
                </Text>

                {hasResult ? (
                    <Stack gap="lg">
                        {sheet ? (
                            <Stack gap="md">
                                <Box
                                    p="md"
                                    style={{
                                        border: "1px solid var(--mantine-color-default-border)",
                                        borderRadius: 10,
                                        display: "grid",
                                        placeItems: "center",
                                        overflow: "auto",
                                    }}
                                >
                                    <img
                                        src={sheet.url}
                                        alt={sheet.name}
                                        style={{ maxWidth: "100%", display: "block" }}
                                    />
                                </Box>

                                <Group justify="space-between" align="center" wrap="wrap">
                                    <Stack gap={2}>
                                        <Text fw={600}>{sheet.name}</Text>
                                        <Text size="sm" c="dimmed">
                                            {formatFileSize(sheet.size)} ·{" "}
                                            {Math.min(count, MAX_SHEET_FRAMES)} tiles
                                        </Text>
                                    </Stack>
                                    <Group>
                                        <Button
                                            variant="light"
                                            leftSection={<IconReload size={16} />}
                                            onClick={backToConfig}
                                        >
                                            Extract again
                                        </Button>
                                        <Button
                                            leftSection={<IconDownload size={16} />}
                                            onClick={() => downloadBlob(sheet.blob, sheet.name)}
                                        >
                                            Download sheet
                                        </Button>
                                    </Group>
                                </Group>
                            </Stack>
                        ) : (
                            <Stack gap="md">
                                <Group justify="space-between" align="center" wrap="wrap">
                                    <Stack gap={2}>
                                        <Text fw={600}>
                                            {frames.length} frame{frames.length === 1 ? "" : "s"}
                                        </Text>
                                        <Text size="sm" c="dimmed">
                                            {formatFileSize(totalSize)} · {format.toUpperCase()}
                                        </Text>
                                    </Stack>
                                    <Group>
                                        <Button
                                            variant="light"
                                            leftSection={<IconReload size={16} />}
                                            onClick={backToConfig}
                                        >
                                            Extract again
                                        </Button>
                                        <Button
                                            leftSection={<IconFileZip size={16} />}
                                            onClick={() => void downloadZip()}
                                        >
                                            Download all (ZIP)
                                        </Button>
                                    </Group>
                                </Group>

                                <FrameGrid
                                    items={frames}
                                    onDownload={(index) => {
                                        const frame = frames[index];
                                        if (frame) {
                                            downloadBlob(frame.blob, frame.name);
                                        }
                                    }}
                                />
                            </Stack>
                        )}

                        <Group justify="space-between">
                            <Button
                                variant="subtle"
                                color="red"
                                leftSection={<IconReload size={16} />}
                                onClick={resetAll}
                            >
                                Choose another video
                            </Button>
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
                                <Accordion.Control>Extraction settings</Accordion.Control>
                                <Accordion.Panel>
                                    <Grid>
                                        <Grid.Col span={{ base: 12, sm: 4 }}>
                                            <Text fw={500} fz={14} mb={6}>
                                                Output
                                            </Text>
                                            <SegmentedControl
                                                fullWidth
                                                data={OUTPUT_OPTIONS}
                                                value={outputMode}
                                                onChange={(value) =>
                                                    setOutputMode(value as FrameOutputMode)
                                                }
                                                disabled={busy}
                                            />
                                        </Grid.Col>

                                        {outputMode === "frames" && (
                                            <Grid.Col span={{ base: 12, sm: 4 }}>
                                                <Text fw={500} fz={14} mb={6}>
                                                    Sampling
                                                </Text>
                                                <SegmentedControl
                                                    fullWidth
                                                    data={SAMPLING_OPTIONS}
                                                    value={sampling}
                                                    onChange={(value) =>
                                                        setSampling(value as FrameSamplingMode)
                                                    }
                                                    disabled={busy}
                                                />
                                            </Grid.Col>
                                        )}

                                        <Grid.Col span={{ base: 6, sm: 2 }}>
                                            {settings.sampling === "interval" ? (
                                                <NumberInput
                                                    label="Interval"
                                                    value={intervalSeconds}
                                                    onChange={(value) =>
                                                        setIntervalSeconds(
                                                            typeof value === "number"
                                                                ? value
                                                                : Number(value) || 0,
                                                        )
                                                    }
                                                    min={0.1}
                                                    max={60}
                                                    step={0.1}
                                                    decimalScale={1}
                                                    suffix=" s"
                                                    disabled={busy}
                                                />
                                            ) : (
                                                <NumberInput
                                                    label={
                                                        outputMode === "sheet" ? "Tiles" : "Frames"
                                                    }
                                                    value={count}
                                                    onChange={(value) =>
                                                        setCount(
                                                            typeof value === "number"
                                                                ? value
                                                                : Number(value) || 0,
                                                        )
                                                    }
                                                    min={1}
                                                    max={limit}
                                                    step={1}
                                                    allowDecimal={false}
                                                    disabled={busy}
                                                />
                                            )}
                                        </Grid.Col>

                                        <Grid.Col span={{ base: 6, sm: 2 }}>
                                            <Select
                                                label="Format"
                                                data={FORMAT_OPTIONS}
                                                value={format}
                                                allowDeselect={false}
                                                onChange={(value) =>
                                                    value && setFormat(value as FrameFormat)
                                                }
                                                disabled={busy}
                                            />
                                        </Grid.Col>

                                        {outputMode === "frames" ? (
                                            <Grid.Col span={{ base: 6, sm: 3 }}>
                                                <Select
                                                    label="Frame width"
                                                    data={[
                                                        {
                                                            value: "source",
                                                            label: "Source resolution",
                                                        },
                                                        ...FRAME_WIDTH_OPTIONS.map((value) => ({
                                                            value: String(value),
                                                            label: `${value} px`,
                                                        })),
                                                    ]}
                                                    value={
                                                        width === null ? "source" : String(width)
                                                    }
                                                    allowDeselect={false}
                                                    onChange={(value) =>
                                                        setWidth(
                                                            !value || value === "source"
                                                                ? null
                                                                : Number(value),
                                                        )
                                                    }
                                                    disabled={busy}
                                                />
                                            </Grid.Col>
                                        ) : (
                                            <Grid.Col span={{ base: 6, sm: 3 }}>
                                                <Select
                                                    label="Tile width"
                                                    data={SHEET_TILE_WIDTH_OPTIONS.map((value) => ({
                                                        value: String(value),
                                                        label: `${value} px`,
                                                    }))}
                                                    value={String(tileWidth)}
                                                    allowDeselect={false}
                                                    onChange={(value) =>
                                                        value && setTileWidth(Number(value))
                                                    }
                                                    disabled={busy}
                                                />
                                            </Grid.Col>
                                        )}

                                        {format !== "png" && (
                                            <Grid.Col span={{ base: 6, sm: 3 }}>
                                                <Select
                                                    label="Quality"
                                                    data={FRAME_QUALITY_OPTIONS.map((value) => ({
                                                        value: String(value),
                                                        label: `${value}%`,
                                                    }))}
                                                    value={String(quality)}
                                                    allowDeselect={false}
                                                    onChange={(value) =>
                                                        value && setQuality(Number(value))
                                                    }
                                                    disabled={busy}
                                                />
                                            </Grid.Col>
                                        )}
                                    </Grid>

                                    <Text c="dimmed" fz={12} mt={14}>
                                        {outputMode === "sheet"
                                            ? `About ${Math.min(count, MAX_SHEET_FRAMES)} tiles in a ${Math.ceil(Math.sqrt(Math.min(count, MAX_SHEET_FRAMES)))}-column grid.`
                                            : `About ${estimated} frame${estimated === 1 ? "" : "s"} will be written${capped ? ` (the first ${MAX_FRAMES} are kept)` : ""}.`}
                                    </Text>
                                </Accordion.Panel>
                            </Accordion.Item>
                        </Accordion>

                        {busy && (
                            <MediaProgress
                                label={
                                    phase === "loading"
                                        ? PHASE_LABELS.loading
                                        : `${PHASE_LABELS[phase ?? "extracting"]} ${Math.round(progress)}%`
                                }
                                value={progress}
                                onCancel={() => abortRef.current?.abort()}
                            />
                        )}

                        {error && (
                            <Alert
                                color="red"
                                variant="light"
                                icon={<IconAlertTriangle />}
                                title="The frames could not be extracted"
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
                                leftSection={<IconPhotoDown size={16} />}
                                onClick={() => void handleExtract()}
                                loading={busy}
                                disabled={busy || range.end - range.start < 0.1}
                            >
                                {outputMode === "sheet" ? "Create sheet" : "Extract frames"}
                            </Button>
                        </Group>
                    </Stack>
                ) : (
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
                            subtitle="MP4, WebM, MOV, and MKV · frames are decoded in your browser"
                        />
                    </Box>
                )}
            </Container>
        </>
    );
}

export default VideoToImages;
