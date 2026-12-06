import {
    Accordion,
    Alert,
    Box,
    Button,
    Container,
    Grid,
    Group,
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
    IconDownload,
    IconGif,
    IconMovie,
    IconReload,
    IconShieldCheck,
} from "@tabler/icons-react";
import { useEffect, useRef, useState } from "react";
import { Helmet } from "react-helmet-async";
import toast from "react-hot-toast";
import MediaDropZone from "../../components/tools/media/MediaDropZone";
import MediaProgress from "../../components/tools/media/MediaProgress";
import VideoTrimControls from "../../components/tools/media/VideoTrimControls";
import type { GifDither, GifOutputFormat, GifPhase, GifSettings } from "../../types/gifMaker";
import type { VideoClip } from "../../types/videoEditor";
import { formatAudioTimestamp, formatFileSize } from "../../utils/audioExtractorUtils";
import { downloadBlob } from "../../utils/downloadFile";
import { makeGif } from "../../utils/gifMaker";
import {
    GIF_COLOR_OPTIONS,
    GIF_FPS_OPTIONS,
    GIF_LONG_SECONDS,
    GIF_MAX_SECONDS,
    GIF_WIDTH_OPTIONS,
    WEBP_QUALITY_OPTIONS,
    getGifMimeType,
    gifRangeWarning,
    validateGifSettings,
} from "../../utils/gifMakerUtils";
import { createVideoClip, disposeVideoClip } from "../../utils/videoEditorUtils";

const PHASE_LABELS: Record<GifPhase, string> = {
    loading: "Loading the local animation engine…",
    palette: "Analyzing colors…",
    encoding: "Encoding the animation…",
};

const FORMAT_OPTIONS = [
    { value: "gif", label: "GIF" },
    { value: "webp", label: "Animated WebP" },
];

const DITHER_OPTIONS = [
    { value: "bayer", label: "Bayer — fast" },
    { value: "floyd_steinberg", label: "Floyd–Steinberg — smooth" },
    { value: "none", label: "None — smallest" },
];

interface GifResultView {
    blob: Blob;
    fileName: string;
    mimeType: string;
    duration: number;
    url: string;
}

function GifMaker() {
    const [clip, setClip] = useState<VideoClip | null>(null);
    const [range, setRange] = useState({ start: 0, end: 0 });
    const [format, setFormat] = useState<GifOutputFormat>("gif");
    const [fps, setFps] = useState(12);
    const [width, setWidth] = useState(480);
    const [loop, setLoop] = useState(true);
    const [colors, setColors] = useState(256);
    const [dither, setDither] = useState<GifDither>("bayer");
    const [webpQuality, setWebpQuality] = useState(80);
    const [loadingFile, setLoadingFile] = useState(false);
    const [phase, setPhase] = useState<GifPhase | null>(null);
    const [progress, setProgress] = useState(0);
    const [error, setError] = useState<string | null>(null);
    const [result, setResult] = useState<GifResultView | null>(null);
    const abortRef = useRef<AbortController | null>(null);
    const clipRef = useRef<VideoClip | null>(null);

    const busy = phase !== null;
    const length = Math.max(0, range.end - range.start);
    const settings: GifSettings = {
        format,
        start: range.start,
        end: range.end,
        fps,
        width,
        loop,
        colors,
        dither,
        webpQuality,
    };
    const warning = gifRangeWarning(settings);
    const tooLong = length > GIF_MAX_SECONDS;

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

    async function addFiles(files: FileWithPath[]) {
        const file = files[0];
        if (!file || loadingFile || busy) {
            return;
        }

        setLoadingFile(true);
        setError(null);
        setResult(null);

        try {
            const next = await createVideoClip(file);
            setClip(next);
            setRange({ start: 0, end: Math.min(5, next.duration) });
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
        setProgress(0);
        setPhase(null);
        setRange({ start: 0, end: 0 });
    }

    async function handleGenerate() {
        if (!clip || busy) {
            return;
        }

        const controller = new AbortController();
        abortRef.current = controller;
        setError(null);
        setResult(null);
        setProgress(0);

        try {
            validateGifSettings(settings, clip.duration);
            setPhase("loading");
            const next = await makeGif(
                clip.file,
                settings,
                clip.duration,
                { onPhase: setPhase, onProgress: setProgress },
                controller.signal,
            );
            setResult({ ...next, url: URL.createObjectURL(next.blob) });
            toast.success("Your animation is ready.");
        } catch (caught) {
            if (
                controller.signal.aborted ||
                (caught instanceof DOMException && caught.name === "AbortError")
            ) {
                toast("Animation cancelled");
            } else {
                setError(
                    caught instanceof Error
                        ? caught.message
                        : "The animation could not be created. Try a shorter clip.",
                );
            }
        } finally {
            abortRef.current = null;
            setPhase(null);
            setProgress(0);
        }
    }

    return (
        <>
            <Helmet>
                <title>GIF Maker | Local Tools</title>
            </Helmet>

            <Container size="lg">
                <Title order={1} ta="center" fw={300} mt={12}>
                    <IconGif size={32} /> GIF Maker
                </Title>
                <Text ta="center" fz="lg" c="dimmed" mb="xl">
                    Turn a short video into an animated GIF or WebP — locally
                </Text>

                {result ? (
                    <Stack gap="md">
                        <Box
                            p="md"
                            style={{
                                border: "1px solid var(--mantine-color-default-border)",
                                borderRadius: 10,
                                display: "grid",
                                placeItems: "center",
                            }}
                        >
                            <img
                                src={result.url}
                                alt={result.fileName}
                                style={{ maxWidth: "100%", maxHeight: 420, display: "block" }}
                            />
                        </Box>

                        <Group justify="space-between" align="center" wrap="wrap">
                            <Stack gap={2}>
                                <Text fw={600}>{result.fileName}</Text>
                                <Text size="sm" c="dimmed">
                                    {formatFileSize(result.blob.size)} ·{" "}
                                    {formatAudioTimestamp(result.duration)} ·{" "}
                                    {result.mimeType === "image/gif" ? "GIF" : "Animated WebP"}
                                </Text>
                            </Stack>

                            <Group>
                                <Button
                                    variant="light"
                                    leftSection={<IconReload size={16} />}
                                    onClick={resetAll}
                                >
                                    Make another
                                </Button>
                                <Button
                                    leftSection={<IconDownload size={16} />}
                                    onClick={() => downloadBlob(result.blob, result.fileName)}
                                >
                                    Download
                                </Button>
                            </Group>
                        </Group>

                        <Text size="xs" c="dimmed" ta="center">
                            {getGifMimeType(format) === "image/webp"
                                ? "Animated WebP is usually much smaller than GIF. Most modern browsers animate it."
                                : "GIF files are large by nature. Short clips, smaller widths, and fewer colors keep them manageable."}
                        </Text>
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
                                <Accordion.Control>Animation settings</Accordion.Control>
                                <Accordion.Panel>
                                    <Grid>
                                        <Grid.Col span={{ base: 12, sm: 6 }}>
                                            <Text fw={500} fz={14} mb={6}>
                                                Format
                                            </Text>
                                            <SegmentedControl
                                                fullWidth
                                                data={FORMAT_OPTIONS}
                                                value={format}
                                                onChange={(value) =>
                                                    setFormat(value as GifOutputFormat)
                                                }
                                                disabled={busy}
                                            />
                                        </Grid.Col>

                                        <Grid.Col span={{ base: 6, sm: 3 }}>
                                            <Select
                                                label="Width"
                                                data={GIF_WIDTH_OPTIONS.map((value) => ({
                                                    value: String(value),
                                                    label: `${value} px`,
                                                }))}
                                                value={String(width)}
                                                allowDeselect={false}
                                                onChange={(value) =>
                                                    value && setWidth(Number(value))
                                                }
                                                disabled={busy}
                                            />
                                        </Grid.Col>

                                        <Grid.Col span={{ base: 6, sm: 3 }}>
                                            <Select
                                                label="Frame rate"
                                                data={GIF_FPS_OPTIONS.map((value) => ({
                                                    value: String(value),
                                                    label: `${value} fps`,
                                                }))}
                                                value={String(fps)}
                                                allowDeselect={false}
                                                onChange={(value) => value && setFps(Number(value))}
                                                disabled={busy}
                                            />
                                        </Grid.Col>

                                        {format === "gif" ? (
                                            <>
                                                <Grid.Col span={{ base: 6, sm: 3 }}>
                                                    <Select
                                                        label="Colors"
                                                        data={GIF_COLOR_OPTIONS.map((value) => ({
                                                            value: String(value),
                                                            label: `${value} colors`,
                                                        }))}
                                                        value={String(colors)}
                                                        allowDeselect={false}
                                                        onChange={(value) =>
                                                            value && setColors(Number(value))
                                                        }
                                                        disabled={busy}
                                                    />
                                                </Grid.Col>
                                                <Grid.Col span={{ base: 6, sm: 3 }}>
                                                    <Select
                                                        label="Dithering"
                                                        data={DITHER_OPTIONS}
                                                        value={dither}
                                                        allowDeselect={false}
                                                        onChange={(value) =>
                                                            value && setDither(value as GifDither)
                                                        }
                                                        disabled={busy}
                                                    />
                                                </Grid.Col>
                                            </>
                                        ) : (
                                            <Grid.Col span={{ base: 6, sm: 3 }}>
                                                <Select
                                                    label="WebP quality"
                                                    data={WEBP_QUALITY_OPTIONS.map((value) => ({
                                                        value: String(value),
                                                        label: `${value}%`,
                                                    }))}
                                                    value={String(webpQuality)}
                                                    allowDeselect={false}
                                                    onChange={(value) =>
                                                        value && setWebpQuality(Number(value))
                                                    }
                                                    disabled={busy}
                                                />
                                            </Grid.Col>
                                        )}

                                        <Grid.Col span={{ base: 12, sm: 6 }}>
                                            <Group mt={{ base: 4, sm: 26 }} gap="sm" wrap="nowrap">
                                                <Switch
                                                    checked={loop}
                                                    onChange={(event) =>
                                                        setLoop(event.currentTarget.checked)
                                                    }
                                                    label="Loop forever"
                                                    disabled={busy}
                                                />
                                            </Group>
                                        </Grid.Col>
                                    </Grid>

                                    <Text c="dimmed" fz={12} mt={14}>
                                        GIF is the most compatible format. Animated WebP looks
                                        sharper at the same size. Everything is encoded in your
                                        browser, and files never leave this device.
                                    </Text>
                                </Accordion.Panel>
                            </Accordion.Item>
                        </Accordion>

                        {tooLong && (
                            <Alert
                                color="orange"
                                variant="light"
                                icon={<IconAlertTriangle />}
                                title={`Keep animations under ${GIF_MAX_SECONDS} seconds`}
                            >
                                <Text size="sm">
                                    Shorten the trim range before generating. Long animations are
                                    slow to encode and produce very large files.
                                </Text>
                            </Alert>
                        )}

                        {!tooLong && warning && (
                            <Alert color="yellow" variant="light" icon={<IconAlertTriangle />}>
                                <Text size="sm">{warning}</Text>
                            </Alert>
                        )}

                        {busy && (
                            <MediaProgress
                                label={
                                    phase === "loading"
                                        ? PHASE_LABELS.loading
                                        : `${PHASE_LABELS[phase ?? "encoding"]} ${Math.round(progress)}%`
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
                                title="The animation did not finish"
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
                                leftSection={<IconGif size={16} />}
                                onClick={() => void handleGenerate()}
                                loading={busy}
                                disabled={
                                    busy || tooLong || length < 0.1 || range.end > clip.duration
                                }
                            >
                                Generate {format === "gif" ? "GIF" : "WebP"}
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
                                icon={
                                    <IconMovie
                                        size={48}
                                        color="var(--mantine-color-dimmed)"
                                        stroke={1.5}
                                    />
                                }
                            />
                        </Box>

                        <Group justify="center" gap={6}>
                            <IconShieldCheck size={15} color="var(--mantine-color-teal-6)" />
                            <Text size="xs" c="dimmed">
                                Each animation is encoded on this device. Clips over{" "}
                                {GIF_LONG_SECONDS} seconds will be slow.
                            </Text>
                        </Group>
                    </Stack>
                )}
            </Container>
        </>
    );
}

export default GifMaker;
