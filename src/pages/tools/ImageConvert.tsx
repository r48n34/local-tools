import { Helmet } from "react-helmet-async";

import {
    Accordion,
    Alert,
    Box,
    Button,
    Checkbox,
    Container,
    Grid,
    Group,
    NumberInput,
    Select,
    Slider,
    Text,
    Tooltip,
} from "@mantine/core";
import { useEffect, useRef, useState } from "react";
import {
    IconAlertTriangle,
    IconDownload,
    IconFileZip,
    IconImageInPicture,
    IconReload,
    IconTrash,
    IconUpload,
    IconX,
} from "@tabler/icons-react";

import toast from "react-hot-toast";
import { FileWithPath } from "@mantine/dropzone";
import DropZoneComp from "../../components/tools/ImageConvert/DropZoneComp";
import DisplayCarousel from "../../components/tools/ImageConvert/DisplayCarousel";
import ProgressBar from "../../components/tools/ImageConvert/ProgressBar";
import { downloadBlob, toDownloadFileZip } from "../../utils/downloadFile";
import {
    convertImages,
    createImagePreview,
    createTaskPool,
    formatFileSize,
    formatSupportsQuality,
    toErrorMessage,
} from "../../utils/imageConvert";
import type { TaskPool } from "../../utils/imageConvert";
import type {
    ConvertedImageOutput,
    ImageConvertFailure,
    ImageConvertProgress,
    ImageConvertSettings,
    ImageOutputFormat,
} from "../../types/imageConvert";

interface InputImage {
    id: string;
    file: File;
    previewUrl?: string;
}

const DEFAULT_SETTINGS: ImageConvertSettings = {
    format: "jpeg",
    quality: 85, // 1 - 100, a good size/quality trade-off for jpeg and webp
    scale: 1, // multiplier for the source resolution
    width: null,
    height: null,
    keepAspectRatio: true,
};

const FORMAT_OPTIONS = [
    { value: "jpeg", label: "JPEG — photos, small files" },
    { value: "webp", label: "WebP — smallest files" },
    { value: "png", label: "PNG — lossless, transparency" },
    { value: "bmp", label: "BMP — uncompressed" },
];

const ACCEPTED_TYPES = [
    "image/png",
    "image/jpeg",
    "image/bmp",
    "image/tiff",
    "image/gif",
    "image/webp",
];

const PLACEHOLDER_PREVIEW = `data:image/svg+xml;charset=utf-8,${
    encodeURIComponent(
        '<svg xmlns="http://www.w3.org/2000/svg" width="640" height="480"><rect width="100%" height="100%" fill="#f1f3f5"/><text x="50%" y="50%" font-family="sans-serif" font-size="28" fill="#868e96" text-anchor="middle">Preview unavailable</text></svg>',
    )
}`;

function releaseOutputUrls(output: ConvertedImageOutput): void {
    URL.revokeObjectURL(output.previewUrl);
    URL.revokeObjectURL(output.fileUrl);
}

function describeFailures(failures: ImageConvertFailure[]): string {
    const shown = failures.slice(0, 3).map((failure) =>
        `${failure.fileName}: ${failure.message}`
    );
    const rest = failures.length - shown.length;
    return rest > 0 ? `${shown.join(" · ")} · and ${rest} more` : shown.join(" · ");
}

function UploadFormComp() {
    // Input files
    const [images, setImages] = useState<InputImage[]>([]);

    // Output files
    const [outputs, setOutputs] = useState<ConvertedImageOutput[]>([]);

    const [settings, setSettings] = useState<ImageConvertSettings>(DEFAULT_SETTINGS);
    const [progress, setProgress] = useState<ImageConvertProgress | null>(null);
    const [failures, setFailures] = useState<ImageConvertFailure[]>([]);
    // Kept separately so clearing the width does not hide the size controls.
    const [customSize, setCustomSize] = useState(false);

    const abortRef = useRef<AbortController | null>(null);
    const runIdRef = useRef(0);
    const mountedRef = useRef(true);
    const previewUrlsRef = useRef(new Map<string, string>());
    const aliveIdsRef = useRef(new Set<string>());
    const outputsRef = useRef<ConvertedImageOutput[]>([]);
    const previewPoolRef = useRef<TaskPool | null>(null);
    if (!previewPoolRef.current) {
        // Decoding previews two at a time keeps memory flat for big drops.
        previewPoolRef.current = createTaskPool(2);
    }

    const isConverting = progress !== null;

    const inputTotalSize = images.reduce((total, image) => total + image.file.size, 0);
    const outputTotalSize = outputs.reduce((total, output) => total + output.size, 0);
    const savedBytes = inputTotalSize - outputTotalSize;
    const savingsLabel = inputTotalSize > 0 && savedBytes !== 0
        ? savedBytes > 0
            ? `${Math.round((savedBytes / inputTotalSize) * 100)}% smaller`
            : `${Math.round((-savedBytes / inputTotalSize) * 100)}% larger`
        : null;

    useEffect(() => {
        // Everything below is created imperatively, so hand it back on unmount.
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

    /** Thumbnails keep the carousel cheap even for large batches. */
    function attachPreview(id: string, file: File): void {
        const run = previewPoolRef.current;
        if (!run) {
            return;
        }

        void run(() => createImagePreview(file))
            .then((previewBlob) => {
                if (!mountedRef.current || !aliveIdsRef.current.has(id)) {
                    return;
                }
                const url = URL.createObjectURL(previewBlob);
                previewUrlsRef.current.set(id, url);
                setImages((current) =>
                    current.map((image) =>
                        image.id === id ? { ...image, previewUrl: url } : image
                    )
                );
            })
            .catch(() => {
                if (!mountedRef.current || !aliveIdsRef.current.has(id)) {
                    return;
                }
                setImages((current) =>
                    current.map((image) =>
                        image.id === id ? { ...image, previewUrl: PLACEHOLDER_PREVIEW } : image
                    )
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

    function updateSettings(patch: Partial<ImageConvertSettings>): void {
        setSettings((current) => ({ ...current, ...patch }));
    }

    function cancelConversion(): void {
        runIdRef.current += 1;
        abortRef.current?.abort();
        abortRef.current = null;
        setProgress(null);
        toast("Conversion cancelled");
    }

    async function transferFile(): Promise<void> {
        if (images.length === 0 || isConverting) {
            return;
        }

        const runId = runIdRef.current + 1;
        runIdRef.current = runId;
        const controller = new AbortController();
        abortRef.current = controller;

        setFailures([]);
        setProgress({ completed: 0, total: images.length });

        try {
            const result = await convertImages(images.map((image) => image.file), settings, {
                signal: controller.signal,
                onProgress: (completed, total) => {
                    if (runIdRef.current !== runId) {
                        return;
                    }
                    setProgress({ completed, total });
                },
            });

            if (runIdRef.current !== runId || result.aborted) {
                return;
            }

            if (result.images.length === 0) {
                setFailures(result.failures);
                toast.error("No image could be converted. Please try another file.");
                return;
            }

            const nextOutputs: ConvertedImageOutput[] = result.images.map((image) => ({
                ...image,
                previewUrl: URL.createObjectURL(image.previewBlob),
                fileUrl: URL.createObjectURL(image.blob),
            }));

            outputsRef.current.forEach(releaseOutputUrls);
            outputsRef.current = nextOutputs;
            setOutputs(nextOutputs);
            setFailures(result.failures);

            if (result.failures.length > 0) {
                toast.error(
                    `${result.failures.length} of ${images.length} images were skipped`,
                    { duration: 6000 },
                );
            } else {
                toast.success(
                    `Converted ${result.images.length} image${result.images.length === 1 ? "" : "s"}`,
                );
            }
        } catch (error) {
            toast.error(toErrorMessage(error));
        } finally {
            if (runIdRef.current === runId) {
                abortRef.current = null;
                setProgress(null);
            }
        }
    }

    function convertAgain(): void {
        images.forEach(releaseInput);
        outputs.forEach(releaseOutputUrls);
        outputsRef.current = [];
        setImages([]);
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
            // Give the browser a moment so it does not drop the downloads.
            await new Promise((resolve) => window.setTimeout(resolve, 150));
        }
    }

    async function downloadZip(): Promise<void> {
        if (outputs.length === 0) {
            return;
        }

        try {
            await toDownloadFileZip(outputs.map((output) => ({
                name: output.fileName,
                blob: output.blob,
            })));
            toast.success("ZIP archive downloaded");
        } catch (error) {
            toast.error(toErrorMessage(error));
        }
    }

    const failuresAlert = failures.length > 0
        ? (
            <Alert
                color="yellow"
                variant="light"
                icon={<IconAlertTriangle />}
                title={`${failures.length} image${failures.length === 1 ? "" : "s"} skipped`}
                mb={16}
            >
                <Text size="sm">{describeFailures(failures)}</Text>
            </Alert>
        )
        : null;

    return (
        <>
            <Helmet>
                <title>Image Converter | Local Tools</title>
            </Helmet>

            <Container size={"lg"}>
                <Text ta={"center"} fz={38} fw={300} mb={32} mt={12}>
                    <IconImageInPicture size={30} /> Transfer file local
                </Text>

                <Text ta={"center"} fz={22} fw={300} mt={-34} c="dimmed">
                    Convert image in local run time, no server upload require
                </Text>

                <Box mx="auto" mt={32}>
                    {progress && (
                        <Box mb={20}>
                            <ProgressBar
                                progressNumber={(progress.completed /
                                    Math.max(1, progress.total)) * 100}
                                label={`Converting ${progress.completed} of ${progress.total} images`}
                            />
                            <Group justify="flex-end">
                                <Button
                                    size="xs"
                                    variant="subtle"
                                    color="red"
                                    leftSection={<IconX size={14} />}
                                    onClick={cancelConversion}
                                >
                                    Cancel
                                </Button>
                            </Group>
                        </Box>
                    )}

                    {outputs.length <= 0 && (
                        <Box pos="relative">
                            <DropZoneComp
                                setFilesCb={addFiles}
                                acceptedTypesList={ACCEPTED_TYPES}
                                disabled={isConverting}
                            />

                            <Accordion defaultValue="Setting" mt={12}>
                                <Accordion.Item key="Setting" value="Setting">
                                    <Accordion.Control>
                                        Basic setting
                                    </Accordion.Control>

                                    <Accordion.Panel>
                                        <Grid>
                                            <Grid.Col
                                                span={{ base: 12, md: 6, lg: 4 }}
                                            >
                                                <Select
                                                    label="Output format"
                                                    description="Select your output format"
                                                    data={FORMAT_OPTIONS}
                                                    value={settings.format}
                                                    allowDeselect={false}
                                                    onChange={(value) =>
                                                        updateSettings({
                                                            format: (value as ImageOutputFormat) ||
                                                                "jpeg",
                                                        })}
                                                />
                                            </Grid.Col>

                                            {formatSupportsQuality(settings.format) && (
                                                <Grid.Col
                                                    span={{ base: 12, md: 6, lg: 4 }}
                                                >
                                                    <Text fw={500} fz={14}>
                                                        Quality
                                                    </Text>
                                                    <Text c="dimmed" fz={12}>
                                                        1 (smallest) - 100 (best)
                                                    </Text>
                                                    <Slider
                                                        mt={12}
                                                        value={settings.quality}
                                                        onChange={(value) =>
                                                            updateSettings({ quality: value })}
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

                                            {!customSize && (
                                                <Grid.Col
                                                    span={{ base: 12, md: 6, lg: 4 }}
                                                >
                                                    <NumberInput
                                                        label="Scale images"
                                                        description="x times each image output res (1 = normal)"
                                                        value={settings.scale}
                                                        onChange={(value) =>
                                                            updateSettings({
                                                                scale: typeof value === "number"
                                                                    ? value
                                                                    : Number(value) || 1,
                                                            })}
                                                        min={0.1}
                                                        max={8}
                                                        step={0.1}
                                                        decimalScale={2}
                                                        allowNegative={false}
                                                    />
                                                </Grid.Col>
                                            )}
                                        </Grid>

                                        <Grid mt={12}>
                                            <Grid.Col
                                                span={{ base: 12, md: 6, lg: 4 }}
                                            >
                                                <Checkbox
                                                    label="Set a custom output size"
                                                    description="Use one width for every image"
                                                    checked={customSize}
                                                    onChange={(event) => {
                                                        const checked = event.currentTarget.checked;
                                                        setCustomSize(checked);
                                                        updateSettings({
                                                            width: checked ? 1000 : null,
                                                            height: checked
                                                                ? (settings.keepAspectRatio
                                                                    ? null
                                                                    : 1000)
                                                                : null,
                                                        });
                                                    }}
                                                />
                                            </Grid.Col>

                                            {customSize && (
                                                <>
                                                    <Grid.Col
                                                        span={{ base: 12, md: 6, lg: 4 }}
                                                    >
                                                        <NumberInput
                                                            label="New Width (px)"
                                                            description="Every image is resized to this width (empty = keep source width)"
                                                            value={settings.width ?? ""}
                                                            placeholder="Auto"
                                                            onChange={(value) =>
                                                                updateSettings({
                                                                    width: typeof value === "number"
                                                                        ? value
                                                                        : null,
                                                                })}
                                                            min={1}
                                                            max={16384}
                                                            step={1}
                                                            allowDecimal={false}
                                                        />
                                                    </Grid.Col>

                                                    <Grid.Col
                                                        span={{ base: 12, md: 6, lg: 4 }}
                                                    >
                                                        <NumberInput
                                                            label="New Height (px)"
                                                            description={settings.keepAspectRatio
                                                                ? "Calculated per image to keep the aspect ratio"
                                                                : "Every image is resized to this height"}
                                                            value={settings.height ?? ""}
                                                            disabled={settings.keepAspectRatio}
                                                            placeholder="Auto"
                                                            onChange={(value) =>
                                                                updateSettings({
                                                                    height: typeof value === "number"
                                                                        ? value
                                                                        : null,
                                                                })}
                                                            min={1}
                                                            max={16384}
                                                            step={1}
                                                            allowDecimal={false}
                                                        />
                                                    </Grid.Col>

                                                    <Grid.Col span={12}>
                                                        <Checkbox
                                                            label="Keep aspect ratio"
                                                            description="Recommended. Height follows each image instead of stretching it."
                                                            checked={settings.keepAspectRatio}
                                                            onChange={(event) => {
                                                                const checked =
                                                                    event.currentTarget.checked;
                                                                updateSettings({
                                                                    keepAspectRatio: checked,
                                                                    height: checked
                                                                        ? null
                                                                        : (settings.height ?? 1000),
                                                                });
                                                            }}
                                                        />
                                                    </Grid.Col>
                                                </>
                                            )}
                                        </Grid>

                                        <Text c="dimmed" fz={12} mt={12}>
                                            Transparency is filled with white for JPEG and BMP. Everything
                                            runs in your browser, files never leave this device.
                                        </Text>
                                    </Accordion.Panel>
                                </Accordion.Item>
                            </Accordion>

                            {images.length >= 1 && (
                                <Box mt={24}>
                                    <DisplayCarousel
                                        imgsList={images.map((image) => image.previewUrl)}
                                        nameList={images.map((image) => image.file.name)}
                                        metaList={images.map((image) =>
                                            formatFileSize(image.file.size)
                                        )}
                                        showsDownload={false}
                                        deleteCb={isConverting ? undefined : removeFile}
                                    />

                                    <Text
                                        ta="right"
                                        mt={24}
                                        fz={18}
                                        fw={500}
                                        c="dimmed"
                                    >
                                        Uploaded total: {images.length} file
                                        {images.length === 1 ? "" : "s"} ({formatFileSize(inputTotalSize)})
                                    </Text>
                                </Box>
                            )}

                            {failuresAlert}

                            <Group justify="space-between" mb={16} mt={22}>
                                <Button
                                    disabled={images.length <= 0 || isConverting}
                                    leftSection={<IconTrash />}
                                    variant="light"
                                    color="red"
                                    onClick={clearFiles}
                                >
                                    Remove all files
                                </Button>
                                <Button
                                    disabled={images.length <= 0}
                                    leftSection={<IconUpload />}
                                    variant="light"
                                    onClick={transferFile}
                                    loading={isConverting}
                                >
                                    Convert all images
                                </Button>
                            </Group>
                        </Box>
                    )}

                    {outputs.length >= 1 && (
                        <Box mx="auto" mt={32}>
                            <Text
                                ta={"center"}
                                fz={38}
                                fw={300}
                                mb={8}
                                mt={12}
                            >
                                Result images
                            </Text>

                            <Text ta="center" c="dimmed" mb={24}>
                                {outputs.length} image{outputs.length === 1 ? "" : "s"} ·{" "}
                                {formatFileSize(outputTotalSize)}
                                {inputTotalSize > 0 && (
                                    <>
                                        {" "}(from {formatFileSize(inputTotalSize)}
                                        {savingsLabel ? `, ${savingsLabel}` : ""})
                                    </>
                                )}
                            </Text>

                            {failuresAlert}

                            <DisplayCarousel
                                imgsList={outputs.map((output) => output.previewUrl)}
                                nameList={outputs.map((output) => output.fileName)}
                                metaList={outputs.map((output) =>
                                    `${output.width}×${output.height} · ${formatFileSize(output.size)}`
                                )}
                                showsDownload={true}
                                downloadCb={downloadOne}
                            />

                            <Group justify="space-between" mb={16} mt={22}>
                                <Button
                                    leftSection={<IconReload />}
                                    variant="light"
                                    color="green"
                                    onClick={convertAgain}
                                >
                                    Convert again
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
        </>
    );
}

export default UploadFormComp;
