import type { FileWithPath } from "@mantine/dropzone";
import {
    ActionIcon,
    Alert,
    Box,
    Button,
    Card,
    ColorInput,
    Container,
    Grid,
    Group,
    Select,
    SimpleGrid,
    Slider,
    Stack,
    Switch,
    Text,
    Textarea,
    Tooltip,
} from "@mantine/core";
import {
    IconAlertTriangle,
    IconDownload,
    IconFileZip,
    IconPhotoEdit,
    IconReload,
    IconTrash,
    IconUpload,
    IconX,
} from "@tabler/icons-react";
import { useEffect, useRef, useState } from "react";
import { Helmet } from "react-helmet-async";
import toast from "react-hot-toast";

import DropZoneComp from "../../components/tools/image/DropZoneComp";
import DisplayCarousel from "../../components/tools/image/DisplayCarousel";
import ProgressBar from "../../components/tools/image/ProgressBar";
import WatermarkPreview from "../../components/tools/ImageWatermark/WatermarkPreview";
import type {
    WatermarkedImage,
    WatermarkFailure,
    WatermarkPosition,
    WatermarkSettings,
} from "../../types/imageWatermark";
import { downloadBlob, toDownloadFileZip } from "../../utils/downloadFile";
import { formatFileSize, toErrorMessage } from "../../utils/imageCore";
import { watermarkImages } from "../../utils/imageWatermark";

interface InputImage {
    id: string;
    file: File;
}

interface OutputImage extends WatermarkedImage {
    previewUrl: string;
    fileUrl: string;
}

const ACCEPTED_TYPES = ["image/jpeg", "image/png", "image/webp"];

const FONT_OPTIONS = [
    { value: "system-ui", label: "System UI" },
    { value: "Arial", label: "Arial" },
    { value: "Georgia", label: "Georgia" },
    { value: "Times New Roman", label: "Times New Roman" },
    { value: "Courier New", label: "Courier New" },
    { value: "cursive", label: "Cursive" },
];

const POSITION_OPTIONS: Array<{
    value: Exclude<WatermarkPosition, "tile">;
    label: string;
    short: string;
}> = [
    { value: "top-left", label: "Top left", short: "TL" },
    { value: "top-center", label: "Top center", short: "TC" },
    { value: "top-right", label: "Top right", short: "TR" },
    { value: "center-left", label: "Center left", short: "CL" },
    { value: "center", label: "Center", short: "C" },
    { value: "center-right", label: "Center right", short: "CR" },
    { value: "bottom-left", label: "Bottom left", short: "BL" },
    { value: "bottom-center", label: "Bottom center", short: "BC" },
    { value: "bottom-right", label: "Bottom right", short: "BR" },
];

const DEFAULT_SETTINGS: WatermarkSettings = {
    text: "© Your Name",
    fontFamily: "system-ui",
    fontSizePct: 6,
    color: "#ffffff",
    opacity: 70,
    rotation: 0,
    position: "bottom-right",
    tileSpacingPct: 35,
    outline: true,
    shadow: true,
    format: "jpeg",
    quality: 90,
};

function releaseOutputUrls(output: OutputImage): void {
    URL.revokeObjectURL(output.previewUrl);
    URL.revokeObjectURL(output.fileUrl);
}

function describeFailures(failures: WatermarkFailure[]): string {
    const shown = failures.slice(0, 3).map((failure) => `${failure.fileName}: ${failure.message}`);
    const rest = failures.length - shown.length;
    return rest > 0 ? `${shown.join(" · ")} · and ${rest} more` : shown.join(" · ");
}

function PositionPicker({
    value,
    onChange,
}: {
    value: WatermarkPosition;
    onChange: (value: WatermarkPosition) => void;
}) {
    return (
        <Stack gap={6}>
            <SimpleGrid cols={3} spacing={4}>
                {POSITION_OPTIONS.map((option) => (
                    <Button
                        key={option.value}
                        size="compact-xs"
                        variant={value === option.value ? "filled" : "light"}
                        aria-label={option.label}
                        aria-pressed={value === option.value}
                        onClick={() => onChange(option.value)}
                    >
                        {option.short}
                    </Button>
                ))}
            </SimpleGrid>

            <Button
                size="compact-xs"
                variant={value === "tile" ? "filled" : "light"}
                aria-pressed={value === "tile"}
                onClick={() => onChange("tile")}
            >
                Tile across image
            </Button>
        </Stack>
    );
}

function WatermarkImage() {
    const [images, setImages] = useState<InputImage[]>([]);
    const [outputs, setOutputs] = useState<OutputImage[]>([]);
    const [settings, setSettings] = useState<WatermarkSettings>(DEFAULT_SETTINGS);
    const [progress, setProgress] = useState<{ completed: number; total: number } | null>(null);
    const [failures, setFailures] = useState<WatermarkFailure[]>([]);

    const abortRef = useRef<AbortController | null>(null);
    const runIdRef = useRef(0);
    const mountedRef = useRef(true);
    const outputsRef = useRef<OutputImage[]>([]);

    const isRunning = progress !== null;
    const canApply = images.length > 0 && settings.text.trim().length > 0 && !isRunning;

    useEffect(() => {
        mountedRef.current = true;

        return () => {
            mountedRef.current = false;
            abortRef.current?.abort();
            outputsRef.current.forEach(releaseOutputUrls);
        };
    }, []);

    function addFiles(dropped: FileWithPath[]): void {
        setImages((current) => [
            ...current,
            ...dropped.map((file) => ({ id: crypto.randomUUID(), file })),
        ]);
    }

    function removeFile(id: string): void {
        setImages((current) => current.filter((image) => image.id !== id));
    }

    function clearImages(): void {
        setImages([]);
    }

    function updateSettings(patch: Partial<WatermarkSettings>): void {
        setSettings((current) => ({ ...current, ...patch }));
    }

    function cancelWatermarking(): void {
        runIdRef.current += 1;
        abortRef.current?.abort();
        abortRef.current = null;
        setProgress(null);
        toast("Watermarking cancelled");
    }

    async function applyToAll(): Promise<void> {
        if (!canApply) {
            return;
        }

        const runId = runIdRef.current + 1;
        runIdRef.current = runId;
        const controller = new AbortController();
        abortRef.current = controller;

        setFailures([]);
        setProgress({ completed: 0, total: images.length });

        try {
            const result = await watermarkImages(
                images.map((image) => image.file),
                settings,
                {
                    signal: controller.signal,
                    onProgress: (completed, total) => {
                        if (runIdRef.current !== runId) {
                            return;
                        }
                        setProgress({ completed, total });
                    },
                },
            );

            if (runIdRef.current !== runId || result.aborted) {
                return;
            }

            if (result.images.length === 0) {
                setFailures(result.failures);
                toast.error("No image could be watermarked. Please try another file.");
                return;
            }

            const nextOutputs: OutputImage[] = result.images.map((image) => ({
                ...image,
                previewUrl: URL.createObjectURL(image.previewBlob),
                fileUrl: URL.createObjectURL(image.blob),
            }));

            outputsRef.current.forEach(releaseOutputUrls);
            outputsRef.current = nextOutputs;
            setOutputs(nextOutputs);
            setFailures(result.failures);

            if (result.failures.length > 0) {
                toast.error(`${result.failures.length} of ${images.length} images were skipped`, {
                    duration: 6000,
                });
            } else {
                toast.success(
                    `Watermarked ${result.images.length} image${result.images.length === 1 ? "" : "s"}`,
                );
            }
        } catch (error) {
            toast.error(toErrorMessage(error, "The watermark could not be applied."));
        } finally {
            if (runIdRef.current === runId) {
                abortRef.current = null;
                setProgress(null);
            }
        }
    }

    function watermarkAgain(): void {
        outputs.forEach(releaseOutputUrls);
        outputsRef.current = [];
        setOutputs([]);
        setFailures([]);
    }

    function downloadOne(index: number): void {
        const output = outputs[index];
        if (output) {
            downloadBlob(output.blob, output.fileName);
        }
    }

    async function downloadAll(): Promise<void> {
        for (const output of outputs) {
            downloadBlob(output.blob, output.fileName);
            await new Promise((resolve) => window.setTimeout(resolve, 150));
        }
    }

    async function downloadZip(): Promise<void> {
        if (outputs.length === 0) {
            return;
        }

        try {
            await toDownloadFileZip(
                outputs.map((output) => ({ name: output.fileName, blob: output.blob })),
            );
            toast.success("ZIP archive downloaded");
        } catch (error) {
            toast.error(toErrorMessage(error, "The ZIP archive could not be created."));
        }
    }

    const failuresAlert =
        failures.length > 0 ? (
            <Alert
                color="yellow"
                variant="light"
                icon={<IconAlertTriangle />}
                title={`${failures.length} image${failures.length === 1 ? "" : "s"} skipped`}
                mb={16}
            >
                <Text size="sm">{describeFailures(failures)}</Text>
            </Alert>
        ) : null;

    return (
        <>
            <Helmet>
                <title>Watermark Images | Local Tools</title>
            </Helmet>

            <Container size="lg">
                <Text ta="center" fz={38} fw={300} mb={32} mt={12}>
                    <IconPhotoEdit size={30} /> Watermark Images
                </Text>

                <Text ta="center" fz={22} fw={300} mt={-34} c="dimmed">
                    Add a text watermark to one image or a whole batch, locally
                </Text>

                <Box mx="auto" mt={32}>
                    {progress && (
                        <Box mb={20}>
                            <ProgressBar
                                progressNumber={
                                    (progress.completed / Math.max(1, progress.total)) * 100
                                }
                                label={`Watermarking ${progress.completed} of ${progress.total} images`}
                            />
                            <Group justify="flex-end">
                                <Button
                                    size="xs"
                                    variant="subtle"
                                    color="red"
                                    leftSection={<IconX size={14} />}
                                    onClick={cancelWatermarking}
                                >
                                    Cancel
                                </Button>
                            </Group>
                        </Box>
                    )}

                    {outputs.length === 0 && (
                        <>
                            <DropZoneComp
                                setFilesCb={addFiles}
                                acceptedTypesList={ACCEPTED_TYPES}
                                acceptedLabel="jpeg, png, webp"
                                hint="Animated images are flattened by the canvas; export a still frame for animations."
                                disabled={isRunning}
                            />

                            {images.length === 0 ? (
                                <Text ta="center" c="dimmed" mt={48} mb={32}>
                                    Drop photos above to preview the watermark before applying it.
                                </Text>
                            ) : (
                                <Grid mt="md" gap="md">
                                    <Grid.Col span={{ base: 12, md: 5, lg: 4 }}>
                                        <Card withBorder radius="md" padding="md">
                                            <Stack>
                                                <Textarea
                                                    label="Watermark text"
                                                    description="Line breaks create multiple lines"
                                                    value={settings.text}
                                                    onChange={(event) =>
                                                        updateSettings({
                                                            text: event.currentTarget.value,
                                                        })
                                                    }
                                                    minRows={2}
                                                    maxRows={4}
                                                    autosize
                                                />

                                                <Select
                                                    label="Font"
                                                    data={FONT_OPTIONS}
                                                    value={settings.fontFamily}
                                                    allowDeselect={false}
                                                    onChange={(value) =>
                                                        updateSettings({
                                                            fontFamily: value || "system-ui",
                                                        })
                                                    }
                                                />

                                                <ColorInput
                                                    label="Color"
                                                    format="hex"
                                                    value={settings.color}
                                                    onChange={(value) =>
                                                        updateSettings({ color: value })
                                                    }
                                                />

                                                <Box>
                                                    <Text fw={500} fz={14}>
                                                        Size — {settings.fontSizePct}% of the short
                                                        side
                                                    </Text>
                                                    <Slider
                                                        mt={6}
                                                        value={settings.fontSizePct}
                                                        onChange={(value) =>
                                                            updateSettings({ fontSizePct: value })
                                                        }
                                                        min={1}
                                                        max={30}
                                                        step={1}
                                                    />
                                                </Box>

                                                <Box>
                                                    <Text fw={500} fz={14}>
                                                        Opacity — {settings.opacity}%
                                                    </Text>
                                                    <Slider
                                                        mt={6}
                                                        value={settings.opacity}
                                                        onChange={(value) =>
                                                            updateSettings({ opacity: value })
                                                        }
                                                        min={0}
                                                        max={100}
                                                        step={1}
                                                    />
                                                </Box>

                                                <Box>
                                                    <Text fw={500} fz={14}>
                                                        Rotation — {settings.rotation}°
                                                    </Text>
                                                    <Slider
                                                        mt={6}
                                                        value={settings.rotation}
                                                        onChange={(value) =>
                                                            updateSettings({ rotation: value })
                                                        }
                                                        min={-90}
                                                        max={90}
                                                        step={1}
                                                    />
                                                </Box>

                                                <Box>
                                                    <Text fw={500} fz={14} mb={6}>
                                                        Position
                                                    </Text>
                                                    <PositionPicker
                                                        value={settings.position}
                                                        onChange={(value) =>
                                                            updateSettings({ position: value })
                                                        }
                                                    />
                                                </Box>

                                                {settings.position === "tile" && (
                                                    <Box>
                                                        <Text fw={500} fz={14}>
                                                            Tile spacing — {settings.tileSpacingPct}
                                                            %
                                                        </Text>
                                                        <Slider
                                                            mt={6}
                                                            value={settings.tileSpacingPct}
                                                            onChange={(value) =>
                                                                updateSettings({
                                                                    tileSpacingPct: value,
                                                                })
                                                            }
                                                            min={5}
                                                            max={100}
                                                            step={1}
                                                        />
                                                    </Box>
                                                )}

                                                <Group grow>
                                                    <Switch
                                                        label="Outline"
                                                        checked={settings.outline}
                                                        onChange={(event) =>
                                                            updateSettings({
                                                                outline:
                                                                    event.currentTarget.checked,
                                                            })
                                                        }
                                                    />
                                                    <Switch
                                                        label="Shadow"
                                                        checked={settings.shadow}
                                                        onChange={(event) =>
                                                            updateSettings({
                                                                shadow: event.currentTarget.checked,
                                                            })
                                                        }
                                                    />
                                                </Group>

                                                <Select
                                                    label="Output format"
                                                    data={[
                                                        {
                                                            value: "jpeg",
                                                            label: "JPEG — photos, small files",
                                                        },
                                                        {
                                                            value: "webp",
                                                            label: "WebP — smallest files",
                                                        },
                                                        {
                                                            value: "png",
                                                            label: "PNG — lossless",
                                                        },
                                                    ]}
                                                    value={settings.format}
                                                    allowDeselect={false}
                                                    onChange={(value) =>
                                                        updateSettings({
                                                            format:
                                                                (value as WatermarkSettings["format"]) ||
                                                                "jpeg",
                                                        })
                                                    }
                                                />

                                                {settings.format !== "png" && (
                                                    <Box>
                                                        <Text fw={500} fz={14}>
                                                            Quality — {settings.quality}
                                                        </Text>
                                                        <Slider
                                                            mt={6}
                                                            value={settings.quality}
                                                            onChange={(value) =>
                                                                updateSettings({ quality: value })
                                                            }
                                                            min={1}
                                                            max={100}
                                                            step={1}
                                                        />
                                                    </Box>
                                                )}
                                            </Stack>
                                        </Card>
                                    </Grid.Col>

                                    <Grid.Col span={{ base: 12, md: 7, lg: 8 }}>
                                        <Card withBorder radius="md" padding="md">
                                            <Group justify="space-between" mb="sm">
                                                <div style={{ minWidth: 0 }}>
                                                    <Text fw={500} fz="sm" truncate>
                                                        Preview
                                                    </Text>
                                                    <Text fz="xs" c="dimmed" truncate>
                                                        {images[0]?.file.name}
                                                    </Text>
                                                </div>
                                                <Text fz="xs" c="dimmed">
                                                    First image in the batch
                                                </Text>
                                            </Group>

                                            <WatermarkPreview
                                                file={images[0]?.file ?? null}
                                                settings={settings}
                                            />
                                        </Card>

                                        <Card withBorder radius="md" padding="md" mt="md">
                                            <Group justify="space-between" mb="sm">
                                                <Text fw={500} fz="sm">
                                                    Batch — {images.length} image
                                                    {images.length === 1 ? "" : "s"}
                                                </Text>
                                                <Button
                                                    size="compact-xs"
                                                    variant="subtle"
                                                    color="red"
                                                    leftSection={<IconTrash size={14} />}
                                                    disabled={isRunning}
                                                    onClick={clearImages}
                                                >
                                                    Remove all
                                                </Button>
                                            </Group>

                                            <Stack gap={4} mah={180} style={{ overflowY: "auto" }}>
                                                {images.map((image) => (
                                                    <Group
                                                        key={image.id}
                                                        justify="space-between"
                                                        wrap="nowrap"
                                                        gap="xs"
                                                    >
                                                        <Text
                                                            fz="xs"
                                                            truncate
                                                            title={image.file.name}
                                                        >
                                                            {image.file.name}
                                                        </Text>
                                                        <Group gap={8} wrap="nowrap">
                                                            <Text fz="xs" c="dimmed">
                                                                {formatFileSize(image.file.size)}
                                                            </Text>
                                                            <Tooltip label="Remove image">
                                                                <ActionIcon
                                                                    size="sm"
                                                                    variant="subtle"
                                                                    color="red"
                                                                    aria-label={`Remove ${image.file.name}`}
                                                                    disabled={isRunning}
                                                                    onClick={() =>
                                                                        removeFile(image.id)
                                                                    }
                                                                >
                                                                    <IconX size={14} />
                                                                </ActionIcon>
                                                            </Tooltip>
                                                        </Group>
                                                    </Group>
                                                ))}
                                            </Stack>

                                            {failuresAlert}

                                            <Group justify="flex-end" mt="md">
                                                <Button
                                                    leftSection={<IconUpload size={16} />}
                                                    disabled={!canApply}
                                                    loading={isRunning}
                                                    onClick={() => void applyToAll()}
                                                >
                                                    Watermark all ({images.length})
                                                </Button>
                                            </Group>
                                        </Card>
                                    </Grid.Col>
                                </Grid>
                            )}
                        </>
                    )}

                    {outputs.length >= 1 && (
                        <Box mx="auto" mt={16}>
                            <Text ta="center" fz={38} fw={300} mb={8} mt={12}>
                                Result images
                            </Text>

                            <Text ta="center" c="dimmed" mb={24}>
                                {outputs.length} image{outputs.length === 1 ? "" : "s"} watermarked
                                locally
                            </Text>

                            {failuresAlert}

                            <DisplayCarousel
                                imgsList={outputs.map((output) => output.previewUrl)}
                                nameList={outputs.map((output) => output.fileName)}
                                metaList={outputs.map(
                                    (output) =>
                                        `${output.width}×${output.height} · ${formatFileSize(output.size)}`,
                                )}
                                showsDownload={true}
                                downloadCb={downloadOne}
                            />

                            <Group justify="space-between" mb={16} mt={22}>
                                <Button
                                    leftSection={<IconReload />}
                                    variant="light"
                                    color="green"
                                    onClick={watermarkAgain}
                                >
                                    Watermark again
                                </Button>

                                <Group>
                                    <Tooltip
                                        label={"Please allow multiple downloads in your browser"}
                                    >
                                        <Button
                                            leftSection={<IconDownload />}
                                            variant="light"
                                            onClick={() => void downloadAll()}
                                        >
                                            Download all
                                        </Button>
                                    </Tooltip>

                                    <Button
                                        leftSection={<IconFileZip />}
                                        variant="light"
                                        onClick={() => void downloadZip()}
                                    >
                                        Download all with ZIP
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

export default WatermarkImage;
