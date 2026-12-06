import {
    Alert,
    Badge,
    Box,
    Button,
    Card,
    Container,
    Grid,
    Group,
    Select,
    Stack,
    Switch,
    Text,
    Title,
} from "@mantine/core";
import { Dropzone, type FileRejection, type FileWithPath } from "@mantine/dropzone";
import {
    IconAlertTriangle,
    IconDownload,
    IconFileMusic,
    IconFileZip,
    IconReload,
    IconShieldCheck,
    IconTrash,
    IconUpload,
    IconX,
} from "@tabler/icons-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { Helmet } from "react-helmet-async";
import toast from "react-hot-toast";
import MediaProgress from "../../components/tools/media/MediaProgress";
import type {
    AudioConvertPhase,
    AudioConvertedItemResult,
    AudioConverterChannels,
    AudioConverterFormatId,
    AudioConverterItem,
    AudioConverterSampleRate,
} from "../../types/audioConverter";
import { convertAudioBatch } from "../../utils/audioConverter";
import {
    CONVERTER_CHANNEL_OPTIONS,
    CONVERTER_FORMATS,
    CONVERTER_SAMPLE_RATE_OPTIONS,
    computeSizeSavings,
    getConverterFormat,
} from "../../utils/audioConverterUtils";
import { formatAudioDuration, formatFileSize } from "../../utils/audioExtractorUtils";
import { defaultZipName, downloadBlob, toDownloadFileZip } from "../../utils/downloadFile";
import { MAX_MEDIA_FILE_SIZE } from "../../utils/mediaFiles";

const ACCEPTED_AUDIO_TYPES = ["audio/*"];

const PHASE_LABELS: Record<AudioConvertPhase, string> = {
    loading: "Loading the local audio engine…",
    converting: "Converting audio files…",
    finishing: "Finishing batch export…",
};

interface ConvertedResultView extends AudioConvertedItemResult {
    url: string;
}

function rejectionMessage(rejections: FileRejection[]): string {
    const error = rejections[0]?.errors?.[0];
    if (error?.code === "file-too-large") {
        return "Choose audio files under 2 GB each.";
    }
    if (error?.code === "file-invalid-type") {
        return "Use audio files such as MP3, WAV, M4A, FLAC, OGG, or OPUS.";
    }
    return error?.message ?? "Some files could not be added.";
}

function AudioConverter() {
    const [items, setItems] = useState<AudioConverterItem[]>([]);
    const [formatId, setFormatId] = useState<AudioConverterFormatId>("mp3");
    const [quality, setQuality] = useState<string>("192");
    const [sampleRate, setSampleRate] = useState<AudioConverterSampleRate>("source");
    const [channels, setChannels] = useState<AudioConverterChannels>("source");
    const [stripMetadata, setStripMetadata] = useState(false);

    const [phase, setPhase] = useState<AudioConvertPhase | null>(null);
    const [progress, setProgress] = useState(0);
    const [detail, setDetail] = useState<string | undefined>(undefined);
    const [error, setError] = useState<string | null>(null);
    const [results, setResults] = useState<ConvertedResultView[]>([]);
    const [zipping, setZipping] = useState(false);

    const abortRef = useRef<AbortController | null>(null);
    const resultsRef = useRef<ConvertedResultView[]>([]);

    const selectedFormat = useMemo(() => getConverterFormat(formatId), [formatId]);
    const isWorking = phase !== null;

    const totalOriginalBytes = useMemo(
        () => items.reduce((sum, item) => sum + item.size, 0),
        [items],
    );
    const totalConvertedOriginalBytes = useMemo(
        () => results.reduce((sum, item) => sum + item.originalSize, 0),
        [results],
    );
    const totalConvertedBytes = useMemo(
        () => results.reduce((sum, item) => sum + item.blob.size, 0),
        [results],
    );
    const totalConvertedSavings = useMemo(
        () => computeSizeSavings(totalConvertedOriginalBytes, totalConvertedBytes),
        [totalConvertedOriginalBytes, totalConvertedBytes],
    );

    const revokeResults = (list: ConvertedResultView[]) => {
        for (const entry of list) {
            URL.revokeObjectURL(entry.url);
        }
    };

    useEffect(() => {
        resultsRef.current = results;
    }, [results]);

    useEffect(() => {
        return () => {
            abortRef.current?.abort();
            revokeResults(resultsRef.current);
        };
    }, []);

    const handleFormatChange = (next: string | null) => {
        if (!next) {
            return;
        }
        const nextId = next as AudioConverterFormatId;
        setFormatId(nextId);
        setQuality(getConverterFormat(nextId).defaultQuality);
    };

    const handleAddFiles = (files: FileWithPath[]) => {
        if (files.length === 0) {
            return;
        }
        const added: AudioConverterItem[] = files.map((file) => ({
            id: crypto.randomUUID(),
            file,
            name: file.name,
            size: file.size,
        }));
        setItems((current) => [...current, ...added]);
        setError(null);
        toast.success(`Added ${added.length} audio file${added.length === 1 ? "" : "s"}`);
    };

    const handleRemoveItem = (id: string) => {
        setItems((current) => current.filter((item) => item.id !== id));
    };

    const handleClearAll = () => {
        abortRef.current?.abort();
        revokeResults(results);
        setItems([]);
        setResults([]);
        setError(null);
        setPhase(null);
        setProgress(0);
        setDetail(undefined);
    };

    const handleConvert = async () => {
        if (items.length === 0 || isWorking) {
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
        setDetail(undefined);

        try {
            const converted = await convertAudioBatch(
                items,
                {
                    formatId,
                    quality,
                    sampleRate,
                    channels,
                    stripMetadata,
                },
                {
                    onPhase: setPhase,
                    onProgress: setProgress,
                    onDetail: setDetail,
                },
                controller.signal,
            );

            const viewList: ConvertedResultView[] = converted.map((entry) => ({
                ...entry,
                url: URL.createObjectURL(entry.blob),
            }));
            setResults(viewList);
            toast.success(
                `Converted ${viewList.length} file${viewList.length === 1 ? "" : "s"} to ${selectedFormat.shortLabel}`,
            );
        } catch (convertError) {
            if (convertError instanceof DOMException && convertError.name === "AbortError") {
                toast("Conversion cancelled");
            } else {
                const message =
                    convertError instanceof Error
                        ? convertError.message
                        : "Could not convert the selected audio files.";
                setError(message);
                toast.error(message);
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
                results.map((entry) => ({ name: entry.fileName, blob: entry.blob })),
                defaultZipName(`local-tools-audio-${selectedFormat.extension}`),
            );
        } finally {
            setZipping(false);
        }
    };

    return (
        <Container size="lg" py="md">
            <Helmet>
                <title>Audio Converter &amp; Batch Compressor — Local Tools</title>
                <meta
                    name="description"
                    content="Batch convert and compress MP3, M4A, Opus, OGG, WAV, and FLAC audio files privately in your browser."
                />
            </Helmet>

            <Stack gap="lg">
                <Group justify="space-between" align="flex-start" wrap="wrap">
                    <div>
                        <Title order={2}>Audio Converter &amp; Batch Compressor</Title>
                        <Text c="dimmed" size="sm" mt={4}>
                            Convert and shrink multiple audio files at once to MP3, M4A, Opus, OGG,
                            WAV, or FLAC.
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

                <Dropzone
                    onDrop={handleAddFiles}
                    onReject={(rejections) => toast.error(rejectionMessage(rejections))}
                    accept={ACCEPTED_AUDIO_TYPES}
                    maxSize={MAX_MEDIA_FILE_SIZE}
                    disabled={isWorking}
                    loading={isWorking}
                >
                    <Group justify="center" gap="xl" mih={160} style={{ pointerEvents: "none" }}>
                        <Dropzone.Accept>
                            <IconUpload
                                size={44}
                                color="var(--mantine-color-blue-6)"
                                stroke={1.5}
                            />
                        </Dropzone.Accept>
                        <Dropzone.Reject>
                            <IconX size={44} color="var(--mantine-color-red-6)" stroke={1.5} />
                        </Dropzone.Reject>
                        <Dropzone.Idle>
                            <IconFileMusic
                                size={44}
                                color="var(--mantine-color-dimmed)"
                                stroke={1.5}
                            />
                        </Dropzone.Idle>
                        <div>
                            <Text size="lg" inline>
                                Drag audio files here or click to browse
                            </Text>
                            <Text size="sm" c="dimmed" inline mt={7}>
                                MP3, WAV, M4A, FLAC, OGG, OPUS, WebM, AAC — drop as many as you want
                            </Text>
                        </div>
                    </Group>
                </Dropzone>

                {error && (
                    <Alert
                        color="red"
                        icon={<IconAlertTriangle size={18} />}
                        title="Conversion failed"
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
                    <Grid.Col span={{ base: 12, md: 5 }}>
                        <Card withBorder radius="md" p="md">
                            <Stack gap="sm">
                                <Text fw={600}>Output settings</Text>

                                <Select
                                    label="Target format"
                                    value={formatId}
                                    onChange={handleFormatChange}
                                    data={CONVERTER_FORMATS.map((fmt) => ({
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

                                <Select
                                    label="Sample rate"
                                    value={String(sampleRate)}
                                    onChange={(val) => {
                                        if (!val) {
                                            return;
                                        }
                                        setSampleRate(
                                            val === "source"
                                                ? "source"
                                                : (Number(val) as AudioConverterSampleRate),
                                        );
                                    }}
                                    data={CONVERTER_SAMPLE_RATE_OPTIONS.map((opt) => ({
                                        value: opt.value,
                                        label: opt.label,
                                    }))}
                                    disabled={isWorking || formatId === "opus"}
                                    description={
                                        formatId === "opus"
                                            ? "Opus automatically encodes at 48 kHz."
                                            : undefined
                                    }
                                    allowDeselect={false}
                                />

                                <Select
                                    label="Channels"
                                    value={channels}
                                    onChange={(val) =>
                                        val && setChannels(val as AudioConverterChannels)
                                    }
                                    data={CONVERTER_CHANNEL_OPTIONS}
                                    disabled={isWorking}
                                    allowDeselect={false}
                                />

                                <Switch
                                    label="Strip embedded metadata tags"
                                    description="Removes ID3 / artist / comment tags for privacy"
                                    checked={stripMetadata}
                                    onChange={(event) =>
                                        setStripMetadata(event.currentTarget.checked)
                                    }
                                    disabled={isWorking}
                                    mt={4}
                                />

                                <Group mt="sm" grow>
                                    <Button
                                        leftSection={<IconFileMusic size={16} />}
                                        onClick={handleConvert}
                                        disabled={items.length === 0 || isWorking}
                                        loading={isWorking}
                                    >
                                        Convert{" "}
                                        {items.length > 0
                                            ? `${items.length} file${items.length === 1 ? "" : "s"}`
                                            : ""}
                                    </Button>
                                </Group>
                            </Stack>
                        </Card>
                    </Grid.Col>

                    <Grid.Col span={{ base: 12, md: 7 }}>
                        <Card withBorder radius="md" p="md">
                            <Stack gap="sm">
                                <Group justify="space-between">
                                    <Group gap="xs">
                                        <Text fw={600}>Queued files</Text>
                                        <Badge variant="light">{items.length}</Badge>
                                        {totalOriginalBytes > 0 && (
                                            <Text size="xs" c="dimmed">
                                                {formatFileSize(totalOriginalBytes)} total
                                            </Text>
                                        )}
                                    </Group>
                                    {items.length > 0 && (
                                        <Button
                                            size="compact-xs"
                                            variant="subtle"
                                            color="red"
                                            leftSection={<IconReload size={13} />}
                                            onClick={handleClearAll}
                                            disabled={isWorking}
                                        >
                                            Clear all
                                        </Button>
                                    )}
                                </Group>

                                {items.length === 0 ? (
                                    <Text size="sm" c="dimmed" py="lg" ta="center">
                                        No audio files added yet. Drop one or more files above to
                                        begin.
                                    </Text>
                                ) : (
                                    <Stack gap="xs" mah={340} style={{ overflowY: "auto" }}>
                                        {items.map((item) => (
                                            <Group
                                                key={item.id}
                                                justify="space-between"
                                                wrap="nowrap"
                                                p="xs"
                                                style={{
                                                    border: "1px solid var(--mantine-color-default-border)",
                                                    borderRadius: "var(--mantine-radius-sm)",
                                                }}
                                            >
                                                <Box style={{ minWidth: 0, flex: 1 }}>
                                                    <Text size="sm" fw={500} truncate="end">
                                                        {item.name}
                                                    </Text>
                                                    <Text size="xs" c="dimmed">
                                                        {formatFileSize(item.size)}
                                                    </Text>
                                                </Box>
                                                <Button
                                                    size="compact-xs"
                                                    variant="subtle"
                                                    color="red"
                                                    onClick={() => handleRemoveItem(item.id)}
                                                    disabled={isWorking}
                                                    aria-label={`Remove ${item.name}`}
                                                >
                                                    <IconTrash size={14} />
                                                </Button>
                                            </Group>
                                        ))}
                                    </Stack>
                                )}
                            </Stack>
                        </Card>
                    </Grid.Col>
                </Grid>

                {results.length > 0 && (
                    <Card withBorder radius="md" p="md">
                        <Stack gap="md">
                            <Group justify="space-between" wrap="wrap">
                                <div>
                                    <Text fw={600}>Converted files ({results.length})</Text>
                                    <Text size="xs" c="dimmed">
                                        {formatFileSize(totalConvertedOriginalBytes)} →{" "}
                                        {formatFileSize(totalConvertedBytes)} (
                                        {totalConvertedSavings.percentSaved >= 0
                                            ? `${totalConvertedSavings.percentSaved}% smaller`
                                            : `${Math.abs(totalConvertedSavings.percentSaved)}% larger`}
                                        )
                                    </Text>
                                </div>
                                {results.length > 1 && (
                                    <Button
                                        variant="light"
                                        leftSection={<IconFileZip size={16} />}
                                        onClick={handleDownloadZip}
                                        loading={zipping}
                                    >
                                        Download all (ZIP)
                                    </Button>
                                )}
                            </Group>

                            <Stack gap="sm">
                                {results.map((entry) => {
                                    const savings = computeSizeSavings(
                                        entry.originalSize,
                                        entry.blob.size,
                                    );
                                    return (
                                        <Card key={entry.id} withBorder radius="sm" p="sm">
                                            <Stack gap="xs">
                                                <Group justify="space-between" wrap="wrap">
                                                    <Box style={{ minWidth: 0, flex: 1 }}>
                                                        <Text size="sm" fw={500} truncate="end">
                                                            {entry.fileName}
                                                        </Text>
                                                        <Group gap="xs" mt={2}>
                                                            <Text size="xs" c="dimmed">
                                                                {formatFileSize(entry.originalSize)}{" "}
                                                                → {formatFileSize(entry.blob.size)}
                                                            </Text>
                                                            {entry.duration !== null && (
                                                                <Text size="xs" c="dimmed">
                                                                    ·{" "}
                                                                    {formatAudioDuration(
                                                                        entry.duration,
                                                                    )}
                                                                </Text>
                                                            )}
                                                            <Badge
                                                                size="xs"
                                                                variant="light"
                                                                color={
                                                                    savings.percentSaved > 0
                                                                        ? "teal"
                                                                        : "gray"
                                                                }
                                                            >
                                                                {savings.percentSaved > 0
                                                                    ? `-${savings.percentSaved}%`
                                                                    : savings.percentSaved < 0
                                                                      ? `+${Math.abs(savings.percentSaved)}%`
                                                                      : "0%"}
                                                            </Badge>
                                                        </Group>
                                                    </Box>
                                                    <Button
                                                        size="xs"
                                                        variant="light"
                                                        leftSection={<IconDownload size={14} />}
                                                        onClick={() =>
                                                            downloadBlob(entry.blob, entry.fileName)
                                                        }
                                                    >
                                                        Download
                                                    </Button>
                                                </Group>
                                                <audio
                                                    controls
                                                    src={entry.url}
                                                    style={{ width: "100%", height: 34 }}
                                                />
                                            </Stack>
                                        </Card>
                                    );
                                })}
                            </Stack>
                        </Stack>
                    </Card>
                )}
            </Stack>
        </Container>
    );
}

export default AudioConverter;
