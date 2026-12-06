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
    IconAdjustmentsHorizontal,
    IconAlertTriangle,
    IconDownload,
    IconPlayerPause,
    IconPlayerPlay,
    IconReload,
    IconShieldCheck,
    IconSparkles,
    IconUpload,
    IconX,
} from "@tabler/icons-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { Helmet } from "react-helmet-async";
import toast from "react-hot-toast";
import MediaProgress from "../../components/tools/media/MediaProgress";
import type {
    AudioEnhancerPhase,
    AudioEnhancerResult,
    AudioEnhancerSettings,
    EnhancerPresetId,
    LoudnessNormalizeMode,
    NoiseReductionLevel,
} from "../../types/audioEnhancer";
import type { AudioFormatId } from "../../types/audioExtractor";
import { enhanceAudioFile } from "../../utils/audioEnhancer";
import {
    buildEnhancerFilterChain,
    DEFAULT_ENHANCER_SETTINGS,
    ENHANCER_PRESETS,
} from "../../utils/audioEnhancerUtils";
import {
    AUDIO_FORMATS,
    formatAudioDuration,
    formatFileSize,
    getAudioFormat,
} from "../../utils/audioExtractorUtils";
import { downloadBlob } from "../../utils/downloadFile";
import { MAX_MEDIA_FILE_SIZE } from "../../utils/mediaFiles";

const PHASE_LABELS: Record<AudioEnhancerPhase, string> = {
    loading: "Loading the local audio engine…",
    probing: "Analyzing input audio…",
    processing: "Enhancing audio…",
    finishing: "Preparing download…",
};

interface EnhancedResultView extends AudioEnhancerResult {
    url: string;
}

interface LivePreviewGraph {
    ctx: AudioContext;
    source: AudioBufferSourceNode;
    highpass: BiquadFilterNode;
    lowpass: BiquadFilterNode;
    bass: BiquadFilterNode;
    mid: BiquadFilterNode;
    treble: BiquadFilterNode;
    compressor: DynamicsCompressorNode;
    gain: GainNode;
}

function rejectionMessage(rejections: FileRejection[]): string {
    const error = rejections[0]?.errors?.[0];
    if (error?.code === "file-too-large") {
        return "Choose an audio file under 2 GB.";
    }
    return error?.message ?? "Please choose a valid audio file.";
}

function dbToLinear(db: number): number {
    return Math.pow(10, db / 20);
}

function AudioEnhancer() {
    const [file, setFile] = useState<File | null>(null);
    const [sourceUrl, setSourceUrl] = useState<string | null>(null);
    const [decodedBuffer, setDecodedBuffer] = useState<AudioBuffer | null>(null);

    const [activePreset, setActivePreset] = useState<EnhancerPresetId>("custom");
    const [settings, setSettings] = useState<AudioEnhancerSettings>(DEFAULT_ENHANCER_SETTINGS);

    const [previewPlaying, setPreviewPlaying] = useState(false);
    const [previewBypass, setPreviewBypass] = useState(false);

    const [phase, setPhase] = useState<AudioEnhancerPhase | null>(null);
    const [progress, setProgress] = useState(0);
    const [detail, setDetail] = useState<string | undefined>(undefined);
    const [error, setError] = useState<string | null>(null);
    const [result, setResult] = useState<EnhancedResultView | null>(null);

    const liveGraphRef = useRef<LivePreviewGraph | null>(null);
    const abortRef = useRef<AbortController | null>(null);
    const sourceUrlRef = useRef<string | null>(null);
    const resultUrlRef = useRef<string | null>(null);
    const loadIdRef = useRef(0);

    const isWorking = phase !== null;
    const selectedFormat = useMemo(() => getAudioFormat(settings.formatId), [settings.formatId]);
    const activeFilterCount = useMemo(() => buildEnhancerFilterChain(settings).length, [settings]);

    const stopLivePreview = () => {
        const graph = liveGraphRef.current;
        if (graph) {
            liveGraphRef.current = null;
            try {
                graph.source.stop();
            } catch {
                // Already stopped
            }
            void graph.ctx.close().catch(() => undefined);
        }
        setPreviewPlaying(false);
    };

    const applyLivePreviewParams = (
        graph: LivePreviewGraph,
        nextSettings: AudioEnhancerSettings,
        bypass: boolean,
    ) => {
        const now = graph.ctx.currentTime;
        graph.highpass.frequency.setValueAtTime(
            bypass || nextSettings.highpassHz <= 0 ? 10 : nextSettings.highpassHz,
            now,
        );
        graph.lowpass.frequency.setValueAtTime(
            bypass || nextSettings.lowpassHz <= 0 ? 22000 : nextSettings.lowpassHz,
            now,
        );
        graph.bass.gain.setValueAtTime(bypass ? 0 : nextSettings.bassDb, now);
        graph.mid.gain.setValueAtTime(bypass ? 0 : nextSettings.midDb, now);
        graph.treble.gain.setValueAtTime(bypass ? 0 : nextSettings.trebleDb, now);
        graph.compressor.threshold.setValueAtTime(
            !bypass && nextSettings.compressor ? -18 : 0,
            now,
        );
        graph.compressor.ratio.setValueAtTime(!bypass && nextSettings.compressor ? 3 : 1, now);
        graph.gain.gain.setValueAtTime(bypass ? 1 : dbToLinear(nextSettings.gainDb), now);
        graph.source.playbackRate.setValueAtTime(bypass ? 1 : nextSettings.speed, now);
    };

    useEffect(() => {
        sourceUrlRef.current = sourceUrl;
    }, [sourceUrl]);

    useEffect(() => {
        resultUrlRef.current = result?.url ?? null;
    }, [result]);

    useEffect(() => {
        if (liveGraphRef.current) {
            applyLivePreviewParams(liveGraphRef.current, settings, previewBypass);
        }
    }, [settings, previewBypass]);

    useEffect(() => {
        return () => {
            loadIdRef.current += 1;
            abortRef.current?.abort();
            stopLivePreview();
            if (sourceUrlRef.current) {
                URL.revokeObjectURL(sourceUrlRef.current);
            }
            if (resultUrlRef.current) {
                URL.revokeObjectURL(resultUrlRef.current);
            }
        };
    }, []);

    const updateSettings = (patch: Partial<AudioEnhancerSettings>) => {
        setActivePreset("custom");
        setSettings((current) => ({ ...current, ...patch }));
    };

    const handleApplyPreset = (presetId: Exclude<EnhancerPresetId, "custom">) => {
        const preset = ENHANCER_PRESETS.find((item) => item.id === presetId);
        if (!preset) {
            return;
        }
        setActivePreset(presetId);
        setSettings((current) => ({ ...current, ...preset.patch }));
        toast.success(`Applied "${preset.label}" preset`);
    };

    const handleResetSettings = () => {
        setActivePreset("custom");
        setSettings((current) => ({
            ...DEFAULT_ENHANCER_SETTINGS,
            formatId: current.formatId,
            quality: current.quality,
        }));
    };

    const handleFileDrop = async (files: FileWithPath[]) => {
        const picked = files[0];
        if (!picked) {
            return;
        }

        const currentLoadId = loadIdRef.current + 1;
        loadIdRef.current = currentLoadId;

        abortRef.current?.abort();
        stopLivePreview();
        if (sourceUrl) {
            URL.revokeObjectURL(sourceUrl);
        }
        if (result) {
            URL.revokeObjectURL(result.url);
            setResult(null);
        }

        setFile(picked);
        setSourceUrl(URL.createObjectURL(picked));
        setDecodedBuffer(null);
        setError(null);

        try {
            const AudioCtx =
                window.AudioContext ||
                (window as unknown as { webkitAudioContext: typeof AudioContext })
                    .webkitAudioContext;
            if (AudioCtx) {
                const ctx = new AudioCtx();
                try {
                    const data = await picked.arrayBuffer();
                    const decoded = await ctx.decodeAudioData(data.slice(0));
                    if (loadIdRef.current !== currentLoadId) {
                        return;
                    }
                    setDecodedBuffer(decoded);
                } finally {
                    await ctx.close().catch(() => undefined);
                }
            }
        } catch {
            // Native Web Audio preview unavailable for this codec; FFmpeg export still works.
        }

        if (loadIdRef.current === currentLoadId) {
            toast.success(`Loaded ${picked.name}`);
        }
    };

    const handleChangeFile = () => {
        loadIdRef.current += 1;
        abortRef.current?.abort();
        stopLivePreview();
        if (sourceUrl) {
            URL.revokeObjectURL(sourceUrl);
        }
        if (result) {
            URL.revokeObjectURL(result.url);
        }
        setFile(null);
        setSourceUrl(null);
        setDecodedBuffer(null);
        setResult(null);
        setError(null);
        setPhase(null);
    };

    const handleToggleLivePreview = () => {
        if (previewPlaying) {
            stopLivePreview();
            return;
        }
        if (!decodedBuffer) {
            toast.error(
                "Live preview is unavailable for this codec, but FFmpeg export still works.",
            );
            return;
        }

        const AudioCtx =
            window.AudioContext ||
            (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
        if (!AudioCtx) {
            return;
        }

        const ctx = new AudioCtx();
        const source = ctx.createBufferSource();
        source.buffer = decodedBuffer;
        source.loop = false;

        const highpass = ctx.createBiquadFilter();
        highpass.type = "highpass";

        const lowpass = ctx.createBiquadFilter();
        lowpass.type = "lowpass";

        const bass = ctx.createBiquadFilter();
        bass.type = "peaking";
        bass.frequency.value = 120;
        bass.Q.value = 1;

        const mid = ctx.createBiquadFilter();
        mid.type = "peaking";
        mid.frequency.value = 1000;
        mid.Q.value = 1;

        const treble = ctx.createBiquadFilter();
        treble.type = "peaking";
        treble.frequency.value = 6000;
        treble.Q.value = 1;

        const compressor = ctx.createDynamicsCompressor();
        const gain = ctx.createGain();

        source.connect(highpass);
        highpass.connect(lowpass);
        lowpass.connect(bass);
        bass.connect(mid);
        mid.connect(treble);
        treble.connect(compressor);
        compressor.connect(gain);
        gain.connect(ctx.destination);

        const graph: LivePreviewGraph = {
            ctx,
            source,
            highpass,
            lowpass,
            bass,
            mid,
            treble,
            compressor,
            gain,
        };
        applyLivePreviewParams(graph, settings, previewBypass);

        source.onended = () => {
            if (liveGraphRef.current === graph) {
                stopLivePreview();
            }
        };

        liveGraphRef.current = graph;
        source.start(0);
        setPreviewPlaying(true);
    };

    const handleExport = async () => {
        if (!file || isWorking) {
            return;
        }
        stopLivePreview();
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

        try {
            const enhanced = await enhanceAudioFile(
                file,
                settings,
                { onPhase: setPhase, onProgress: setProgress, onDetail: setDetail },
                controller.signal,
            );
            setResult({
                ...enhanced,
                url: URL.createObjectURL(enhanced.blob),
            });
            toast.success("Enhanced audio ready");
        } catch (err) {
            if (err instanceof DOMException && err.name === "AbortError") {
                toast("Enhancement cancelled");
            } else {
                const msg = err instanceof Error ? err.message : "Audio enhancement failed.";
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
                <title>Audio Enhancer — Volume, Speed &amp; Noise Cleaner — Local Tools</title>
                <meta
                    name="description"
                    content="Boost volume, normalize loudness, reduce background noise, trim silence, adjust EQ and playback speed locally in your browser."
                />
            </Helmet>

            <Stack gap="lg">
                <Group justify="space-between" align="flex-start" wrap="wrap">
                    <div>
                        <Title order={2}>Audio Enhancer</Title>
                        <Text c="dimmed" size="sm" mt={4}>
                            Boost quiet voice memos, normalize loudness, clean background noise,
                            remove silence, and adjust speed locally.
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
                                <IconAdjustmentsHorizontal
                                    size={48}
                                    color="var(--mantine-color-dimmed)"
                                    stroke={1.5}
                                />
                            </Dropzone.Idle>
                            <div>
                                <Text size="xl" inline>
                                    Drop an audio file here to enhance
                                </Text>
                                <Text size="sm" c="dimmed" inline mt={7}>
                                    MP3, WAV, M4A, FLAC, OGG, WebM — real-time A/B preview + studio
                                    FFmpeg export
                                </Text>
                            </div>
                        </Group>
                    </Dropzone>
                ) : (
                    <>
                        <Card withBorder radius="md" p="md">
                            <Stack gap="sm">
                                <Group justify="space-between" wrap="wrap">
                                    <div>
                                        <Text fw={600}>{file.name}</Text>
                                        <Text size="xs" c="dimmed">
                                            {formatFileSize(file.size)}
                                            {decodedBuffer
                                                ? ` · ${formatAudioDuration(decodedBuffer.duration)}`
                                                : ""}
                                            {` · ${activeFilterCount} active filter${activeFilterCount === 1 ? "" : "s"}`}
                                        </Text>
                                    </div>

                                    <Group gap="xs">
                                        {decodedBuffer && (
                                            <>
                                                <Button
                                                    size="xs"
                                                    variant="light"
                                                    leftSection={
                                                        previewPlaying ? (
                                                            <IconPlayerPause size={14} />
                                                        ) : (
                                                            <IconPlayerPlay size={14} />
                                                        )
                                                    }
                                                    onClick={handleToggleLivePreview}
                                                    disabled={isWorking}
                                                >
                                                    {previewPlaying
                                                        ? "Stop preview"
                                                        : "Live preview"}
                                                </Button>
                                                <SegmentedControl
                                                    size="xs"
                                                    value={previewBypass ? "original" : "enhanced"}
                                                    onChange={(val) =>
                                                        setPreviewBypass(val === "original")
                                                    }
                                                    data={[
                                                        { value: "enhanced", label: "Preview FX" },
                                                        { value: "original", label: "Original" },
                                                    ]}
                                                />
                                            </>
                                        )}
                                        <Button
                                            size="xs"
                                            variant="subtle"
                                            color="red"
                                            leftSection={<IconReload size={14} />}
                                            onClick={handleChangeFile}
                                            disabled={isWorking}
                                        >
                                            Change file
                                        </Button>
                                    </Group>
                                </Group>

                                <Group gap="xs" wrap="wrap">
                                    {ENHANCER_PRESETS.map((preset) => (
                                        <Button
                                            key={preset.id}
                                            size="xs"
                                            variant={
                                                activePreset === preset.id ? "filled" : "light"
                                            }
                                            leftSection={<IconSparkles size={13} />}
                                            onClick={() => handleApplyPreset(preset.id)}
                                            disabled={isWorking}
                                            title={preset.description}
                                        >
                                            {preset.label}
                                        </Button>
                                    ))}
                                    <Button
                                        size="xs"
                                        variant="subtle"
                                        color="gray"
                                        onClick={handleResetSettings}
                                        disabled={isWorking}
                                    >
                                        Reset controls
                                    </Button>
                                </Group>

                                <Text size="xs" c="dimmed">
                                    Live preview applies Gain, High/Low-pass, 3-band EQ, Compressor,
                                    and Speed in real time. FFT Denoise, EBU R128 Loudness, Silence
                                    Removal, and Reverse run during export.
                                </Text>
                            </Stack>
                        </Card>

                        {error && (
                            <Alert
                                color="red"
                                icon={<IconAlertTriangle size={18} />}
                                title="Enhancement failed"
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
                            <Grid.Col span={{ base: 12, md: 6 }}>
                                <Card withBorder radius="md" p="md">
                                    <Stack gap="md">
                                        <Text fw={600}>Volume &amp; Loudness</Text>

                                        <Box>
                                            <Group justify="space-between" mb={4}>
                                                <Text size="sm">Volume boost / gain</Text>
                                                <Text size="xs" c="dimmed" ff="monospace">
                                                    {settings.gainDb > 0
                                                        ? `+${settings.gainDb} dB`
                                                        : `${settings.gainDb} dB`}
                                                </Text>
                                            </Group>
                                            <Slider
                                                min={-18}
                                                max={24}
                                                step={0.5}
                                                value={settings.gainDb}
                                                onChange={(val) => updateSettings({ gainDb: val })}
                                                disabled={isWorking}
                                            />
                                        </Box>

                                        <Select
                                            label="Loudness normalization"
                                            value={settings.normalizeMode}
                                            onChange={(val) =>
                                                val &&
                                                updateSettings({
                                                    normalizeMode: val as LoudnessNormalizeMode,
                                                })
                                            }
                                            data={[
                                                { value: "off", label: "Off" },
                                                {
                                                    value: "loudnorm",
                                                    label: "EBU R128 (-16 LUFS — podcast & streaming)",
                                                },
                                                {
                                                    value: "dynaudnorm",
                                                    label: "Dynamic auto-level (even out quiet speakers)",
                                                },
                                            ]}
                                            disabled={isWorking}
                                            allowDeselect={false}
                                        />

                                        <Switch
                                            label="Soft peak limiter"
                                            description="Prevents harsh clipping when boosting volume"
                                            checked={settings.limiter}
                                            onChange={(e) =>
                                                updateSettings({ limiter: e.currentTarget.checked })
                                            }
                                            disabled={isWorking}
                                        />

                                        <Switch
                                            label="Speech dynamics compressor"
                                            description="Makes quiet speech clearer while keeping peaks controlled"
                                            checked={settings.compressor}
                                            onChange={(e) =>
                                                updateSettings({
                                                    compressor: e.currentTarget.checked,
                                                })
                                            }
                                            disabled={isWorking}
                                        />
                                    </Stack>
                                </Card>
                            </Grid.Col>

                            <Grid.Col span={{ base: 12, md: 6 }}>
                                <Card withBorder radius="md" p="md">
                                    <Stack gap="md">
                                        <Text fw={600}>Noise &amp; Silence Cleanup</Text>

                                        <Select
                                            label="FFT background noise reduction"
                                            value={settings.noiseReduction}
                                            onChange={(val) =>
                                                val &&
                                                updateSettings({
                                                    noiseReduction: val as NoiseReductionLevel,
                                                })
                                            }
                                            data={[
                                                { value: "off", label: "Off" },
                                                { value: "light", label: "Light (natural voice)" },
                                                {
                                                    value: "medium",
                                                    label: "Medium (fan / room hiss)",
                                                },
                                                {
                                                    value: "strong",
                                                    label: "Strong (noisy environment)",
                                                },
                                            ]}
                                            disabled={isWorking}
                                            allowDeselect={false}
                                        />

                                        <Group grow>
                                            <NumberInput
                                                label="High-pass cut (Hz)"
                                                description="Removes low rumble (0 = off)"
                                                value={settings.highpassHz}
                                                onChange={(val) =>
                                                    typeof val === "number" &&
                                                    updateSettings({ highpassHz: val })
                                                }
                                                min={0}
                                                max={500}
                                                step={10}
                                                disabled={isWorking}
                                            />
                                            <NumberInput
                                                label="Low-pass cut (Hz)"
                                                description="Softens high hiss (0 = off)"
                                                value={settings.lowpassHz}
                                                onChange={(val) =>
                                                    typeof val === "number" &&
                                                    updateSettings({ lowpassHz: val })
                                                }
                                                min={0}
                                                max={20000}
                                                step={500}
                                                disabled={isWorking}
                                            />
                                        </Group>

                                        <Switch
                                            label="Trim long pauses / dead silence"
                                            checked={settings.removeSilence}
                                            onChange={(e) =>
                                                updateSettings({
                                                    removeSilence: e.currentTarget.checked,
                                                })
                                            }
                                            disabled={isWorking}
                                        />

                                        {settings.removeSilence && (
                                            <Group grow>
                                                <NumberInput
                                                    label="Threshold (dB)"
                                                    value={settings.silenceThresholdDb}
                                                    onChange={(val) =>
                                                        typeof val === "number" &&
                                                        updateSettings({ silenceThresholdDb: val })
                                                    }
                                                    min={-70}
                                                    max={-10}
                                                    disabled={isWorking}
                                                />
                                                <NumberInput
                                                    label="Min silence (s)"
                                                    value={settings.silenceMinSec}
                                                    onChange={(val) =>
                                                        typeof val === "number" &&
                                                        updateSettings({ silenceMinSec: val })
                                                    }
                                                    min={0.2}
                                                    max={5}
                                                    step={0.1}
                                                    decimalScale={1}
                                                    disabled={isWorking}
                                                />
                                            </Group>
                                        )}
                                    </Stack>
                                </Card>
                            </Grid.Col>

                            <Grid.Col span={{ base: 12, md: 7 }}>
                                <Card withBorder radius="md" p="md">
                                    <Stack gap="md">
                                        <Text fw={600}>Speed, 3-Band EQ &amp; Effects</Text>

                                        <Box>
                                            <Group justify="space-between" mb={4}>
                                                <Text size="sm">
                                                    Playback speed (pitch-preserved)
                                                </Text>
                                                <Text size="xs" c="dimmed" ff="monospace">
                                                    {settings.speed.toFixed(2)}×
                                                </Text>
                                            </Group>
                                            <Slider
                                                min={0.5}
                                                max={2.5}
                                                step={0.05}
                                                value={settings.speed}
                                                onChange={(val) => updateSettings({ speed: val })}
                                                marks={[
                                                    { value: 0.5, label: "0.5×" },
                                                    { value: 1, label: "1×" },
                                                    { value: 1.5, label: "1.5×" },
                                                    { value: 2, label: "2×" },
                                                    { value: 2.5, label: "2.5×" },
                                                ]}
                                                mb="sm"
                                                disabled={isWorking}
                                            />
                                        </Box>

                                        <Grid>
                                            <Grid.Col span={{ base: 12, sm: 4 }}>
                                                <Text size="xs" fw={500} mb={4}>
                                                    Bass (120 Hz): {settings.bassDb > 0 ? "+" : ""}
                                                    {settings.bassDb} dB
                                                </Text>
                                                <Slider
                                                    min={-12}
                                                    max={12}
                                                    step={0.5}
                                                    value={settings.bassDb}
                                                    onChange={(val) =>
                                                        updateSettings({ bassDb: val })
                                                    }
                                                    disabled={isWorking}
                                                />
                                            </Grid.Col>
                                            <Grid.Col span={{ base: 12, sm: 4 }}>
                                                <Text size="xs" fw={500} mb={4}>
                                                    Voice Mid (1 kHz):{" "}
                                                    {settings.midDb > 0 ? "+" : ""}
                                                    {settings.midDb} dB
                                                </Text>
                                                <Slider
                                                    min={-12}
                                                    max={12}
                                                    step={0.5}
                                                    value={settings.midDb}
                                                    onChange={(val) =>
                                                        updateSettings({ midDb: val })
                                                    }
                                                    disabled={isWorking}
                                                />
                                            </Grid.Col>
                                            <Grid.Col span={{ base: 12, sm: 4 }}>
                                                <Text size="xs" fw={500} mb={4}>
                                                    Treble (6 kHz):{" "}
                                                    {settings.trebleDb > 0 ? "+" : ""}
                                                    {settings.trebleDb} dB
                                                </Text>
                                                <Slider
                                                    min={-12}
                                                    max={12}
                                                    step={0.5}
                                                    value={settings.trebleDb}
                                                    onChange={(val) =>
                                                        updateSettings({ trebleDb: val })
                                                    }
                                                    disabled={isWorking}
                                                />
                                            </Grid.Col>
                                        </Grid>

                                        <Switch
                                            label="Reverse audio"
                                            checked={settings.reverse}
                                            onChange={(e) =>
                                                updateSettings({ reverse: e.currentTarget.checked })
                                            }
                                            disabled={isWorking}
                                        />
                                    </Stack>
                                </Card>
                            </Grid.Col>

                            <Grid.Col span={{ base: 12, md: 5 }}>
                                <Card withBorder radius="md" p="md">
                                    <Stack gap="sm">
                                        <Text fw={600}>Export settings</Text>

                                        <Select
                                            label="Output format"
                                            value={settings.formatId}
                                            onChange={(val) => {
                                                if (!val) {
                                                    return;
                                                }
                                                const nextId = val as AudioFormatId;
                                                setSettings((curr) => ({
                                                    ...curr,
                                                    formatId: nextId,
                                                    quality: getAudioFormat(nextId).defaultQuality,
                                                }));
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
                                                value={settings.quality}
                                                onChange={(val) =>
                                                    val &&
                                                    setSettings((curr) => ({
                                                        ...curr,
                                                        quality: val,
                                                    }))
                                                }
                                                data={selectedFormat.qualities}
                                                disabled={isWorking}
                                                allowDeselect={false}
                                            />
                                        )}

                                        <Button
                                            mt="sm"
                                            leftSection={<IconSparkles size={16} />}
                                            onClick={handleExport}
                                            disabled={isWorking}
                                            loading={isWorking}
                                        >
                                            Enhance &amp; Export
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
                                            <Text fw={600}>Compare &amp; Download</Text>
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
                                            Download enhanced audio
                                        </Button>
                                    </Group>

                                    <Grid>
                                        {sourceUrl && (
                                            <Grid.Col span={{ base: 12, sm: 6 }}>
                                                <Text size="xs" fw={600} c="dimmed" mb={6}>
                                                    Original
                                                </Text>
                                                <audio
                                                    controls
                                                    src={sourceUrl}
                                                    style={{ width: "100%", height: 36 }}
                                                />
                                            </Grid.Col>
                                        )}
                                        <Grid.Col span={{ base: 12, sm: 6 }}>
                                            <Text size="xs" fw={600} c="teal" mb={6}>
                                                Enhanced
                                            </Text>
                                            <audio
                                                controls
                                                src={result.url}
                                                style={{ width: "100%", height: 36 }}
                                            />
                                        </Grid.Col>
                                    </Grid>
                                </Stack>
                            </Card>
                        )}
                    </>
                )}
            </Stack>
        </Container>
    );
}

export default AudioEnhancer;
