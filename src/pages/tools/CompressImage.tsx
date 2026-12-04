import type { FileWithPath } from "@mantine/dropzone";
import {
    Accordion,
    Alert,
    Box,
    Button,
    Container,
    Grid,
    Group,
    NumberInput,
    SegmentedControl,
    Select,
    Slider,
    Stack,
    Text,
    Tooltip,
} from "@mantine/core";
import {
    IconAlertTriangle,
    IconArrowsDiagonalMinimize2,
    IconDownload,
    IconFileZip,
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
import type {
    CompressFailure,
    CompressFormat,
    CompressedImage,
    CompressMode,
    CompressSettings,
} from "../../types/imageCompress";
import { downloadBlob, toDownloadFileZip } from "../../utils/downloadFile";
import {
    createImagePreview,
    createTaskPool,
    formatFileSize,
    toErrorMessage,
} from "../../utils/imageCore";
import type { TaskPool } from "../../utils/imageCore";
import { compressImages } from "../../utils/imageCompress";

interface InputImage {
    id: string;
    file: File;
    previewUrl?: string;
}

interface OutputImage extends CompressedImage {
    previewUrl: string;
    fileUrl: string;
}

type SizeUnit = "KB" | "MB";

const DEFAULT_SETTINGS: CompressSettings = {
    mode: "target-size",
    format: "jpeg",
    quality: 80,
    targetSizeKb: 200,
    maxEdge: 1920,
};

const ACCEPTED_TYPES = ["image/png", "image/jpeg", "image/bmp", "image/tiff", "image/webp"];

const MAX_EDGE_OPTIONS = [
    { value: "original", label: "Original resolution" },
    { value: "2560", label: "2560 px (long edge)" },
    { value: "1920", label: "1920 px (long edge)" },
    { value: "1600", label: "1600 px (long edge)" },
    { value: "1200", label: "1200 px (long edge)" },
    { value: "800", label: "800 px (long edge)" },
];

const TARGET_PRESETS = [50, 100, 200, 500, 1024];

const PLACEHOLDER_PREVIEW = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" width="640" height="480"><rect width="100%" height="100%" fill="#f1f3f5"/><text x="50%" y="50%" font-family="sans-serif" font-size="28" fill="#868e96" text-anchor="middle">Preview unavailable</text></svg>',
)}`;

function releaseOutputUrls(output: OutputImage): void {
    URL.revokeObjectURL(output.previewUrl);
    URL.revokeObjectURL(output.fileUrl);
}

function describeFailures(failures: CompressFailure[]): string {
    const shown = failures.slice(0, 3).map((failure) => `${failure.fileName}: ${failure.message}`);
    const rest = failures.length - shown.length;
    return rest > 0 ? `${shown.join(" · ")} · and ${rest} more` : shown.join(" · ");
}

function CompressImage() {
    const [images, setImages] = useState<InputImage[]>([]);
    const [outputs, setOutputs] = useState<OutputImage[]>([]);
    const [settings, setSettings] = useState<CompressSettings>(DEFAULT_SETTINGS);
    const [unit, setUnit] = useState<SizeUnit>("KB");
    const [progress, setProgress] = useState<{ completed: number; total: number } | null>(null);
    const [failures, setFailures] = useState<CompressFailure[]>([]);

    const abortRef = useRef<AbortController | null>(null);
    const runIdRef = useRef(0);
    const mountedRef = useRef(true);
    const previewUrlsRef = useRef(new Map<string, string>());
    const aliveIdsRef = useRef(new Set<string>());
    const outputsRef = useRef<OutputImage[]>([]);
    const previewPoolRef = useRef<TaskPool | null>(null);
    if (!previewPoolRef.current) {
        previewPoolRef.current = createTaskPool(2);
    }

    const isCompressing = progress !== null;
    const inputTotalSize = images.reduce((total, image) => total + image.file.size, 0);
    const processedInputSize = outputs.reduce((total, output) => total + output.sourceSize, 0);
    const outputTotalSize = outputs.reduce((total, output) => total + output.size, 0);
    const savedBytes = processedInputSize - outputTotalSize;
    const savingsLabel =
        processedInputSize > 0 && savedBytes !== 0
            ? savedBytes > 0
                ? `${Math.round((savedBytes / processedInputSize) * 100)}% smaller`
                : `${Math.round((-savedBytes / processedInputSize) * 100)}% larger`
            : null;

    useEffect(() => {
        mountedRef.current = true;

        return () => {
            mountedRef.current = false;
            abortRef.current?.abort();
            for (const url of previewUrlsRef.current.values()) {
                URL.revokeObjectURL(url);
            }
            previewUrlsRef.current.clear();
            outputsRef.current.forEach(releaseOutputUrls);
        };
    }, []);

    function releaseInput(image: InputImage): void {
        aliveIdsRef.current.delete(image.id);
        const url = previewUrlsRef.current.get(image.id);
        if (url) {
            URL.revokeObjectURL(url);
            previewUrlsRef.current.delete(image.id);
        }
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
                setImages((current) =>
                    current.map((image) =>
                        image.id === id ? { ...image, previewUrl: url } : image,
                    ),
                );
            })
            .catch(() => {
                if (!mountedRef.current || !aliveIdsRef.current.has(id)) {
                    return;
                }
                setImages((current) =>
                    current.map((image) =>
                        image.id === id ? { ...image, previewUrl: PLACEHOLDER_PREVIEW } : image,
                    ),
                );
            });
    }

    function addFiles(dropped: FileWithPath[]): void {
        const additions: InputImage[] = dropped.map((file) => ({
            id: crypto.randomUUID(),
            file,
        }));

        for (const addition of additions) {
            aliveIdsRef.current.add(addition.id);
        }
        setImages((current) => [...current, ...additions]);

        for (const addition of additions) {
            attachPreview(addition.id, addition.file);
        }
    }

    function removeFile(index: number): void {
        const target = images[index];
        if (!target) {
            return;
        }
        releaseInput(target);
        setImages((current) => current.filter((image) => image.id !== target.id));
    }

    function clearFiles(): void {
        images.forEach(releaseInput);
        setImages([]);
    }

    function updateSettings(patch: Partial<CompressSettings>): void {
        setSettings((current) => ({ ...current, ...patch }));
    }

    function changeMode(mode: string): void {
        const nextMode = mode as CompressMode;
        updateSettings({
            mode: nextMode,
            format:
                nextMode === "target-size" && settings.format === "png" ? "jpeg" : settings.format,
        });
    }

    function changeFormat(value: string | null): void {
        updateSettings({ format: (value as CompressFormat) || "jpeg" });
    }

    function cancelCompression(): void {
        runIdRef.current += 1;
        abortRef.current?.abort();
        abortRef.current = null;
        setProgress(null);
        toast("Compression cancelled");
    }

    async function compressAll(): Promise<void> {
        if (images.length === 0 || isCompressing) {
            return;
        }

        const runId = runIdRef.current + 1;
        runIdRef.current = runId;
        const controller = new AbortController();
        abortRef.current = controller;

        setFailures([]);
        setProgress({ completed: 0, total: images.length });

        try {
            const result = await compressImages(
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
                toast.error("No image could be compressed. Please try another file.");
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

            const missedTarget = result.images.filter((image) => !image.metTarget).length;
            if (result.failures.length > 0) {
                toast.error(`${result.failures.length} of ${images.length} images were skipped`, {
                    duration: 6000,
                });
            } else if (missedTarget > 0) {
                toast.error(
                    `${missedTarget} image${missedTarget === 1 ? "" : "s"} could not reach the target size`,
                    { duration: 6000 },
                );
            } else {
                toast.success(
                    `Compressed ${result.images.length} image${result.images.length === 1 ? "" : "s"}`,
                );
            }
        } catch (error) {
            toast.error(toErrorMessage(error, "The images could not be compressed."));
        } finally {
            if (runIdRef.current === runId) {
                abortRef.current = null;
                setProgress(null);
            }
        }
    }

    function compressAgain(): void {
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

    const formatOptions =
        settings.mode === "target-size"
            ? [
                  { value: "jpeg", label: "JPEG — photos, compatible" },
                  { value: "webp", label: "WebP — smallest files" },
              ]
            : [
                  { value: "jpeg", label: "JPEG — photos, compatible" },
                  { value: "webp", label: "WebP — smallest files" },
                  { value: "png", label: "PNG — lossless (no quality setting)" },
              ];

    const targetValue =
        unit === "KB" ? settings.targetSizeKb : Number((settings.targetSizeKb / 1024).toFixed(2));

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
                <title>Compress Image | Local Tools</title>
            </Helmet>

            <Container size="lg">
                <Text ta="center" fz={38} fw={300} mb={32} mt={12}>
                    <IconArrowsDiagonalMinimize2 size={30} /> Compress Image
                </Text>

                <Text ta="center" fz={22} fw={300} mt={-34} c="dimmed">
                    Shrink photos to a target file size — all in your browser, no upload
                </Text>

                <Box mx="auto" mt={32}>
                    {progress && (
                        <Box mb={20}>
                            <ProgressBar
                                progressNumber={
                                    (progress.completed / Math.max(1, progress.total)) * 100
                                }
                                label={`Compressing ${progress.completed} of ${progress.total} images`}
                            />
                            <Group justify="flex-end">
                                <Button
                                    size="xs"
                                    variant="subtle"
                                    color="red"
                                    leftSection={<IconX size={14} />}
                                    onClick={cancelCompression}
                                >
                                    Cancel
                                </Button>
                            </Group>
                        </Box>
                    )}

                    {outputs.length === 0 && (
                        <Box pos="relative">
                            <DropZoneComp
                                setFilesCb={addFiles}
                                acceptedTypesList={ACCEPTED_TYPES}
                                acceptedLabel="jpeg, png, webp, bmp, tiff"
                                hint="GIF and animated WebP are skipped so animations are never flattened."
                                disabled={isCompressing}
                            />

                            <Accordion defaultValue="Setting" mt={12}>
                                <Accordion.Item value="Setting">
                                    <Accordion.Control>Compression settings</Accordion.Control>

                                    <Accordion.Panel>
                                        <Stack>
                                            <SegmentedControl
                                                fullWidth
                                                value={settings.mode}
                                                onChange={changeMode}
                                                data={[
                                                    {
                                                        label: "Target file size",
                                                        value: "target-size",
                                                    },
                                                    { label: "Quality", value: "quality" },
                                                ]}
                                            />

                                            <Grid>
                                                <Grid.Col span={{ base: 12, md: 6, lg: 4 }}>
                                                    <Select
                                                        label="Output format"
                                                        data={formatOptions}
                                                        value={settings.format}
                                                        allowDeselect={false}
                                                        onChange={changeFormat}
                                                    />
                                                </Grid.Col>

                                                <Grid.Col span={{ base: 12, md: 6, lg: 4 }}>
                                                    <Select
                                                        label="Max dimension"
                                                        description="Caps the long edge before encoding"
                                                        data={MAX_EDGE_OPTIONS}
                                                        value={
                                                            settings.maxEdge === null
                                                                ? "original"
                                                                : String(settings.maxEdge)
                                                        }
                                                        allowDeselect={false}
                                                        onChange={(value) =>
                                                            updateSettings({
                                                                maxEdge:
                                                                    !value || value === "original"
                                                                        ? null
                                                                        : Number(value),
                                                            })
                                                        }
                                                    />
                                                </Grid.Col>

                                                {settings.mode === "target-size" && (
                                                    <Grid.Col span={{ base: 12, md: 6, lg: 4 }}>
                                                        <Group
                                                            align="flex-end"
                                                            gap="xs"
                                                            wrap="nowrap"
                                                        >
                                                            <NumberInput
                                                                label="Target size"
                                                                style={{ flex: 1 }}
                                                                value={targetValue}
                                                                min={unit === "KB" ? 10 : 0.01}
                                                                max={unit === "KB" ? 10240 : 10}
                                                                step={unit === "KB" ? 10 : 0.1}
                                                                decimalScale={unit === "KB" ? 0 : 2}
                                                                allowDecimal={unit === "MB"}
                                                                allowNegative={false}
                                                                onChange={(value) => {
                                                                    const numeric =
                                                                        typeof value === "number"
                                                                            ? value
                                                                            : Number(value);
                                                                    if (!Number.isFinite(numeric)) {
                                                                        return;
                                                                    }
                                                                    updateSettings({
                                                                        targetSizeKb:
                                                                            unit === "KB"
                                                                                ? numeric
                                                                                : numeric * 1024,
                                                                    });
                                                                }}
                                                            />
                                                            <Select
                                                                data={["KB", "MB"]}
                                                                value={unit}
                                                                allowDeselect={false}
                                                                onChange={(value) =>
                                                                    setUnit(
                                                                        (value as SizeUnit) || "KB",
                                                                    )
                                                                }
                                                                w={80}
                                                            />
                                                        </Group>
                                                    </Grid.Col>
                                                )}

                                                {settings.mode === "quality" &&
                                                    settings.format !== "png" && (
                                                        <Grid.Col span={{ base: 12, md: 6, lg: 4 }}>
                                                            <Text fw={500} fz={14}>
                                                                Quality
                                                            </Text>
                                                            <Text c="dimmed" fz={12}>
                                                                1 (smallest) – 100 (best)
                                                            </Text>
                                                            <Slider
                                                                mt={12}
                                                                value={settings.quality}
                                                                onChange={(value) =>
                                                                    updateSettings({
                                                                        quality: value,
                                                                    })
                                                                }
                                                                min={1}
                                                                max={100}
                                                                step={1}
                                                                marks={[
                                                                    { value: 1, label: "1%" },
                                                                    { value: 50, label: "50%" },
                                                                    { value: 100, label: "100%" },
                                                                ]}
                                                            />
                                                        </Grid.Col>
                                                    )}
                                            </Grid>

                                            {settings.mode === "target-size" && (
                                                <Box>
                                                    <Text fw={500} fz={14}>
                                                        Quick targets
                                                    </Text>
                                                    <Group gap="xs" mt={6}>
                                                        {TARGET_PRESETS.map((preset) => (
                                                            <Button
                                                                key={preset}
                                                                size="compact-xs"
                                                                variant={
                                                                    unit === "KB" &&
                                                                    settings.targetSizeKb === preset
                                                                        ? "filled"
                                                                        : "light"
                                                                }
                                                                onClick={() => {
                                                                    setUnit(
                                                                        preset >= 1024
                                                                            ? "MB"
                                                                            : "KB",
                                                                    );
                                                                    updateSettings({
                                                                        targetSizeKb: preset,
                                                                    });
                                                                }}
                                                            >
                                                                {preset >= 1024
                                                                    ? "1 MB"
                                                                    : `${preset} KB`}
                                                            </Button>
                                                        ))}
                                                    </Group>
                                                </Box>
                                            )}

                                            <Text c="dimmed" fz={12}>
                                                Target mode searches the highest quality that fits.
                                                If the size cannot be reached, the image is scaled
                                                down a step and the search runs again. Everything
                                                happens on this device.
                                            </Text>
                                        </Stack>
                                    </Accordion.Panel>
                                </Accordion.Item>
                            </Accordion>

                            {images.length >= 1 && (
                                <Box mt={24}>
                                    <DisplayCarousel
                                        imgsList={images.map((image) => image.previewUrl)}
                                        nameList={images.map((image) => image.file.name)}
                                        metaList={images.map((image) =>
                                            formatFileSize(image.file.size),
                                        )}
                                        showsDownload={false}
                                        deleteCb={isCompressing ? undefined : removeFile}
                                    />

                                    <Text ta="right" mt={24} fz={18} fw={500} c="dimmed">
                                        Uploaded total: {images.length} file
                                        {images.length === 1 ? "" : "s"} (
                                        {formatFileSize(inputTotalSize)})
                                    </Text>
                                </Box>
                            )}

                            {failuresAlert}

                            <Group justify="space-between" mb={16} mt={22}>
                                <Button
                                    disabled={images.length === 0 || isCompressing}
                                    leftSection={<IconTrash />}
                                    variant="light"
                                    color="red"
                                    onClick={clearFiles}
                                >
                                    Remove all files
                                </Button>
                                <Button
                                    disabled={images.length === 0}
                                    leftSection={<IconUpload />}
                                    variant="light"
                                    onClick={() => void compressAll()}
                                    loading={isCompressing}
                                >
                                    Compress all images
                                </Button>
                            </Group>
                        </Box>
                    )}

                    {outputs.length >= 1 && (
                        <Box mx="auto" mt={32}>
                            <Text ta="center" fz={38} fw={300} mb={8} mt={12}>
                                Result images
                            </Text>

                            <Text ta="center" c="dimmed" mb={24}>
                                {outputs.length} image{outputs.length === 1 ? "" : "s"} ·{" "}
                                {formatFileSize(outputTotalSize)}
                                {processedInputSize > 0 && (
                                    <>
                                        {" "}
                                        (from {formatFileSize(processedInputSize)}
                                        {savingsLabel ? `, ${savingsLabel}` : ""})
                                    </>
                                )}
                            </Text>

                            {failuresAlert}

                            <DisplayCarousel
                                imgsList={outputs.map((output) => output.previewUrl)}
                                nameList={outputs.map((output) => output.fileName)}
                                metaList={outputs.map(
                                    (output) =>
                                        `${output.width}×${output.height} · ${formatFileSize(output.size)} · q${output.quality}${output.metTarget ? "" : " · target not met"}`,
                                )}
                                showsDownload={true}
                                downloadCb={downloadOne}
                            />

                            <Group justify="space-between" mb={16} mt={22}>
                                <Button
                                    leftSection={<IconReload />}
                                    variant="light"
                                    color="green"
                                    onClick={compressAgain}
                                >
                                    Compress again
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

export default CompressImage;
