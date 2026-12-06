import {
    Alert,
    Badge,
    Button,
    Card,
    ColorInput,
    Container,
    FileButton,
    Grid,
    Group,
    RangeSlider,
    SegmentedControl,
    Select,
    Stack,
    Switch,
    Text,
    TextInput,
    Title,
} from "@mantine/core";
import { Dropzone, type FileRejection, type FileWithPath } from "@mantine/dropzone";
import {
    IconAlertTriangle,
    IconBroadcast,
    IconDownload,
    IconMovie,
    IconPhoto,
    IconReload,
    IconShieldCheck,
    IconTrash,
    IconUpload,
    IconX,
} from "@tabler/icons-react";
import { useEffect, useRef, useState } from "react";
import { Helmet } from "react-helmet-async";
import toast from "react-hot-toast";
import MediaProgress from "../../components/tools/media/MediaProgress";
import PodcastPreviewCanvas, {
    renderPodcastBackgroundPng,
} from "../../components/tools/PodcastVideo/PodcastPreviewCanvas";
import type {
    BackgroundStyle,
    PodcastVideoPhase,
    PodcastVideoResult,
    PodcastVideoSettings,
    VideoAspectPreset,
    VisualizerStyle,
} from "../../types/podcastVideo";
import {
    formatAudioDuration,
    formatAudioTimestamp,
    formatFileSize,
} from "../../utils/audioExtractorUtils";
import { downloadBlob } from "../../utils/downloadFile";
import { MAX_MEDIA_FILE_SIZE } from "../../utils/mediaFiles";
import { renderPodcastVideo } from "../../utils/podcastVideo";
import { ASPECT_PRESETS, DEFAULT_PODCAST_SETTINGS } from "../../utils/podcastVideoUtils";

const PHASE_LABELS: Record<PodcastVideoPhase, string> = {
    loading: "Loading the local video engine…",
    probing: "Analyzing audio track…",
    rendering: "Rendering podcast MP4 video…",
    finishing: "Preparing MP4 download…",
};

interface PodcastResultView extends PodcastVideoResult {
    url: string;
}

function rejectionMessage(rejections: FileRejection[]): string {
    const error = rejections[0]?.errors?.[0];
    if (error?.code === "file-too-large") {
        return "Choose an audio file under 2 GB.";
    }
    return error?.message ?? "Please select a valid audio file.";
}

function PodcastVideo() {
    const [audioFile, setAudioFile] = useState<File | null>(null);
    const [audioUrl, setAudioUrl] = useState<string | null>(null);
    const [audioDuration, setAudioDuration] = useState(0);

    const [coverFile, setCoverFile] = useState<File | null>(null);
    const [coverImage, setCoverImage] = useState<HTMLImageElement | null>(null);

    const [settings, setSettings] = useState<PodcastVideoSettings>(DEFAULT_PODCAST_SETTINGS);
    const [trimEnabled, setTrimEnabled] = useState(false);
    const [trimRange, setTrimRange] = useState<[number, number]>([0, 0]);

    const [phase, setPhase] = useState<PodcastVideoPhase | null>(null);
    const [progress, setProgress] = useState(0);
    const [detail, setDetail] = useState<string | undefined>(undefined);
    const [error, setError] = useState<string | null>(null);
    const [result, setResult] = useState<PodcastResultView | null>(null);

    const abortRef = useRef<AbortController | null>(null);
    const audioUrlRef = useRef<string | null>(null);
    const coverUrlRef = useRef<string | null>(null);
    const coverResetRef = useRef<() => void>(null);
    const resultUrlRef = useRef<string | null>(null);

    const isWorking = phase !== null;

    useEffect(() => {
        audioUrlRef.current = audioUrl;
    }, [audioUrl]);

    useEffect(() => {
        resultUrlRef.current = result?.url ?? null;
    }, [result]);

    useEffect(() => {
        return () => {
            abortRef.current?.abort();
            if (audioUrlRef.current) {
                URL.revokeObjectURL(audioUrlRef.current);
            }
            if (coverUrlRef.current) {
                URL.revokeObjectURL(coverUrlRef.current);
            }
            if (resultUrlRef.current) {
                URL.revokeObjectURL(resultUrlRef.current);
            }
        };
    }, []);

    const updateSettings = (patch: Partial<PodcastVideoSettings>) => {
        setSettings((curr) => ({ ...curr, ...patch }));
    };

    const handleAudioDrop = (files: FileWithPath[]) => {
        const picked = files[0];
        if (!picked) {
            return;
        }
        abortRef.current?.abort();
        if (audioUrl) {
            URL.revokeObjectURL(audioUrl);
        }
        if (result) {
            URL.revokeObjectURL(result.url);
            setResult(null);
        }

        setAudioFile(picked);
        setAudioUrl(URL.createObjectURL(picked));
        setAudioDuration(0);
        setTrimEnabled(false);
        setTrimRange([0, 0]);
        setError(null);

        if (!settings.title) {
            const stem = picked.name.replace(/\.[^/.]+$/, "");
            updateSettings({ title: stem });
        }
        toast.success(`Loaded ${picked.name}`);
    };

    const handleCoverSelect = (picked: File | null) => {
        coverResetRef.current?.();
        if (!picked) {
            return;
        }
        if (coverUrlRef.current) {
            URL.revokeObjectURL(coverUrlRef.current);
        }
        const url = URL.createObjectURL(picked);
        coverUrlRef.current = url;
        const img = new Image();
        img.onload = () => {
            if (coverUrlRef.current !== url) {
                return;
            }
            setCoverFile(picked);
            setCoverImage(img);
            setSettings((curr) =>
                curr.backgroundStyle === "gradient"
                    ? { ...curr, backgroundStyle: "blur-cover" }
                    : curr,
            );
            toast.success(`Cover image loaded: ${picked.name}`);
        };
        img.onerror = () => {
            if (coverUrlRef.current !== url) {
                return;
            }
            URL.revokeObjectURL(url);
            coverUrlRef.current = null;
            toast.error("Could not decode the selected cover image.");
        };
        img.src = url;
    };

    const handleRemoveCover = () => {
        coverResetRef.current?.();
        if (coverUrlRef.current) {
            URL.revokeObjectURL(coverUrlRef.current);
            coverUrlRef.current = null;
        }
        setCoverFile(null);
        setCoverImage(null);
        setSettings((curr) =>
            curr.backgroundStyle === "blur-cover" ? { ...curr, backgroundStyle: "gradient" } : curr,
        );
    };

    const handleResetAudio = () => {
        abortRef.current?.abort();
        if (audioUrl) {
            URL.revokeObjectURL(audioUrl);
        }
        if (result) {
            URL.revokeObjectURL(result.url);
            setResult(null);
        }
        setAudioFile(null);
        setAudioUrl(null);
        setAudioDuration(0);
        setTrimEnabled(false);
        setTrimRange([0, 0]);
        setError(null);
        setPhase(null);
    };

    const handleRender = async () => {
        if (!audioFile || isWorking) {
            return;
        }
        abortRef.current?.abort();
        const controller = new AbortController();
        abortRef.current = controller;

        if (result) {
            URL.revokeObjectURL(result.url);
            setResult(null);
        }
        setError(null);
        setPhase("loading");
        setProgress(0);

        const effectiveSettings: PodcastVideoSettings = {
            ...settings,
            trimStart: trimEnabled ? trimRange[0] : null,
            trimEnd: trimEnabled ? trimRange[1] : null,
        };

        try {
            const bgPng = await renderPodcastBackgroundPng(effectiveSettings, coverImage);
            const rendered = await renderPodcastVideo(
                bgPng,
                audioFile,
                effectiveSettings,
                coverImage !== null,
                { onPhase: setPhase, onProgress: setProgress, onDetail: setDetail },
                controller.signal,
            );
            setResult({
                ...rendered,
                url: URL.createObjectURL(rendered.blob),
            });
            toast.success("Podcast video MP4 ready");
        } catch (err) {
            if (err instanceof DOMException && err.name === "AbortError") {
                toast("Rendering cancelled");
            } else {
                const msg = err instanceof Error ? err.message : "Could not render podcast video.";
                setError(msg);
                toast.error(msg);
            }
        } finally {
            setPhase(null);
            setDetail(undefined);
        }
    };

    return (
        <Container size="lg" py="md">
            <Helmet>
                <title>Podcast / Audio-to-Video Clip Maker — Local Tools</title>
                <meta
                    name="description"
                    content="Turn any audio track or voice memo into a shareable MP4 video with cover artwork, titles, and animated waveform or spectrum bars locally."
                />
            </Helmet>

            <Stack gap="lg">
                <Group justify="space-between" align="flex-start" wrap="wrap">
                    <div>
                        <Title order={2}>Podcast / Audio-to-Video Clip Maker</Title>
                        <Text c="dimmed" size="sm" mt={4}>
                            Pair an audio clip with cover artwork, titles, and an animated waveform
                            to create an MP4 ready for YouTube, Shorts, Reels, or X.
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

                {!audioFile ? (
                    <Dropzone
                        onDrop={handleAudioDrop}
                        onReject={(rejections) => toast.error(rejectionMessage(rejections))}
                        accept={["audio/*"]}
                        maxFiles={1}
                        maxSize={MAX_MEDIA_FILE_SIZE}
                    >
                        <Group
                            justify="center"
                            gap="xl"
                            mih={190}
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
                                <IconBroadcast
                                    size={48}
                                    color="var(--mantine-color-dimmed)"
                                    stroke={1.5}
                                />
                            </Dropzone.Idle>
                            <div>
                                <Text size="xl" inline>
                                    Drop your audio file here to get started
                                </Text>
                                <Text size="sm" c="dimmed" inline mt={7}>
                                    MP3, WAV, M4A, OGG, FLAC, WebM — then customize cover art &amp;
                                    visualizer
                                </Text>
                            </div>
                        </Group>
                    </Dropzone>
                ) : (
                    <>
                        {audioUrl && (
                            <audio
                                src={audioUrl}
                                preload="metadata"
                                onLoadedMetadata={(e) => {
                                    const d = e.currentTarget.duration;
                                    if (Number.isFinite(d) && d > 0) {
                                        setAudioDuration(d);
                                        const clampedEnd = Math.min(
                                            d,
                                            Math.floor(Math.min(d, 60) * 10) / 10 || d,
                                        );
                                        setTrimRange([0, clampedEnd]);
                                    }
                                }}
                                style={{ display: "none" }}
                            />
                        )}

                        {error && (
                            <Alert
                                color="red"
                                icon={<IconAlertTriangle size={18} />}
                                title="Render failed"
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
                                <Stack gap="md">
                                    <PodcastPreviewCanvas
                                        settings={settings}
                                        coverImage={coverImage}
                                        showSimulatedVisualizer
                                    />

                                    <Card withBorder radius="md" p="sm">
                                        <Group justify="space-between" wrap="wrap">
                                            <div>
                                                <Text size="sm" fw={600}>
                                                    {audioFile.name}
                                                </Text>
                                                <Text size="xs" c="dimmed">
                                                    {formatFileSize(audioFile.size)}
                                                    {audioDuration > 0
                                                        ? ` · ${formatAudioDuration(audioDuration)}`
                                                        : ""}
                                                </Text>
                                            </div>
                                            <Group gap="xs">
                                                <FileButton
                                                    resetRef={coverResetRef}
                                                    onChange={handleCoverSelect}
                                                    accept="image/png,image/jpeg,image/webp"
                                                >
                                                    {(props) => (
                                                        <Button
                                                            {...props}
                                                            size="xs"
                                                            variant="light"
                                                            leftSection={<IconPhoto size={14} />}
                                                            disabled={isWorking}
                                                        >
                                                            {coverFile
                                                                ? "Change cover"
                                                                : "Add cover image"}
                                                        </Button>
                                                    )}
                                                </FileButton>
                                                {coverFile && (
                                                    <Button
                                                        size="xs"
                                                        variant="subtle"
                                                        color="red"
                                                        leftSection={<IconTrash size={14} />}
                                                        onClick={handleRemoveCover}
                                                        disabled={isWorking}
                                                    >
                                                        Remove cover
                                                    </Button>
                                                )}
                                                <Button
                                                    size="xs"
                                                    variant="subtle"
                                                    color="red"
                                                    leftSection={<IconReload size={14} />}
                                                    onClick={handleResetAudio}
                                                    disabled={isWorking}
                                                >
                                                    Change audio
                                                </Button>
                                            </Group>
                                        </Group>
                                    </Card>
                                </Stack>
                            </Grid.Col>

                            <Grid.Col span={{ base: 12, md: 5 }}>
                                <Card withBorder radius="md" p="md">
                                    <Stack gap="sm">
                                        <Text fw={600}>Video design</Text>

                                        <Select
                                            label="Aspect ratio & resolution"
                                            value={settings.aspect}
                                            onChange={(val) =>
                                                val &&
                                                updateSettings({ aspect: val as VideoAspectPreset })
                                            }
                                            data={(
                                                Object.keys(ASPECT_PRESETS) as VideoAspectPreset[]
                                            ).map((key) => ({
                                                value: key,
                                                label: ASPECT_PRESETS[key].label,
                                            }))}
                                            disabled={isWorking}
                                            allowDeselect={false}
                                        />

                                        <TextInput
                                            label="Title (optional)"
                                            placeholder="Episode 12 — Deep Work"
                                            value={settings.title}
                                            onChange={(e) =>
                                                updateSettings({ title: e.currentTarget.value })
                                            }
                                            disabled={isWorking}
                                        />

                                        <TextInput
                                            label="Subtitle (optional)"
                                            placeholder="Podcast name or speaker"
                                            value={settings.subtitle}
                                            onChange={(e) =>
                                                updateSettings({ subtitle: e.currentTarget.value })
                                            }
                                            disabled={isWorking}
                                        />

                                        <SegmentedControl
                                            fullWidth
                                            size="xs"
                                            value={settings.visualizer}
                                            onChange={(val) =>
                                                updateSettings({
                                                    visualizer: val as VisualizerStyle,
                                                })
                                            }
                                            disabled={isWorking}
                                            data={[
                                                { value: "none", label: "Static (Fastest)" },
                                                { value: "waveform", label: "Waveform" },
                                                { value: "bars", label: "Spectrum Bars" },
                                            ]}
                                        />

                                        <Select
                                            label="Background style"
                                            value={settings.backgroundStyle}
                                            onChange={(val) =>
                                                val &&
                                                updateSettings({
                                                    backgroundStyle: val as BackgroundStyle,
                                                })
                                            }
                                            data={[
                                                {
                                                    value: "blur-cover",
                                                    label: "Blurred cover backdrop",
                                                    disabled: !coverImage,
                                                },
                                                { value: "gradient", label: "Two-tone gradient" },
                                                { value: "solid", label: "Solid color" },
                                            ]}
                                            disabled={isWorking}
                                            allowDeselect={false}
                                        />

                                        {settings.backgroundStyle !== "blur-cover" && (
                                            <Group grow>
                                                <ColorInput
                                                    size="xs"
                                                    label="Primary color"
                                                    value={settings.backgroundColor}
                                                    onChange={(val) =>
                                                        updateSettings({ backgroundColor: val })
                                                    }
                                                    disabled={isWorking}
                                                />
                                                {settings.backgroundStyle === "gradient" && (
                                                    <ColorInput
                                                        size="xs"
                                                        label="Secondary color"
                                                        value={settings.backgroundSecondaryColor}
                                                        onChange={(val) =>
                                                            updateSettings({
                                                                backgroundSecondaryColor: val,
                                                            })
                                                        }
                                                        disabled={isWorking}
                                                    />
                                                )}
                                            </Group>
                                        )}

                                        <Group grow>
                                            <ColorInput
                                                size="xs"
                                                label="Text color"
                                                value={settings.textColor}
                                                onChange={(val) =>
                                                    updateSettings({ textColor: val })
                                                }
                                                disabled={isWorking}
                                            />
                                            {settings.visualizer !== "none" && (
                                                <ColorInput
                                                    size="xs"
                                                    label="Visualizer color"
                                                    value={settings.accentColor}
                                                    onChange={(val) =>
                                                        updateSettings({ accentColor: val })
                                                    }
                                                    disabled={isWorking}
                                                />
                                            )}
                                        </Group>

                                        {audioDuration >= 0.2 && (
                                            <>
                                                <Switch
                                                    size="xs"
                                                    label="Export a shorter highlight clip (trim)"
                                                    description="Recommended for animated visualizers on long podcasts"
                                                    checked={trimEnabled}
                                                    onChange={(e) =>
                                                        setTrimEnabled(e.currentTarget.checked)
                                                    }
                                                    disabled={isWorking}
                                                />
                                                {trimEnabled && (
                                                    <Stack gap={4}>
                                                        <RangeSlider
                                                            min={0}
                                                            max={audioDuration}
                                                            step={0.1}
                                                            minRange={0.2}
                                                            value={trimRange}
                                                            onChange={setTrimRange}
                                                            label={formatAudioTimestamp}
                                                            disabled={isWorking}
                                                        />
                                                        <Text size="xs" c="dimmed">
                                                            Clip:{" "}
                                                            {formatAudioTimestamp(trimRange[0])} –{" "}
                                                            {formatAudioTimestamp(trimRange[1])} (
                                                            {formatAudioDuration(
                                                                trimRange[1] - trimRange[0],
                                                            )}
                                                            )
                                                        </Text>
                                                    </Stack>
                                                )}
                                            </>
                                        )}

                                        <Button
                                            mt="xs"
                                            leftSection={<IconMovie size={16} />}
                                            onClick={handleRender}
                                            loading={isWorking}
                                            disabled={isWorking}
                                        >
                                            Render MP4 video
                                        </Button>
                                    </Stack>
                                </Card>
                            </Grid.Col>
                        </Grid>

                        {result && (
                            <Card withBorder radius="md" p="md">
                                <Stack gap="md">
                                    <Group justify="space-between" wrap="wrap">
                                        <div>
                                            <Text fw={600}>Rendered MP4 ready</Text>
                                            <Text size="xs" c="dimmed">
                                                {result.fileName} ·{" "}
                                                {formatFileSize(result.blob.size)}
                                                {result.duration !== null
                                                    ? ` · ${formatAudioDuration(result.duration)}`
                                                    : ""}
                                            </Text>
                                        </div>
                                        <Button
                                            leftSection={<IconDownload size={16} />}
                                            onClick={() =>
                                                downloadBlob(result.blob, result.fileName)
                                            }
                                        >
                                            Download MP4
                                        </Button>
                                    </Group>
                                    <video
                                        controls
                                        src={result.url}
                                        style={{
                                            width: "100%",
                                            maxHeight: 420,
                                            borderRadius: 8,
                                            background: "#000",
                                        }}
                                    />
                                </Stack>
                            </Card>
                        )}
                    </>
                )}
            </Stack>
        </Container>
    );
}

export default PodcastVideo;
