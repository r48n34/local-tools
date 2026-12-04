import { Helmet } from "react-helmet-async";

import {
    Accordion,
    Alert,
    Box,
    Button,
    Container,
    Grid,
    Group,
    Select,
    Text,
    Tooltip,
} from "@mantine/core";
import { useEffect, useRef, useState } from "react";
import {
    IconAlertTriangle,
    IconDownload,
    IconFileZip,
    IconMusic,
    IconReload,
    IconTrash,
    IconUpload,
    IconX,
} from "@tabler/icons-react";
import toast from "react-hot-toast";
import type { FileWithPath } from "@mantine/dropzone";
import AudioCarousel, {
    type AudioCarouselItem,
} from "../../components/tools/AudioExtractor/AudioCarousel";
import DropZoneComp from "../../components/tools/AudioExtractor/DropZoneComp";
import ProgressBar from "../../components/tools/AudioExtractor/ProgressBar";
import TrimAudioModal from "../../components/tools/AudioExtractor/TrimAudioModal";
import type {
    AudioExtractPhase,
    AudioExtractionSuccess,
    AudioFileItem,
    AudioFileStatus,
    AudioFormatId,
    AudioTrimSelection,
} from "../../types/audioExtractor";
import { extractAudio } from "../../utils/audioExtractor";
import {
    AUDIO_FORMATS,
    formatAudioDuration,
    formatFileSize,
    getAudioFormat,
} from "../../utils/audioExtractorUtils";
import { defaultZipName, downloadBlob, toDownloadFileZip } from "../../utils/downloadFile";

const ACCEPTED_TYPES = ["video/*", "audio/*"];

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

const QUALITY_HINTS: Record<AudioFormatId, string> = {
    mp3: "Higher bitrate keeps more detail in the extracted track",
    m4a: "AAC is efficient: good quality at smaller file sizes",
    wav: "",
    ogg: "Vorbis scales from compact files to detailed tracks",
    flac: "Higher compression takes longer but shrinks the file",
};

const STATUS_BADGES: Record<AudioFileStatus, { label: string; color: string }> = {
    queued: { label: "Queued", color: "gray" },
    converting: { label: "Converting", color: "blue" },
    done: { label: "Ready", color: "teal" },
    error: { label: "Failed", color: "red" },
};

function describeFailures(items: AudioFileItem[]): string {
    const shown = items.slice(0, 3).map((item) => `${item.file.name}: ${item.error}`);
    const rest = items.length - shown.length;
    return rest > 0 ? `${shown.join(" · ")} · and ${rest} more` : shown.join(" · ");
}

interface EditableAudio extends AudioExtractionSuccess {
    trim?: AudioTrimSelection;
}

function inputMeta(
    item: AudioFileItem,
    index: number,
    activeIndex: number | null,
    progress: number,
) {
    if (item.status === "converting" && activeIndex === index) {
        return `${formatFileSize(item.file.size)} · extracting ${Math.round(progress * 100)}%`;
    }
    if (item.status === "done" && item.result) {
        const duration =
            item.result.duration > 0 ? ` · ${formatAudioDuration(item.result.duration)}` : "";
        return `${formatFileSize(item.result.blob.size)}${duration}`;
    }
    if (item.status === "error") {
        return `${formatFileSize(item.file.size)} · failed`;
    }
    return `${formatFileSize(item.file.size)} · queued`;
}

function UploadFormComp() {
    const [items, setItems] = useState<AudioFileItem[]>([]);
    const [results, setResults] = useState<EditableAudio[]>([]);
    const [editingIndex, setEditingIndex] = useState<number | null>(null);
    const [formatId, setFormatId] = useState<AudioFormatId>("mp3");
    const [quality, setQuality] = useState(getAudioFormat("mp3").defaultQuality);
    const [phase, setPhase] = useState<AudioExtractPhase | null>(null);
    const [activeIndex, setActiveIndex] = useState<number | null>(null);
    const [fileProgress, setFileProgress] = useState(0);
    const abortRef = useRef<AbortController | null>(null);

    useEffect(
        () => () => {
            abortRef.current?.abort();
        },
        [],
    );

    const format = getAudioFormat(formatId);
    const isLossy = formatId === "mp3" || formatId === "m4a" || formatId === "ogg";
    const busy = phase !== null;
    const inputTotalSize = items.reduce((total, item) => total + item.file.size, 0);
    const outputTotalSize = results.reduce(
        (total, result) => total + (result.trim?.blob.size ?? result.blob.size),
        0,
    );
    const savedBytes = inputTotalSize - outputTotalSize;
    const savingsLabel =
        inputTotalSize > 0 && savedBytes !== 0
            ? savedBytes > 0
                ? `${Math.round((savedBytes / inputTotalSize) * 100)}% smaller`
                : `${Math.round((-savedBytes / inputTotalSize) * 100)}% larger`
            : null;
    const failures = items.filter((item) => item.status === "error");
    const editingResult = editingIndex === null ? null : (results[editingIndex] ?? null);
    const overallProgress =
        activeIndex === null || items.length === 0
            ? 0
            : Math.min(100, ((activeIndex + fileProgress) / items.length) * 100);
    const progressLabel =
        phase === "loading"
            ? "Loading the local audio engine"
            : phase === "preparing"
              ? "Preparing the files"
              : `Extracting ${Math.min((activeIndex ?? 0) + 1, items.length)} of ${items.length} files`;

    function addFiles(dropped: FileWithPath[]): void {
        const additions: AudioFileItem[] = dropped.map((file) => ({
            id: crypto.randomUUID(),
            file,
            status: "queued",
        }));
        setItems((current) => [...current, ...additions]);
    }

    function removeFile(index: number): void {
        const target = items[index];
        if (!target) {
            return;
        }
        setItems((current) => current.filter((item) => item.id !== target.id));
    }

    function clearFiles(): void {
        setItems([]);
    }

    function extractAgain(): void {
        setItems([]);
        setResults([]);
        setEditingIndex(null);
        setActiveIndex(null);
        setFileProgress(0);
    }

    function selectFormat(value: string | null): void {
        if (!value) {
            return;
        }
        const nextFormat = getAudioFormat(value as AudioFormatId);
        setFormatId(nextFormat.id);
        setQuality(nextFormat.defaultQuality);
    }

    function cancelExtraction(): void {
        abortRef.current?.abort();
    }

    async function handleConvert(): Promise<void> {
        if (items.length === 0 || busy) {
            return;
        }

        const controller = new AbortController();
        abortRef.current = controller;
        setResults([]);
        setEditingIndex(null);
        setPhase("loading");
        setActiveIndex(null);
        setFileProgress(0);
        setItems((current) =>
            current.map((item) => ({
                ...item,
                status: "queued",
                result: undefined,
                error: undefined,
            })),
        );

        try {
            const runResults = await extractAudio(
                items.map((item) => item.file),
                formatId,
                quality,
                {
                    onPhase: (nextPhase) => setPhase(nextPhase),
                    onFileStart: (index) => {
                        setActiveIndex(index);
                        setFileProgress(0);
                        setItems((current) =>
                            current.map((item, itemIndex) =>
                                itemIndex === index ? { ...item, status: "converting" } : item,
                            ),
                        );
                    },
                    onProgress: (progress) => setFileProgress(progress),
                    onFileResult: (index, result) => {
                        setItems((current) =>
                            current.map((item, itemIndex) =>
                                itemIndex === index
                                    ? {
                                          ...item,
                                          status: result.status === "done" ? "done" : "error",
                                          result: result.status === "done" ? result : undefined,
                                          error:
                                              result.status === "error"
                                                  ? result.message
                                                  : undefined,
                                      }
                                    : item,
                            ),
                        );
                    },
                },
                controller.signal,
            );

            const successes = runResults.filter(
                (result): result is AudioExtractionSuccess => result.status === "done",
            );

            if (successes.length === 0) {
                toast.error("No audio could be extracted. Please try another file.");
                return;
            }

            setResults(successes);

            if (successes.length < runResults.length) {
                toast.error(
                    `${runResults.length - successes.length} of ${runResults.length} files were skipped`,
                    { duration: 6000 },
                );
            } else {
                toast.success(
                    `Extracted ${successes.length} file${successes.length === 1 ? "" : "s"}`,
                );
            }
        } catch (error) {
            if (
                controller.signal.aborted ||
                (error instanceof DOMException && error.name === "AbortError")
            ) {
                toast("Extraction cancelled");
            } else {
                toast.error(
                    "The local media engine could not finish. Try a smaller file or reload the page.",
                );
            }
            setItems((current) =>
                current.map((item) =>
                    item.status === "done" || item.status === "converting"
                        ? { ...item, status: "queued", result: undefined }
                        : item,
                ),
            );
        } finally {
            abortRef.current = null;
            setPhase(null);
            setActiveIndex(null);
            setFileProgress(0);
        }
    }

    function currentAudio(result: EditableAudio) {
        return result.trim
            ? { blob: result.trim.blob, fileName: result.trim.fileName }
            : { blob: result.blob, fileName: result.fileName };
    }

    function downloadOne(index: number): void {
        const result = results[index];
        if (!result) {
            return;
        }
        const audio = currentAudio(result);
        downloadBlob(audio.blob, audio.fileName);
    }

    async function downloadAll(): Promise<void> {
        for (const result of results) {
            const audio = currentAudio(result);
            downloadBlob(audio.blob, audio.fileName);
            // Give the browser a moment so it does not drop the downloads.
            await new Promise((resolve) => window.setTimeout(resolve, 150));
        }
    }

    async function downloadZip(): Promise<void> {
        if (results.length === 0) {
            return;
        }

        try {
            await toDownloadFileZip(
                results.map((result) => {
                    const audio = currentAudio(result);
                    return { name: audio.fileName, blob: audio.blob };
                }),
                defaultZipName("local-tools-audio"),
            );
            toast.success("ZIP archive downloaded");
        } catch {
            toast.error("Could not create the ZIP file.");
        }
    }

    function openTrim(index: number): void {
        setEditingIndex(index);
    }

    function applyTrim(index: number, selection: AudioTrimSelection): void {
        const result = results[index];
        if (!result) {
            return;
        }

        const fullRange = selection.start <= 0.01 && selection.end >= result.duration - 0.05;
        setResults((current) =>
            current.map((item, itemIndex) =>
                itemIndex === index ? { ...item, trim: fullRange ? undefined : selection } : item,
            ),
        );

        if (fullRange) {
            downloadBlob(result.blob, result.fileName);
            toast.success("Original audio downloaded");
        } else {
            downloadBlob(selection.blob, selection.fileName);
            toast.success("Trimmed audio downloaded");
        }
    }

    const inputCarouselItems: AudioCarouselItem[] = items.map((item, index) => ({
        key: item.id,
        name: item.file.name,
        isVideo: item.file.type.startsWith("video/"),
        meta: inputMeta(item, index, activeIndex, fileProgress),
        badge: STATUS_BADGES[item.status],
        error: item.error ?? null,
        progress: item.status === "converting" && activeIndex === index ? fileProgress * 100 : null,
    }));

    const resultCarouselItems: AudioCarouselItem[] = results.map((result, index) => {
        const audio = currentAudio(result);
        const currentDuration = result.trim
            ? Math.max(0, result.trim.end - result.trim.start)
            : result.duration;

        return {
            key: `${index}-${result.fileName}`,
            name: result.fileName,
            meta:
                currentDuration > 0
                    ? `${formatAudioDuration(currentDuration)} · ${formatFileSize(audio.blob.size)}`
                    : formatFileSize(audio.blob.size),
            badge: result.trim ? { label: "Trimmed", color: "grape" } : undefined,
        };
    });

    const failuresAlert =
        failures.length > 0 ? (
            <Alert
                color="yellow"
                variant="light"
                icon={<IconAlertTriangle />}
                title={`${failures.length} file${failures.length === 1 ? "" : "s"} skipped`}
                mb={16}
            >
                <Text size="sm">{describeFailures(failures)}</Text>
            </Alert>
        ) : null;

    return (
        <>
            <Helmet>
                <title>Audio Extractor | Local Tools</title>
            </Helmet>

            <Container size={"lg"}>
                <Text ta={"center"} fz={38} fw={300} mb={32} mt={12}>
                    <IconMusic size={30} /> Audio Extractor
                </Text>

                <Text ta={"center"} fz={22} fw={300} mt={-34} c="dimmed">
                    Extract audio in local run time, no server upload require
                </Text>

                <Box mx="auto" mt={32}>
                    {busy && (
                        <Box mb={20}>
                            <ProgressBar progressNumber={overallProgress} label={progressLabel} />
                            <Group justify="flex-end">
                                <Button
                                    size="xs"
                                    variant="subtle"
                                    color="red"
                                    leftSection={<IconX size={14} />}
                                    onClick={cancelExtraction}
                                >
                                    Cancel
                                </Button>
                            </Group>
                        </Box>
                    )}

                    {results.length <= 0 ? (
                        <Box pos="relative">
                            <DropZoneComp
                                setFilesCb={addFiles}
                                acceptedTypesList={ACCEPTED_TYPES}
                                disabled={busy}
                            />

                            <Accordion defaultValue="Setting" mt={12}>
                                <Accordion.Item key="Setting" value="Setting">
                                    <Accordion.Control>Basic setting</Accordion.Control>

                                    <Accordion.Panel>
                                        <Grid>
                                            <Grid.Col span={{ base: 12, md: 6, lg: 4 }}>
                                                <Select
                                                    label="Output format"
                                                    description="Select your output audio format"
                                                    data={FORMAT_OPTIONS}
                                                    value={formatId}
                                                    allowDeselect={false}
                                                    onChange={selectFormat}
                                                />
                                            </Grid.Col>

                                            {format.qualities.length > 0 ? (
                                                <Grid.Col span={{ base: 12, md: 6, lg: 4 }}>
                                                    <Select
                                                        label={format.qualityLabel}
                                                        description={QUALITY_HINTS[formatId]}
                                                        data={format.qualities}
                                                        value={quality}
                                                        allowDeselect={false}
                                                        onChange={(value) =>
                                                            value !== null && setQuality(value)
                                                        }
                                                    />
                                                </Grid.Col>
                                            ) : (
                                                <Grid.Col span={{ base: 12, md: 6, lg: 4 }}>
                                                    <Text fw={500} fz={14}>
                                                        Quality
                                                    </Text>
                                                    <Text c="dimmed" fz={12}>
                                                        Lossless 16-bit PCM at the source sample
                                                        rate
                                                    </Text>
                                                </Grid.Col>
                                            )}

                                            <Grid.Col span={{ base: 12, md: 6, lg: 4 }}>
                                                <Text fw={500} fz={14}>
                                                    Output audio
                                                </Text>
                                                <Text c="dimmed" fz={12}>
                                                    {isLossy
                                                        ? "Stereo, 48 kHz"
                                                        : "Source channel layout"}
                                                </Text>
                                                <Text c="dimmed" fz={12} mt={6}>
                                                    The first audio track of each file is extracted
                                                </Text>
                                            </Grid.Col>
                                        </Grid>

                                        <Text c="dimmed" fz={12} mt={12}>
                                            MP3, M4A and OGG are resampled to 48 kHz stereo. WAV and
                                            FLAC keep the source layout. Everything runs in your
                                            browser, files never leave this device.
                                        </Text>
                                    </Accordion.Panel>
                                </Accordion.Item>
                            </Accordion>

                            {items.length >= 1 && (
                                <Box mt={24}>
                                    <AudioCarousel
                                        items={inputCarouselItems}
                                        deleteCb={busy ? undefined : removeFile}
                                    />

                                    <Text ta="right" mt={24} fz={18} fw={500} c="dimmed">
                                        Uploaded total: {items.length} file
                                        {items.length === 1 ? "" : "s"} (
                                        {formatFileSize(inputTotalSize)})
                                    </Text>
                                </Box>
                            )}

                            {failuresAlert}

                            <Group justify="space-between" mb={16} mt={22}>
                                <Button
                                    disabled={items.length <= 0 || busy}
                                    leftSection={<IconTrash />}
                                    variant="light"
                                    color="red"
                                    onClick={clearFiles}
                                >
                                    Remove all files
                                </Button>
                                <Button
                                    disabled={items.length <= 0}
                                    leftSection={<IconUpload />}
                                    variant="light"
                                    onClick={handleConvert}
                                    loading={busy}
                                >
                                    Extract all audio
                                </Button>
                            </Group>
                        </Box>
                    ) : (
                        <Box mx="auto" mt={32}>
                            <Text ta={"center"} fz={38} fw={300} mb={8} mt={12}>
                                Result audio
                            </Text>

                            <Text ta="center" c="dimmed" mb={24}>
                                {results.length} file{results.length === 1 ? "" : "s"} ·{" "}
                                {formatFileSize(outputTotalSize)}
                                {inputTotalSize > 0 && (
                                    <>
                                        {" "}
                                        (from {formatFileSize(inputTotalSize)}
                                        {savingsLabel ? `, ${savingsLabel}` : ""})
                                    </>
                                )}
                            </Text>

                            {failuresAlert}

                            <AudioCarousel
                                items={resultCarouselItems}
                                showsDownload
                                showsEdit
                                editCb={openTrim}
                                downloadCb={downloadOne}
                            />

                            <Group justify="space-between" mb={16} mt={22}>
                                <Button
                                    leftSection={<IconReload />}
                                    variant="light"
                                    color="green"
                                    onClick={extractAgain}
                                >
                                    Extract again
                                </Button>

                                <Group>
                                    <Tooltip
                                        label={"Please allow multiple downloads in your browser"}
                                    >
                                        <Button
                                            leftSection={<IconDownload />}
                                            variant="light"
                                            onClick={downloadAll}
                                        >
                                            Download all
                                        </Button>
                                    </Tooltip>

                                    <Button
                                        leftSection={<IconFileZip />}
                                        variant="light"
                                        onClick={downloadZip}
                                    >
                                        Download all with ZIP
                                    </Button>
                                </Group>
                            </Group>
                        </Box>
                    )}
                </Box>
            </Container>

            <TrimAudioModal
                opened={editingIndex !== null}
                result={editingResult}
                trim={editingResult?.trim}
                onClose={() => setEditingIndex(null)}
                onApply={(selection) => {
                    if (editingIndex !== null) {
                        applyTrim(editingIndex, selection);
                    }
                }}
            />
        </>
    );
}

export default UploadFormComp;
