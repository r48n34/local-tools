import {
    closestCenter,
    DndContext,
    KeyboardSensor,
    PointerSensor,
    useSensor,
    useSensors,
    type DragEndEvent,
} from "@dnd-kit/core";
import {
    arrayMove,
    SortableContext,
    sortableKeyboardCoordinates,
    verticalListSortingStrategy,
} from "@dnd-kit/sortable";
import {
    Accordion,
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
    Stack,
    Text,
    TextInput,
    rem,
} from "@mantine/core";
import { Dropzone, type FileRejection, type FileWithPath } from "@mantine/dropzone";
import {
    IconAlertTriangle,
    IconArrowsSort,
    IconDownload,
    IconFileMusic,
    IconPlaylistAdd,
    IconReload,
    IconShieldCheck,
    IconSortAscendingLetters,
    IconTrash,
    IconUpload,
    IconX,
} from "@tabler/icons-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { Helmet } from "react-helmet-async";
import toast from "react-hot-toast";
import SortableAudioClip from "../../components/tools/AudioCombiner/SortableAudioClip";
import MediaProgress from "../../components/tools/media/MediaProgress";
import type {
    AudioCombinePhase,
    AudioCombineResult,
    AudioCombinerChannels,
    AudioCombinerClip,
    AudioCombinerSampleRate,
    AudioCombinerSettings,
    AudioCombinerTransition,
} from "../../types/audioCombiner";
import type { AudioFormatId } from "../../types/audioExtractor";
import { combineAudioClips } from "../../utils/audioCombiner";
import {
    clampCrossfadeDuration,
    clampGapSeconds,
    createAudioCombinerClip,
    DEFAULT_OUTPUT_NAME,
    disposeAudioCombinerClip,
    estimateCombinedDuration,
    getEffectiveClipDuration,
    MAX_CROSSFADE_SECONDS,
    MAX_GAP_SECONDS,
    MIN_CROSSFADE_SECONDS,
} from "../../utils/audioCombinerUtils";
import {
    AUDIO_FORMATS,
    formatAudioDuration,
    formatFileSize,
    getAudioFormat,
} from "../../utils/audioExtractorUtils";
import { downloadBlob } from "../../utils/downloadFile";
import { MAX_MEDIA_FILE_SIZE } from "../../utils/mediaFiles";

const ACCEPTED_AUDIO_TYPES = ["audio/*"];

const FORMAT_LABELS: Record<AudioFormatId, string> = {
    mp3: "MP3 — best compatibility",
    m4a: "M4A — AAC audio",
    wav: "WAV — uncompressed PCM",
    ogg: "OGG — Vorbis audio",
    flac: "FLAC — lossless",
};

const FORMAT_OPTIONS = AUDIO_FORMATS.map((format) => ({
    value: format.id,
    label: FORMAT_LABELS[format.id],
}));

const PHASE_LABELS: Record<AudioCombinePhase, string> = {
    loading: "Loading the local audio engine…",
    probing: "Analyzing audio tracks…",
    combining: "Combining audio tracks…",
    finishing: "Preparing your combined audio…",
};

const SAMPLE_RATE_OPTIONS = [
    { value: "48000", label: "48 kHz (standard)" },
    { value: "44100", label: "44.1 kHz (CD quality)" },
];

const CHANNEL_OPTIONS = [
    { value: "stereo", label: "Stereo (2 channels)" },
    { value: "mono", label: "Mono (1 channel)" },
];

interface CombineResultView extends AudioCombineResult {
    url: string;
}

function rejectionMessage(rejections: FileRejection[]): string {
    const error = rejections[0]?.errors?.[0];
    if (error?.code === "file-too-large") {
        return "Choose audio files under 2 GB each.";
    }
    if (error?.code === "file-invalid-type") {
        return "Use audio files such as MP3, WAV, M4A, OGG, FLAC, or AAC.";
    }
    return error?.message ?? "Some files were rejected. Please drop audio files.";
}

function AudioCombiner() {
    const [clips, setClips] = useState<AudioCombinerClip[]>([]);
    const [loadingFiles, setLoadingFiles] = useState(false);
    const [playingId, setPlayingId] = useState<string | null>(null);

    const [formatId, setFormatId] = useState<AudioFormatId>("mp3");
    const [quality, setQuality] = useState<string>(getAudioFormat("mp3").defaultQuality);
    const [outputName, setOutputName] = useState<string>(DEFAULT_OUTPUT_NAME);
    const [transition, setTransition] = useState<AudioCombinerTransition>("gap");
    const [gapSecondsInput, setGapSecondsInput] = useState<number | string>(0);
    const [crossfadeSecondsInput, setCrossfadeSecondsInput] = useState<number | string>(1.5);
    const [sampleRate, setSampleRate] = useState<AudioCombinerSampleRate>(48000);
    const [channels, setChannels] = useState<AudioCombinerChannels>("stereo");

    const gapSeconds =
        typeof gapSecondsInput === "number"
            ? gapSecondsInput
            : gapSecondsInput.trim() === ""
              ? 0
              : Number(gapSecondsInput);
    const crossfadeSeconds =
        typeof crossfadeSecondsInput === "number"
            ? crossfadeSecondsInput
            : crossfadeSecondsInput.trim() === ""
              ? 0
              : Number(crossfadeSecondsInput);

    const [phase, setPhase] = useState<AudioCombinePhase | null>(null);
    const [progress, setProgress] = useState<number>(0);
    const [progressDetail, setProgressDetail] = useState<string>("");
    const [error, setError] = useState<string | null>(null);
    const [result, setResult] = useState<CombineResultView | null>(null);

    const audioPreviewRef = useRef<HTMLAudioElement | null>(null);
    const activePreviewIdRef = useRef<string | null>(null);
    const abortRef = useRef<AbortController | null>(null);
    const clipsRef = useRef<AudioCombinerClip[]>([]);

    const sensors = useSensors(
        useSensor(PointerSensor, { activationConstraint: { distance: 5 } }),
        useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
    );

    const busy = phase !== null;
    const format = useMemo(() => getAudioFormat(formatId), [formatId]);
    const playingClip = useMemo(
        () => clips.find((clip) => clip.id === playingId) ?? null,
        [clips, playingId],
    );

    useEffect(() => {
        clipsRef.current = clips;
    }, [clips]);

    useEffect(() => {
        if (!result) {
            return;
        }
        return () => URL.revokeObjectURL(result.url);
    }, [result]);

    useEffect(
        () => () => {
            abortRef.current?.abort();
            for (const clip of clipsRef.current) {
                disposeAudioCombinerClip(clip);
            }
        },
        [],
    );

    const settings: AudioCombinerSettings = useMemo(
        () => ({
            formatId,
            quality,
            outputName,
            transition,
            gapSeconds: clampGapSeconds(gapSeconds),
            crossfadeSeconds,
            sampleRate,
            channels,
        }),
        [
            formatId,
            quality,
            outputName,
            transition,
            gapSeconds,
            crossfadeSeconds,
            sampleRate,
            channels,
        ],
    );

    const totalInputBytes = useMemo(
        () => clips.reduce((total, clip) => total + clip.file.size, 0),
        [clips],
    );

    const estimatedDuration = useMemo(
        () => estimateCombinedDuration(clips, settings),
        [clips, settings],
    );

    const effectiveCrossfade = useMemo(() => {
        if (transition !== "crossfade" || clips.length < 2) {
            return 0;
        }
        return clampCrossfadeDuration(
            crossfadeSeconds,
            clips.map((clip) => getEffectiveClipDuration(clip)),
        );
    }, [clips, crossfadeSeconds, transition]);

    function stopPreview(): void {
        activePreviewIdRef.current = null;
        if (audioPreviewRef.current) {
            audioPreviewRef.current.pause();
        }
        setPlayingId(null);
    }

    async function handleAddFiles(dropped: FileWithPath[]): Promise<void> {
        if (dropped.length === 0 || busy) {
            return;
        }

        setLoadingFiles(true);
        setError(null);
        setResult(null);

        try {
            const created = await Promise.all(dropped.map((file) => createAudioCombinerClip(file)));
            setClips((current) => [...current, ...created]);
            toast.success(`Added ${created.length} audio file${created.length === 1 ? "" : "s"}`);
        } catch {
            toast.error("Could not load some of the selected audio files.");
        } finally {
            setLoadingFiles(false);
        }
    }

    function handleTogglePlay(id: string): void {
        const audio = audioPreviewRef.current;
        const target = clips.find((clip) => clip.id === id);
        if (!audio || !target) {
            return;
        }

        if (playingId === id) {
            stopPreview();
            return;
        }

        audio.pause();
        activePreviewIdRef.current = id;
        setPlayingId(null);

        const startPlayback = () => {
            if (activePreviewIdRef.current !== id) {
                return;
            }
            if (target.trimStart > 0) {
                try {
                    audio.currentTime = target.trimStart;
                } catch {
                    // Some browsers disallow seeking until metadata is ready.
                }
            }
            audio
                .play()
                .then(() => {
                    if (activePreviewIdRef.current === id) {
                        setPlayingId(id);
                    }
                })
                .catch(() => {
                    if (activePreviewIdRef.current === id) {
                        activePreviewIdRef.current = null;
                        setPlayingId(null);
                        toast.error(
                            "Your browser cannot preview this audio format directly, but FFmpeg can still combine it.",
                        );
                    }
                });
        };

        if (audio.src === target.objectUrl && audio.readyState >= 1) {
            audio.currentTime = target.trimStart;
            startPlayback();
            return;
        }

        audio.src = target.objectUrl;
        audio.addEventListener("loadedmetadata", startPlayback, { once: true });
        audio.load();
    }

    function handleClipChange(updated: AudioCombinerClip): void {
        setClips((current) => current.map((item) => (item.id === updated.id ? updated : item)));
        setResult(null);
    }

    function handleMoveClip(fromIndex: number, toIndex: number): void {
        if (toIndex < 0 || toIndex >= clips.length || fromIndex === toIndex) {
            return;
        }
        setClips((current) => arrayMove(current, fromIndex, toIndex));
        setResult(null);
    }

    function handleDragEnd(event: DragEndEvent): void {
        const { active, over } = event;
        if (!over || active.id === over.id) {
            return;
        }

        setClips((current) => {
            const oldIndex = current.findIndex((item) => item.id === active.id);
            const newIndex = current.findIndex((item) => item.id === over.id);
            if (oldIndex < 0 || newIndex < 0) {
                return current;
            }
            return arrayMove(current, oldIndex, newIndex);
        });
        setResult(null);
    }

    function handleDuplicateClip(id: string): void {
        const index = clips.findIndex((item) => item.id === id);
        if (index < 0) {
            return;
        }
        const source = clips[index];
        const copy: AudioCombinerClip = {
            ...source,
            id: crypto.randomUUID(),
            objectUrl: URL.createObjectURL(source.file),
        };
        setClips((current) => [...current.slice(0, index + 1), copy, ...current.slice(index + 1)]);
        setResult(null);
    }

    function handleRemoveClip(id: string): void {
        if (playingId === id) {
            stopPreview();
        }
        setClips((current) => {
            const target = current.find((item) => item.id === id);
            if (target) {
                disposeAudioCombinerClip(target);
            }
            return current.filter((item) => item.id !== id);
        });
        setResult(null);
    }

    function handleSortByName(): void {
        setClips((current) =>
            [...current].sort((a, b) =>
                a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: "base" }),
            ),
        );
        setResult(null);
    }

    function handleReverseOrder(): void {
        setClips((current) => [...current].reverse());
        setResult(null);
    }

    function handleClearAll(): void {
        stopPreview();
        for (const clip of clips) {
            disposeAudioCombinerClip(clip);
        }
        setClips([]);
        setResult(null);
        setError(null);
    }

    function handleFormatChange(value: string | null): void {
        if (!value) {
            return;
        }
        const nextFormat = getAudioFormat(value as AudioFormatId);
        setFormatId(nextFormat.id);
        setQuality(nextFormat.defaultQuality);
        setResult(null);
    }

    function handleCancel(): void {
        abortRef.current?.abort();
    }

    async function handleCombine(): Promise<void> {
        if (clips.length === 0 || busy) {
            return;
        }

        stopPreview();
        const controller = new AbortController();
        abortRef.current = controller;
        setError(null);
        setResult(null);
        setPhase("loading");
        setProgress(0);
        setProgressDetail("");

        try {
            const combined = await combineAudioClips(
                clips,
                settings,
                {
                    onPhase: (nextPhase) => setPhase(nextPhase),
                    onProgress: (percent) => setProgress(percent),
                    onDetail: (detail) => setProgressDetail(detail),
                },
                controller.signal,
            );

            const url = URL.createObjectURL(combined.blob);
            setResult({ ...combined, url });
            toast.success(
                `Combined ${combined.trackCount} track${combined.trackCount === 1 ? "" : "s"} into ${combined.fileName}`,
            );
        } catch (err) {
            if (
                controller.signal.aborted ||
                (err instanceof DOMException && err.name === "AbortError")
            ) {
                toast("Audio combine cancelled");
            } else {
                const message =
                    err instanceof Error
                        ? err.message
                        : "The local audio engine could not combine these files.";
                setError(message);
                toast.error(message);
            }
        } finally {
            abortRef.current = null;
            setPhase(null);
            setProgress(0);
            setProgressDetail("");
        }
    }

    return (
        <>
            <Helmet>
                <title>Audio Combiner | Local Tools</title>
            </Helmet>

            <Container size="lg">
                <Text ta="center" fz={38} fw={300} mb={32} mt={12}>
                    <IconPlaylistAdd size={30} /> Audio Combiner
                </Text>

                <Text ta="center" fz={22} fw={300} mt={-34} mb={28} c="dimmed">
                    Merge and join multiple audio files into a single track locally
                </Text>

                <audio
                    ref={audioPreviewRef}
                    style={{ display: "none" }}
                    onTimeUpdate={(event) => {
                        const activeId = activePreviewIdRef.current;
                        const activeClip = activeId
                            ? (clipsRef.current.find((clip) => clip.id === activeId) ?? null)
                            : playingClip;
                        if (!activeClip) {
                            return;
                        }
                        if (
                            activeClip.trimEnd !== null &&
                            event.currentTarget.currentTime >= activeClip.trimEnd
                        ) {
                            event.currentTarget.pause();
                            activePreviewIdRef.current = null;
                            setPlayingId(null);
                        }
                    }}
                    onEnded={() => {
                        activePreviewIdRef.current = null;
                        setPlayingId(null);
                    }}
                />

                <Stack gap="lg">
                    <Dropzone
                        onDrop={handleAddFiles}
                        onReject={(rejections) => toast.error(rejectionMessage(rejections))}
                        maxSize={MAX_MEDIA_FILE_SIZE}
                        accept={ACCEPTED_AUDIO_TYPES}
                        disabled={busy || loadingFiles}
                        loading={loadingFiles}
                    >
                        <Group
                            justify="center"
                            gap="xl"
                            mih={clips.length > 0 ? 120 : 200}
                            style={{ pointerEvents: "none" }}
                        >
                            <Dropzone.Accept>
                                <IconUpload
                                    style={{
                                        width: rem(48),
                                        height: rem(48),
                                        color: "var(--mantine-color-blue-6)",
                                    }}
                                    stroke={1.5}
                                />
                            </Dropzone.Accept>
                            <Dropzone.Reject>
                                <IconX
                                    style={{
                                        width: rem(48),
                                        height: rem(48),
                                        color: "var(--mantine-color-red-6)",
                                    }}
                                    stroke={1.5}
                                />
                            </Dropzone.Reject>
                            <Dropzone.Idle>
                                <IconFileMusic
                                    style={{
                                        width: rem(48),
                                        height: rem(48),
                                        color: "var(--mantine-color-dimmed)",
                                    }}
                                    stroke={1.5}
                                />
                            </Dropzone.Idle>

                            <div>
                                <Text size="xl" inline>
                                    {clips.length > 0
                                        ? "Drop more audio files here or click to add tracks"
                                        : "Drag audio files here or click to choose tracks"}
                                </Text>
                                <Text size="md" c="dimmed" inline mt={7}>
                                    Supports MP3, WAV, M4A, AAC, OGG, FLAC, WebM, and Opus
                                </Text>
                                <Text size="sm" c="dimmed" inline mt={10}>
                                    Up to {formatFileSize(MAX_MEDIA_FILE_SIZE)} per file · 100%
                                    local in your browser
                                </Text>
                            </div>
                        </Group>
                    </Dropzone>

                    {busy && phase && (
                        <MediaProgress
                            label={PHASE_LABELS[phase]}
                            value={progress}
                            detail={progressDetail || undefined}
                            onCancel={handleCancel}
                        />
                    )}

                    {error && (
                        <Alert
                            color="red"
                            variant="light"
                            icon={<IconAlertTriangle size={18} />}
                            title="Could not combine audio"
                            withCloseButton
                            onClose={() => setError(null)}
                        >
                            {error}
                        </Alert>
                    )}

                    {clips.length > 0 && (
                        <Stack gap="sm">
                            <Group justify="space-between" align="center" wrap="wrap" gap="xs">
                                <Group gap="xs">
                                    <Text fw={600} size="md">
                                        Track Order ({clips.length}{" "}
                                        {clips.length === 1 ? "track" : "tracks"})
                                    </Text>
                                    <Badge variant="light" color="blue">
                                        {estimatedDuration !== null
                                            ? `Est. ${formatAudioDuration(estimatedDuration)}`
                                            : "Est. duration on merge"}
                                    </Badge>
                                    <Badge variant="light" color="gray">
                                        {formatFileSize(totalInputBytes)}
                                    </Badge>
                                </Group>

                                <Group gap="xs">
                                    <Button
                                        size="xs"
                                        variant="subtle"
                                        leftSection={<IconSortAscendingLetters size={15} />}
                                        disabled={clips.length < 2 || busy}
                                        onClick={handleSortByName}
                                    >
                                        Sort A–Z
                                    </Button>
                                    <Button
                                        size="xs"
                                        variant="subtle"
                                        leftSection={<IconArrowsSort size={15} />}
                                        disabled={clips.length < 2 || busy}
                                        onClick={handleReverseOrder}
                                    >
                                        Reverse
                                    </Button>
                                </Group>
                            </Group>

                            <DndContext
                                sensors={sensors}
                                collisionDetection={closestCenter}
                                onDragEnd={handleDragEnd}
                            >
                                <SortableContext
                                    items={clips.map((clip) => clip.id)}
                                    strategy={verticalListSortingStrategy}
                                >
                                    <Stack gap="xs">
                                        {clips.map((clip, index) => (
                                            <SortableAudioClip
                                                key={clip.id}
                                                clip={clip}
                                                index={index}
                                                total={clips.length}
                                                playing={playingId === clip.id}
                                                disabled={busy}
                                                onChange={handleClipChange}
                                                onTogglePlay={handleTogglePlay}
                                                onMoveUp={(i) => handleMoveClip(i, i - 1)}
                                                onMoveDown={(i) => handleMoveClip(i, i + 1)}
                                                onDuplicate={handleDuplicateClip}
                                                onRemove={handleRemoveClip}
                                            />
                                        ))}
                                    </Stack>
                                </SortableContext>
                            </DndContext>
                        </Stack>
                    )}

                    <Accordion defaultValue="settings">
                        <Accordion.Item value="settings">
                            <Accordion.Control>Output &amp; merge settings</Accordion.Control>
                            <Accordion.Panel>
                                <Grid>
                                    <Grid.Col span={{ base: 12, sm: 6, md: 4 }}>
                                        <Select
                                            label="Output format"
                                            description="Format for the combined file"
                                            data={FORMAT_OPTIONS}
                                            value={formatId}
                                            allowDeselect={false}
                                            disabled={busy}
                                            onChange={handleFormatChange}
                                        />
                                    </Grid.Col>

                                    <Grid.Col span={{ base: 12, sm: 6, md: 4 }}>
                                        {format.qualities.length > 0 ? (
                                            <Select
                                                label={format.qualityLabel}
                                                description="Higher values keep more audio detail"
                                                data={format.qualities}
                                                value={quality}
                                                allowDeselect={false}
                                                disabled={busy}
                                                onChange={(value) => {
                                                    if (value !== null) {
                                                        setQuality(value);
                                                        setResult(null);
                                                    }
                                                }}
                                            />
                                        ) : (
                                            <Box>
                                                <Text fw={500} fz={14}>
                                                    Quality
                                                </Text>
                                                <Text c="dimmed" fz={12} mt={4}>
                                                    Lossless 16-bit PCM uncompressed WAV
                                                </Text>
                                            </Box>
                                        )}
                                    </Grid.Col>

                                    <Grid.Col span={{ base: 12, sm: 6, md: 4 }}>
                                        <TextInput
                                            label="Output file name"
                                            description={`Saved as .${format.extension}`}
                                            placeholder={DEFAULT_OUTPUT_NAME}
                                            value={outputName}
                                            disabled={busy}
                                            onChange={(event) =>
                                                setOutputName(event.currentTarget.value)
                                            }
                                        />
                                    </Grid.Col>

                                    <Grid.Col span={{ base: 12, sm: 6, md: 4 }}>
                                        <Text fw={500} fz={14} mb={4}>
                                            Transition between tracks
                                        </Text>
                                        <SegmentedControl
                                            fullWidth
                                            disabled={busy}
                                            value={transition}
                                            onChange={(value) => {
                                                setTransition(value as AudioCombinerTransition);
                                                setResult(null);
                                            }}
                                            data={[
                                                { value: "gap", label: "Seamless / Gap" },
                                                { value: "crossfade", label: "Crossfade" },
                                            ]}
                                        />
                                    </Grid.Col>

                                    <Grid.Col span={{ base: 12, sm: 6, md: 4 }}>
                                        {transition === "gap" ? (
                                            <NumberInput
                                                label="Silence gap (seconds)"
                                                description="0 for seamless back-to-back playback"
                                                min={0}
                                                max={MAX_GAP_SECONDS}
                                                step={0.5}
                                                decimalScale={1}
                                                value={gapSecondsInput}
                                                disabled={busy}
                                                onChange={(value) => {
                                                    setGapSecondsInput(value);
                                                    setResult(null);
                                                }}
                                                onBlur={() => {
                                                    setGapSecondsInput(clampGapSeconds(gapSeconds));
                                                }}
                                            />
                                        ) : (
                                            <NumberInput
                                                label="Crossfade overlap (seconds)"
                                                description={
                                                    clips.length >= 2 &&
                                                    effectiveCrossfade > 0 &&
                                                    effectiveCrossfade < crossfadeSeconds
                                                        ? `Auto-clamped to ${effectiveCrossfade}s for short tracks`
                                                        : "Smoothly blends the end of one track into the next"
                                                }
                                                min={MIN_CROSSFADE_SECONDS}
                                                max={MAX_CROSSFADE_SECONDS}
                                                step={0.5}
                                                decimalScale={1}
                                                value={crossfadeSecondsInput}
                                                disabled={busy}
                                                onChange={(value) => {
                                                    setCrossfadeSecondsInput(value);
                                                    setResult(null);
                                                }}
                                                onBlur={() => {
                                                    const clamped =
                                                        Number.isFinite(crossfadeSeconds) &&
                                                        crossfadeSeconds >= MIN_CROSSFADE_SECONDS
                                                            ? Math.min(
                                                                  MAX_CROSSFADE_SECONDS,
                                                                  crossfadeSeconds,
                                                              )
                                                            : 1.5;
                                                    setCrossfadeSecondsInput(clamped);
                                                }}
                                            />
                                        )}
                                    </Grid.Col>

                                    <Grid.Col span={{ base: 12, sm: 6, md: 2 }}>
                                        <Select
                                            label="Sample rate"
                                            description="Unified rate"
                                            data={SAMPLE_RATE_OPTIONS}
                                            value={String(sampleRate)}
                                            allowDeselect={false}
                                            disabled={busy}
                                            onChange={(value) => {
                                                if (value) {
                                                    setSampleRate(
                                                        Number(value) as AudioCombinerSampleRate,
                                                    );
                                                    setResult(null);
                                                }
                                            }}
                                        />
                                    </Grid.Col>

                                    <Grid.Col span={{ base: 12, sm: 6, md: 2 }}>
                                        <Select
                                            label="Channels"
                                            description="Audio layout"
                                            data={CHANNEL_OPTIONS}
                                            value={channels}
                                            allowDeselect={false}
                                            disabled={busy}
                                            onChange={(value) => {
                                                if (value) {
                                                    setChannels(value as AudioCombinerChannels);
                                                    setResult(null);
                                                }
                                            }}
                                        />
                                    </Grid.Col>
                                </Grid>

                                <Text c="dimmed" fz={12} mt={12}>
                                    Tracks with different formats, sample rates, or channel counts
                                    are automatically normalized so they join smoothly without
                                    glitches.
                                </Text>
                            </Accordion.Panel>
                        </Accordion.Item>
                    </Accordion>

                    <Group justify="space-between" wrap="wrap">
                        <Button
                            disabled={clips.length === 0 || busy}
                            leftSection={<IconTrash size={18} />}
                            variant="light"
                            color="red"
                            onClick={handleClearAll}
                        >
                            Clear all
                        </Button>

                        <Button
                            disabled={clips.length === 0}
                            loading={busy}
                            leftSection={<IconPlaylistAdd size={18} />}
                            onClick={handleCombine}
                        >
                            {clips.length > 1 ? `Combine ${clips.length} tracks` : "Export audio"}
                        </Button>
                    </Group>

                    {result && (
                        <Card withBorder radius="md" p="lg">
                            <Stack gap="md">
                                <Group justify="space-between" align="center" wrap="wrap">
                                    <Box>
                                        <Group gap="xs">
                                            <Text fw={600} size="lg">
                                                {result.fileName}
                                            </Text>
                                            <Badge color="teal" variant="light">
                                                Ready
                                            </Badge>
                                        </Group>
                                        <Text size="sm" c="dimmed">
                                            {result.trackCount} track
                                            {result.trackCount === 1 ? "" : "s"} merged ·{" "}
                                            {result.duration > 0
                                                ? `${formatAudioDuration(result.duration)} · `
                                                : ""}
                                            {formatFileSize(result.blob.size)}
                                        </Text>
                                    </Box>

                                    <Group gap="xs">
                                        <Button
                                            variant="light"
                                            color="gray"
                                            leftSection={<IconReload size={16} />}
                                            onClick={handleClearAll}
                                        >
                                            Start over
                                        </Button>
                                        <Button
                                            leftSection={<IconDownload size={18} />}
                                            onClick={() =>
                                                downloadBlob(result.blob, result.fileName)
                                            }
                                        >
                                            Download
                                        </Button>
                                    </Group>
                                </Group>

                                <audio controls src={result.url} style={{ width: "100%" }} />
                            </Stack>
                        </Card>
                    )}

                    <Group justify="center" gap="xs" pb={16}>
                        <IconShieldCheck size={16} color="var(--mantine-color-teal-6)" />
                        <Text size="sm" c="dimmed">
                            All audio combining runs 100% locally in your browser. Your files never
                            leave this device.
                        </Text>
                    </Group>
                </Stack>
            </Container>
        </>
    );
}

export default AudioCombiner;
