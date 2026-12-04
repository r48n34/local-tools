import type { FileWithPath } from "@mantine/dropzone";
import {
    Accordion,
    Badge,
    Box,
    Button,
    Container,
    Group,
    SimpleGrid,
    Stack,
    Text,
    ThemeIcon,
} from "@mantine/core";
import {
    IconAlertTriangle,
    IconCheck,
    IconFileZip,
    IconPalette,
    IconPhoto,
    IconShieldCheck,
    IconTrash,
    IconX,
} from "@tabler/icons-react";
import { useEffect, useRef, useState } from "react";
import { Helmet } from "react-helmet-async";
import toast from "react-hot-toast";

import DropZoneComp from "../../components/tools/image/DropZoneComp";
import ProgressBar from "../../components/tools/image/ProgressBar";
import MetadataFileCard from "../../components/tools/ImageMetadata/MetadataFileCard";
import type { MetadataItem } from "../../types/imageMetadata";
import { toDownloadFileZip } from "../../utils/downloadFile";
import {
    createImagePreview,
    createTaskPool,
    formatFileSize,
    toErrorMessage,
} from "../../utils/imageCore";
import type { TaskPool } from "../../utils/imageCore";
import {
    hasRemovableMetadata,
    isCleanableFormat,
    readImageMetadata,
    stripImageMetadata,
} from "../../utils/imageMetadata";

const ACCEPTED_TYPES = ["image/jpeg", "image/png", "image/webp"];

type CleaningNote = {
    icon: typeof IconShieldCheck;
    title: string;
    text: string;
};

const CLEANING_NOTES: CleaningNote[] = [
    {
        icon: IconShieldCheck,
        title: "Nothing is uploaded",
        text: "Every check runs in this tab.",
    },
    {
        icon: IconPhoto,
        title: "PNG stays lossless",
        text: "JPEG and WebP re-encode at 95%.",
    },
    {
        icon: IconPalette,
        title: "Profiles are dropped",
        text: "Color shifts are possible.",
    },
];

/** The UI keeps a decoded thumbnail next to the metadata report. */
interface MetadataEntry extends MetadataItem {
    previewUrl?: string;
}

function isCleanableItem(item: MetadataItem): boolean {
    return Boolean(
        item.report &&
        item.status === "ready" &&
        isCleanableFormat(item.report.format) &&
        !item.report.animated &&
        hasRemovableMetadata(item.report),
    );
}

function RemoveImageMetadata() {
    const [items, setItems] = useState<MetadataEntry[]>([]);
    const [running, setRunning] = useState(false);
    const [progress, setProgress] = useState<{ completed: number; total: number } | null>(null);

    const mountedRef = useRef(true);
    const runIdRef = useRef(0);
    const cancelRef = useRef(false);
    const analysisPoolRef = useRef<TaskPool | null>(null);
    const previewPoolRef = useRef<TaskPool | null>(null);
    const previewUrlsRef = useRef(new Map<string, string>());
    const aliveIdsRef = useRef(new Set<string>());
    if (!analysisPoolRef.current) {
        // Reading metadata is cheap, but a big drop should not decode ten files at once.
        analysisPoolRef.current = createTaskPool(2);
    }
    if (!previewPoolRef.current) {
        // Thumbnails decode two at a time so memory stays flat for large drops.
        previewPoolRef.current = createTaskPool(2);
    }

    useEffect(() => {
        mountedRef.current = true;

        return () => {
            mountedRef.current = false;
            runIdRef.current += 1;
            cancelRef.current = true;
            for (const url of previewUrlsRef.current.values()) {
                URL.revokeObjectURL(url);
            }
            previewUrlsRef.current.clear();
        };
    }, []);

    function updateItem(id: string, patch: Partial<MetadataEntry>): void {
        setItems((current) =>
            current.map((item) => (item.id === id ? { ...item, ...patch } : item)),
        );
    }

    function attachPreview(id: string, file: File): void {
        const pool = previewPoolRef.current;
        if (!pool) {
            return;
        }

        void pool(() => createImagePreview(file))
            .then((previewBlob) => {
                if (!mountedRef.current || !aliveIdsRef.current.has(id)) {
                    return;
                }
                const url = URL.createObjectURL(previewBlob);
                previewUrlsRef.current.set(id, url);
                updateItem(id, { previewUrl: url });
            })
            .catch(() => {
                // A thumbnail is nice to have; the metadata report still renders without it.
            });
    }

    function addFiles(dropped: FileWithPath[]): void {
        const additions: MetadataEntry[] = dropped.map((file) => ({
            id: crypto.randomUUID(),
            file,
            status: "analyzing",
        }));

        for (const addition of additions) {
            aliveIdsRef.current.add(addition.id);
        }
        setItems((current) => [...current, ...additions]);

        for (const addition of additions) {
            attachPreview(addition.id, addition.file);

            const pool = analysisPoolRef.current;
            if (!pool) {
                continue;
            }

            void pool(() => readImageMetadata(addition.file))
                .then((report) => {
                    if (mountedRef.current) {
                        updateItem(addition.id, { status: "ready", report, error: undefined });
                    }
                })
                .catch((error: unknown) => {
                    if (mountedRef.current) {
                        updateItem(addition.id, {
                            status: "error",
                            error: toErrorMessage(error, "This file could not be inspected."),
                        });
                    }
                });
        }
    }

    function releasePreview(id: string): void {
        aliveIdsRef.current.delete(id);
        const url = previewUrlsRef.current.get(id);
        if (url) {
            URL.revokeObjectURL(url);
            previewUrlsRef.current.delete(id);
        }
    }

    function removeItem(id: string): void {
        releasePreview(id);
        setItems((current) => current.filter((item) => item.id !== id));
    }

    async function cleanItem(id: string): Promise<void> {
        const target = items.find((item) => item.id === id);
        if (!target?.report || target.status !== "ready") {
            return;
        }

        updateItem(id, { status: "cleaning", error: undefined });
        try {
            const stripped = await stripImageMetadata(target.file, target.report);
            if (!mountedRef.current) {
                return;
            }
            updateItem(id, { status: "cleaned", stripped, error: undefined });
            toast.success("Metadata removed");
        } catch (error) {
            if (!mountedRef.current) {
                return;
            }
            updateItem(id, { status: "ready", error: toErrorMessage(error) });
            toast.error(toErrorMessage(error));
        }
    }

    async function cleanAll(): Promise<void> {
        const queue = items.filter(isCleanableItem);
        if (queue.length === 0) {
            return;
        }

        const runId = runIdRef.current + 1;
        runIdRef.current = runId;
        cancelRef.current = false;
        setRunning(true);
        setProgress({ completed: 0, total: queue.length });

        let completed = 0;
        for (const item of queue) {
            if (cancelRef.current || !mountedRef.current || runIdRef.current !== runId) {
                break;
            }

            const report = item.report;
            if (!report) {
                continue;
            }

            updateItem(item.id, { status: "cleaning", error: undefined });
            try {
                const stripped = await stripImageMetadata(item.file, report);
                if (runIdRef.current !== runId || !mountedRef.current) {
                    break;
                }
                updateItem(item.id, { status: "cleaned", stripped, error: undefined });
            } catch (error) {
                updateItem(item.id, { status: "ready", error: toErrorMessage(error) });
            }

            completed += 1;
            setProgress({ completed, total: queue.length });
        }

        if (!mountedRef.current || runIdRef.current !== runId) {
            return;
        }

        setRunning(false);
        setProgress(null);

        if (completed === queue.length) {
            toast.success(`Cleaned ${completed} image${completed === 1 ? "" : "s"}`);
        } else {
            toast("Cleaning stopped", { icon: "⚠️" });
        }
    }

    function cancelCleaning(): void {
        cancelRef.current = true;
        runIdRef.current += 1;
        setRunning(false);
        setProgress(null);
        setItems((current) =>
            current.map((item) =>
                item.status === "cleaning" ? { ...item, status: "ready" } : item,
            ),
        );
        toast("Cleaning cancelled");
    }

    async function downloadZip(): Promise<void> {
        const entries = items
            .filter((item) => item.stripped)
            .map((item) => ({
                name: item.stripped!.fileName,
                blob: item.stripped!.blob,
            }));

        if (entries.length === 0) {
            return;
        }

        try {
            await toDownloadFileZip(entries, "clean-images.zip");
            toast.success("ZIP archive downloaded");
        } catch (error) {
            toast.error(toErrorMessage(error, "The ZIP archive could not be created."));
        }
    }

    function clearAll(): void {
        cancelRef.current = true;
        runIdRef.current += 1;
        for (const url of previewUrlsRef.current.values()) {
            URL.revokeObjectURL(url);
        }
        previewUrlsRef.current.clear();
        aliveIdsRef.current.clear();
        setItems([]);
        setRunning(false);
        setProgress(null);
    }

    const cleanableCount = items.filter(isCleanableItem).length;
    const cleanedCount = items.filter((item) => item.stripped).length;
    const exposedCount = items.filter(
        (item) => item.report && hasRemovableMetadata(item.report),
    ).length;
    const totalSize = items.reduce((total, item) => total + item.file.size, 0);

    return (
        <>
            <Helmet>
                <title>Remove Image Metadata | Local Tools</title>
            </Helmet>

            <Container size="lg">
                <Text ta="center" fz={38} fw={300} mb={32} mt={12}>
                    <IconShieldCheck size={30} /> Remove Image Metadata
                </Text>

                <Text ta="center" fz={22} fw={300} mt={-34} c="dimmed">
                    See and strip EXIF, GPS, and hidden metadata before sharing — files never leave
                    this device
                </Text>

                <Box mx="auto" mt={32}>
                    {progress && (
                        <Box mb={20}>
                            <ProgressBar
                                progressNumber={
                                    (progress.completed / Math.max(1, progress.total)) * 100
                                }
                                label={`Cleaning ${progress.completed} of ${progress.total} images`}
                            />
                            <Group justify="flex-end">
                                <Button
                                    size="xs"
                                    variant="subtle"
                                    color="red"
                                    leftSection={<IconX size={14} />}
                                    onClick={cancelCleaning}
                                >
                                    Cancel
                                </Button>
                            </Group>
                        </Box>
                    )}

                    <DropZoneComp
                        setFilesCb={addFiles}
                        acceptedTypesList={ACCEPTED_TYPES}
                        acceptedLabel="jpeg, png, webp"
                        hint="Nothing is uploaded. Metadata is inspected in this browser."
                        disabled={running}
                    />

                    <Accordion defaultValue="how" mt={12}>
                        <Accordion.Item value="how">
                            <Accordion.Control>How cleaning works</Accordion.Control>

                            <Accordion.Panel>
                                <Stack gap="md">
                                    <Text fz="sm">
                                        Cleaning rebuilds each photo from its pixels in this
                                        browser, so the hidden blocks are left behind: EXIF and GPS,
                                        XMP, IPTC, comments, and embedded thumbnails.
                                    </Text>

                                    <SimpleGrid cols={{ base: 1, sm: 3 }} spacing="md">
                                        {CLEANING_NOTES.map((note) => {
                                            const NoteIcon = note.icon;
                                            return (
                                                <Group
                                                    key={note.title}
                                                    gap="sm"
                                                    align="flex-start"
                                                    wrap="nowrap"
                                                >
                                                    <ThemeIcon
                                                        size={36}
                                                        radius="md"
                                                        variant="light"
                                                        color="blue"
                                                        aria-hidden
                                                    >
                                                        <NoteIcon size={18} stroke={1.5} />
                                                    </ThemeIcon>
                                                    <Box>
                                                        <Text fz="sm" fw={500}>
                                                            {note.title}
                                                        </Text>
                                                        <Text fz="xs" c="dimmed">
                                                            {note.text}
                                                        </Text>
                                                    </Box>
                                                </Group>
                                            );
                                        })}
                                    </SimpleGrid>
                                </Stack>
                            </Accordion.Panel>
                        </Accordion.Item>
                    </Accordion>

                    {items.length === 0 ? (
                        <Text ta="center" c="dimmed" mt={48} mb={32}>
                            Drop photos above to see what they reveal — GPS position, camera model,
                            dates, comments, and more.
                        </Text>
                    ) : (
                        <Box mt={24}>
                            <Group gap="xs" wrap="wrap">
                                <Badge variant="light" color="gray" size="md">
                                    {items.length} file{items.length === 1 ? "" : "s"}
                                </Badge>

                                {exposedCount > 0 && (
                                    <Badge
                                        variant="light"
                                        color="red"
                                        size="md"
                                        leftSection={<IconAlertTriangle size={12} />}
                                    >
                                        {exposedCount} expose metadata
                                    </Badge>
                                )}

                                {cleanedCount > 0 && (
                                    <Badge
                                        variant="light"
                                        color="green"
                                        size="md"
                                        leftSection={<IconCheck size={12} />}
                                    >
                                        {cleanedCount} cleaned
                                    </Badge>
                                )}
                            </Group>

                            <Stack gap="md" mt={12}>
                                {items.map((item) => (
                                    <MetadataFileCard
                                        key={item.id}
                                        item={item}
                                        previewUrl={item.previewUrl}
                                        disabled={running}
                                        onClean={() => {
                                            void cleanItem(item.id);
                                        }}
                                        onRemove={() => removeItem(item.id)}
                                    />
                                ))}
                            </Stack>

                            <Text ta="right" mt={24} fz={18} fw={500} c="dimmed">
                                Selected total: {items.length} file
                                {items.length === 1 ? "" : "s"} ({formatFileSize(totalSize)})
                            </Text>

                            <Group justify="space-between" mb={16} mt={22}>
                                <Button
                                    variant="light"
                                    color="red"
                                    leftSection={<IconTrash />}
                                    disabled={running}
                                    onClick={clearAll}
                                >
                                    Remove all files
                                </Button>

                                <Group>
                                    <Button
                                        variant="light"
                                        leftSection={<IconFileZip />}
                                        disabled={cleanedCount === 0 || running}
                                        onClick={() => void downloadZip()}
                                    >
                                        Download ZIP ({cleanedCount})
                                    </Button>

                                    <Button
                                        leftSection={<IconShieldCheck />}
                                        disabled={cleanableCount === 0 || running}
                                        loading={running}
                                        onClick={() => void cleanAll()}
                                    >
                                        Clean all ({cleanableCount})
                                    </Button>
                                </Group>
                            </Group>
                        </Box>
                    )}
                </Box>
            </Container>
        </>
    );
}

export default RemoveImageMetadata;
