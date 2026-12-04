import type { FileWithPath } from "@mantine/dropzone";
import {
    Badge,
    Box,
    Button,
    Card,
    Container,
    Grid,
    Group,
    LoadingOverlay,
    NumberInput,
    Select,
    Slider,
    Stack,
    Switch,
    Text,
    Tooltip,
} from "@mantine/core";
import {
    IconCrop,
    IconDownload,
    IconFlipHorizontal,
    IconFlipVertical,
    IconPhoto,
    IconRefresh,
    IconRotate,
    IconRotateClockwise,
} from "@tabler/icons-react";
import { useEffect, useRef, useState } from "react";
import { Helmet } from "react-helmet-async";
import toast from "react-hot-toast";

import CropStage from "../../components/tools/ImageCrop/CropStage";
import DropZoneComp from "../../components/tools/image/DropZoneComp";
import type { CropFormat, CroppedImage, CropRect } from "../../types/imageCrop";
import { downloadBlob } from "../../utils/downloadFile";
import {
    decodeImageFile,
    formatFileSize,
    renderToCanvas,
    toErrorMessage,
} from "../../utils/imageCore";
import { exportCrop, flipCanvas, rotateCanvas90 } from "../../utils/imageCrop";

const ACCEPTED_TYPES = ["image/jpeg", "image/png", "image/webp"];

type AspectKey = "free" | "original" | "custom" | "1:1" | "4:3" | "3:2" | "16:9" | "9:16" | "4:5";

type OutputKey = "actual" | "square" | "portrait" | "landscape" | "avatar" | "custom";

const FIXED_ASPECTS: Record<string, number> = {
    "1:1": 1,
    "4:3": 4 / 3,
    "3:2": 3 / 2,
    "16:9": 16 / 9,
    "9:16": 9 / 16,
    "4:5": 4 / 5,
};

const ASPECT_OPTIONS: Array<{ value: AspectKey; label: string }> = [
    { value: "free", label: "Free — drag any ratio" },
    { value: "original", label: "Original ratio" },
    { value: "1:1", label: "Square — 1:1" },
    { value: "4:3", label: "4:3" },
    { value: "3:2", label: "3:2" },
    { value: "16:9", label: "16:9" },
    { value: "9:16", label: "9:16 (portrait video)" },
    { value: "4:5", label: "4:5 (portrait photo)" },
    { value: "custom", label: "Custom ratio" },
];

const OUTPUT_OPTIONS: Array<{
    value: OutputKey;
    label: string;
    width?: number;
    height?: number;
    aspect?: AspectKey;
}> = [
    { value: "actual", label: "Actual crop size (no resize)" },
    { value: "square", label: "1080 × 1080 — square", width: 1080, height: 1080, aspect: "1:1" },
    {
        value: "portrait",
        label: "1080 × 1350 — 4:5 portrait",
        width: 1080,
        height: 1350,
        aspect: "4:5",
    },
    {
        value: "landscape",
        label: "1920 × 1080 — 16:9 landscape",
        width: 1920,
        height: 1080,
        aspect: "16:9",
    },
    { value: "avatar", label: "512 × 512 — avatar", width: 512, height: 512, aspect: "1:1" },
    { value: "custom", label: "Custom size" },
];

function aspectFor(
    key: AspectKey,
    source: HTMLCanvasElement | null,
    customWidth: number,
    customHeight: number,
): number | null {
    if (key === "free") {
        return null;
    }
    if (key === "original") {
        return source && source.height > 0 ? source.width / source.height : null;
    }
    if (key === "custom") {
        return customWidth > 0 && customHeight > 0 ? customWidth / customHeight : null;
    }
    return FIXED_ASPECTS[key] ?? null;
}

function centeredSelection(width: number, height: number, aspect: number | null): CropRect {
    if (!aspect) {
        return { x: 0, y: 0, width, height };
    }

    let selectionWidth = width;
    let selectionHeight = selectionWidth / aspect;
    if (selectionHeight > height) {
        selectionHeight = height;
        selectionWidth = selectionHeight * aspect;
    }

    return {
        x: Math.max(0, Math.round((width - selectionWidth) / 2)),
        y: Math.max(0, Math.round((height - selectionHeight) / 2)),
        width: Math.max(1, Math.round(selectionWidth)),
        height: Math.max(1, Math.round(selectionHeight)),
    };
}

function CropImage() {
    const [file, setFile] = useState<File | null>(null);
    const [source, setSource] = useState<HTMLCanvasElement | null>(null);
    const [selection, setSelection] = useState<CropRect | null>(null);
    const [loading, setLoading] = useState(false);
    const [exporting, setExporting] = useState(false);

    const [aspectKey, setAspectKey] = useState<AspectKey>("free");
    const [customAspectW, setCustomAspectW] = useState(1);
    const [customAspectH, setCustomAspectH] = useState(1);

    const [outputKey, setOutputKey] = useState<OutputKey>("actual");
    const [customOutW, setCustomOutW] = useState<number | null>(null);
    const [customOutH, setCustomOutH] = useState<number | null>(null);
    const [allowUpscale, setAllowUpscale] = useState(false);

    const [format, setFormat] = useState<CropFormat>("jpeg");
    const [quality, setQuality] = useState(90);

    const [result, setResult] = useState<CroppedImage | null>(null);
    const [resultUrl, setResultUrl] = useState<string | null>(null);

    const sourceRef = useRef<HTMLCanvasElement | null>(null);
    const resultUrlRef = useRef<string | null>(null);
    const mountedRef = useRef(true);

    const aspect = aspectFor(aspectKey, source, customAspectW, customAspectH);
    const busy = loading || exporting;

    useEffect(() => {
        mountedRef.current = true;

        return () => {
            mountedRef.current = false;
            if (sourceRef.current) {
                sourceRef.current.width = 0;
                sourceRef.current.height = 0;
                sourceRef.current = null;
            }
            if (resultUrlRef.current) {
                URL.revokeObjectURL(resultUrlRef.current);
                resultUrlRef.current = null;
            }
        };
    }, []);

    function replaceSource(next: HTMLCanvasElement | null): void {
        if (sourceRef.current && sourceRef.current !== next) {
            sourceRef.current.width = 0;
            sourceRef.current.height = 0;
        }
        sourceRef.current = next;
        setSource(next);
    }

    function clearResult(): void {
        if (resultUrlRef.current) {
            URL.revokeObjectURL(resultUrlRef.current);
            resultUrlRef.current = null;
        }
        setResult(null);
        setResultUrl(null);
    }

    useEffect(() => {
        if (!file) {
            replaceSource(null);
            setSelection(null);
            clearResult();
            return;
        }

        let cancelled = false;
        setLoading(true);
        clearResult();

        decodeImageFile(file)
            .then((decoded) => {
                if (cancelled || !mountedRef.current) {
                    decoded.release();
                    return;
                }

                const canvas = renderToCanvas(decoded, decoded.width, decoded.height);
                const width = decoded.width;
                const height = decoded.height;
                decoded.release();

                replaceSource(canvas);
                setSelection(
                    centeredSelection(
                        width,
                        height,
                        aspectFor(aspectKey, canvas, customAspectW, customAspectH),
                    ),
                );
                setLoading(false);
            })
            .catch((error: unknown) => {
                if (cancelled || !mountedRef.current) {
                    return;
                }
                setLoading(false);
                setFile(null);
                replaceSource(null);
                setSelection(null);
                toast.error(toErrorMessage(error, "This image could not be opened."));
            });

        return () => {
            cancelled = true;
        };
        // The image only reloads when the file changes; ratio changes reuse the canvas.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [file]);

    function applyAspect(key: AspectKey, width = customAspectW, height = customAspectH): void {
        setAspectKey(key);
        if (source) {
            setSelection(
                centeredSelection(
                    source.width,
                    source.height,
                    aspectFor(key, source, width, height),
                ),
            );
        }
        clearResult();
    }

    function changeCustomAspect(width: number | string, height: number | string): void {
        const nextWidth = typeof width === "number" ? width : Number(width) || 0;
        const nextHeight = typeof height === "number" ? height : Number(height) || 0;
        setCustomAspectW(nextWidth);
        setCustomAspectH(nextHeight);
        if (aspectKey === "custom" && source) {
            setSelection(
                centeredSelection(
                    source.width,
                    source.height,
                    aspectFor("custom", source, nextWidth, nextHeight),
                ),
            );
            clearResult();
        }
    }

    function changeOutput(key: string | null): void {
        const next = (key as OutputKey) || "actual";
        setOutputKey(next);
        clearResult();

        const option = OUTPUT_OPTIONS.find((item) => item.value === next);
        if (option?.aspect && source) {
            setAspectKey(option.aspect);
            setSelection(
                centeredSelection(
                    source.width,
                    source.height,
                    aspectFor(option.aspect, source, customAspectW, customAspectH),
                ),
            );
        }
    }

    function transform(kind: "left" | "right" | "flip-h" | "flip-v"): void {
        if (!source || busy) {
            return;
        }

        try {
            const next =
                kind === "left"
                    ? rotateCanvas90(source, -90)
                    : kind === "right"
                      ? rotateCanvas90(source, 90)
                      : kind === "flip-h"
                        ? flipCanvas(source, "horizontal")
                        : flipCanvas(source, "vertical");

            replaceSource(next);
            setSelection(
                centeredSelection(
                    next.width,
                    next.height,
                    aspectFor(aspectKey, next, customAspectW, customAspectH),
                ),
            );
            clearResult();
        } catch (error) {
            toast.error(toErrorMessage(error, "This image could not be transformed."));
        }
    }

    function resetSelection(): void {
        if (!source) {
            return;
        }
        setSelection(centeredSelection(source.width, source.height, aspect));
        clearResult();
    }

    function changeFile(): void {
        if (busy) {
            return;
        }
        setFile(null);
        setSelection(null);
        replaceSource(null);
        clearResult();
    }

    function resolveTarget(): { width: number | null; height: number | null } {
        const option = OUTPUT_OPTIONS.find((item) => item.value === outputKey);
        if (option?.width && option.height) {
            return { width: option.width, height: option.height };
        }
        if (outputKey === "custom") {
            return {
                width: customOutW && customOutW > 0 ? customOutW : null,
                height: customOutH && customOutH > 0 ? customOutH : null,
            };
        }
        return { width: null, height: null };
    }

    async function handleExport(): Promise<void> {
        if (!file || !source || !selection || exporting) {
            return;
        }
        if (selection.width < 8 || selection.height < 8) {
            toast.error("Select a larger crop area first.");
            return;
        }

        setExporting(true);
        try {
            const target = resolveTarget();
            const cropped = await exportCrop(
                source,
                file.name,
                selection,
                {
                    format,
                    quality,
                    targetWidth: target.width,
                    targetHeight: target.height,
                    allowUpscale,
                },
                file.size,
            );

            if (!mountedRef.current) {
                return;
            }

            if (resultUrlRef.current) {
                URL.revokeObjectURL(resultUrlRef.current);
            }
            const url = URL.createObjectURL(cropped.blob);
            resultUrlRef.current = url;
            setResult(cropped);
            setResultUrl(url);
            toast.success("Crop exported");
        } catch (error) {
            toast.error(toErrorMessage(error, "The crop could not be exported."));
        } finally {
            if (mountedRef.current) {
                setExporting(false);
            }
        }
    }

    function handleSelectionChange(rect: CropRect): void {
        setSelection(rect);
        if (resultUrl) {
            clearResult();
        }
    }

    const selectionLabel =
        selection && source
            ? `${Math.round(selection.width)} × ${Math.round(selection.height)} px`
            : "No selection";

    return (
        <>
            <Helmet>
                <title>Crop &amp; Rotate Image | Local Tools</title>
            </Helmet>

            <Container size="lg">
                <Text ta="center" fz={38} fw={300} mb={32} mt={12}>
                    <IconCrop size={30} /> Crop &amp; Rotate Image
                </Text>

                <Text ta="center" fz={22} fw={300} mt={-34} c="dimmed">
                    Crop, rotate, flip, and resize images without uploading them
                </Text>

                <Box mx="auto" mt={32}>
                    {!file && (
                        <>
                            <DropZoneComp
                                setFilesCb={(files: FileWithPath[]) => {
                                    if (files[0]) {
                                        setFile(files[0]);
                                    }
                                }}
                                acceptedTypesList={ACCEPTED_TYPES}
                                acceptedLabel="jpeg, png, webp"
                                hint="One image at a time. Animated images are not supported."
                                disabled={busy}
                            />

                            <Text ta="center" c="dimmed" mt={48} mb={32}>
                                Drop a photo to crop, straighten, mirror, and resize it locally.
                            </Text>
                        </>
                    )}

                    {file && (
                        <Grid mt="md" gap="md">
                            <Grid.Col span={{ base: 12, lg: 8 }}>
                                <Card withBorder radius="md" padding="md">
                                    <Box pos="relative">
                                        <CropStage
                                            source={source}
                                            selection={selection}
                                            aspect={aspect}
                                            onSelectionChange={handleSelectionChange}
                                            disabled={busy}
                                        />
                                        <LoadingOverlay
                                            visible={loading}
                                            overlayProps={{ radius: "sm", blur: 2 }}
                                        />
                                    </Box>

                                    <Group justify="space-between" mt="md" wrap="wrap">
                                        <Group gap="xs">
                                            <Tooltip label="Rotate 90° counter-clockwise">
                                                <Button
                                                    size="compact-sm"
                                                    variant="light"
                                                    aria-label="Rotate 90° counter-clockwise"
                                                    disabled={busy || !source}
                                                    onClick={() => transform("left")}
                                                >
                                                    <IconRotate size={16} />
                                                </Button>
                                            </Tooltip>
                                            <Tooltip label="Rotate 90° clockwise">
                                                <Button
                                                    size="compact-sm"
                                                    variant="light"
                                                    aria-label="Rotate 90° clockwise"
                                                    disabled={busy || !source}
                                                    onClick={() => transform("right")}
                                                >
                                                    <IconRotateClockwise size={16} />
                                                </Button>
                                            </Tooltip>
                                            <Tooltip label="Flip horizontally">
                                                <Button
                                                    size="compact-sm"
                                                    variant="light"
                                                    aria-label="Flip horizontally"
                                                    disabled={busy || !source}
                                                    onClick={() => transform("flip-h")}
                                                >
                                                    <IconFlipHorizontal size={16} />
                                                </Button>
                                            </Tooltip>
                                            <Tooltip label="Flip vertically">
                                                <Button
                                                    size="compact-sm"
                                                    variant="light"
                                                    aria-label="Flip vertically"
                                                    disabled={busy || !source}
                                                    onClick={() => transform("flip-v")}
                                                >
                                                    <IconFlipVertical size={16} />
                                                </Button>
                                            </Tooltip>
                                            <Tooltip label="Reset selection">
                                                <Button
                                                    size="compact-sm"
                                                    variant="light"
                                                    aria-label="Reset selection"
                                                    disabled={busy || !source}
                                                    onClick={resetSelection}
                                                >
                                                    <IconRefresh size={16} />
                                                </Button>
                                            </Tooltip>
                                        </Group>

                                        <Group gap="xs">
                                            <Button
                                                size="compact-sm"
                                                variant="subtle"
                                                leftSection={<IconPhoto size={16} />}
                                                disabled={busy}
                                                onClick={changeFile}
                                            >
                                                Change image
                                            </Button>
                                        </Group>
                                    </Group>

                                    <Group justify="space-between" mt="xs">
                                        <Text fz="xs" c="dimmed">
                                            {selectionLabel}
                                        </Text>
                                        {source && (
                                            <Text fz="xs" c="dimmed">
                                                Source: {source.width} × {source.height} px
                                            </Text>
                                        )}
                                    </Group>
                                </Card>
                            </Grid.Col>

                            <Grid.Col span={{ base: 12, lg: 4 }}>
                                <Card withBorder radius="md" padding="md">
                                    <Stack>
                                        <Select
                                            label="Crop ratio"
                                            data={ASPECT_OPTIONS}
                                            value={aspectKey}
                                            allowDeselect={false}
                                            onChange={(value) =>
                                                applyAspect((value as AspectKey) || "free")
                                            }
                                        />

                                        {aspectKey === "custom" && (
                                            <Group grow>
                                                <NumberInput
                                                    label="Ratio width"
                                                    value={customAspectW}
                                                    min={1}
                                                    max={100}
                                                    onChange={(value) =>
                                                        changeCustomAspect(value, customAspectH)
                                                    }
                                                />
                                                <NumberInput
                                                    label="Ratio height"
                                                    value={customAspectH}
                                                    min={1}
                                                    max={100}
                                                    onChange={(value) =>
                                                        changeCustomAspect(customAspectW, value)
                                                    }
                                                />
                                            </Group>
                                        )}

                                        <Select
                                            label="Output size"
                                            data={OUTPUT_OPTIONS.map((option) => ({
                                                value: option.value,
                                                label: option.label,
                                            }))}
                                            value={outputKey}
                                            allowDeselect={false}
                                            onChange={changeOutput}
                                        />

                                        {outputKey === "custom" && (
                                            <Group grow>
                                                <NumberInput
                                                    label="Width (px)"
                                                    placeholder="Auto"
                                                    value={customOutW ?? ""}
                                                    min={1}
                                                    max={16384}
                                                    allowDecimal={false}
                                                    onChange={(value) =>
                                                        setCustomOutW(
                                                            typeof value === "number"
                                                                ? value
                                                                : null,
                                                        )
                                                    }
                                                />
                                                <NumberInput
                                                    label="Height (px)"
                                                    placeholder="Auto"
                                                    value={customOutH ?? ""}
                                                    min={1}
                                                    max={16384}
                                                    allowDecimal={false}
                                                    onChange={(value) =>
                                                        setCustomOutH(
                                                            typeof value === "number"
                                                                ? value
                                                                : null,
                                                        )
                                                    }
                                                />
                                            </Group>
                                        )}

                                        <Switch
                                            label="Allow upscaling"
                                            description="By default the crop is only downscaled"
                                            checked={allowUpscale}
                                            onChange={(event) =>
                                                setAllowUpscale(event.currentTarget.checked)
                                            }
                                        />

                                        <Select
                                            label="Output format"
                                            data={[
                                                { value: "jpeg", label: "JPEG — photos" },
                                                { value: "png", label: "PNG — lossless" },
                                                { value: "webp", label: "WebP — smallest files" },
                                            ]}
                                            value={format}
                                            allowDeselect={false}
                                            onChange={(value) => {
                                                setFormat((value as CropFormat) || "jpeg");
                                                clearResult();
                                            }}
                                        />

                                        {format !== "png" && (
                                            <Box>
                                                <Text fw={500} fz={14}>
                                                    Quality — {quality}
                                                </Text>
                                                <Slider
                                                    mt={6}
                                                    value={quality}
                                                    onChange={(value) => {
                                                        setQuality(value);
                                                        clearResult();
                                                    }}
                                                    min={1}
                                                    max={100}
                                                    step={1}
                                                />
                                            </Box>
                                        )}

                                        <Button
                                            leftSection={<IconCrop size={16} />}
                                            disabled={
                                                !source ||
                                                !selection ||
                                                loading ||
                                                exporting ||
                                                selection.width < 8 ||
                                                selection.height < 8
                                            }
                                            loading={exporting}
                                            onClick={() => void handleExport()}
                                        >
                                            Export crop
                                        </Button>
                                    </Stack>
                                </Card>
                            </Grid.Col>
                        </Grid>
                    )}

                    {result && resultUrl && (
                        <Card withBorder radius="md" padding="md" mt="md">
                            <Group justify="space-between" mb="sm">
                                <Group gap="xs">
                                    <Badge color="green" variant="light">
                                        Ready
                                    </Badge>
                                    <Text fw={500} fz="sm">
                                        {result.fileName}
                                    </Text>
                                </Group>
                                <Text fz="xs" c="dimmed">
                                    {result.width} × {result.height} px ·{" "}
                                    {formatFileSize(result.size)}
                                </Text>
                            </Group>

                            <Box
                                style={{
                                    display: "flex",
                                    justifyContent: "center",
                                    background: "var(--mantine-color-gray-1)",
                                    borderRadius: 8,
                                    overflow: "hidden",
                                }}
                            >
                                <img
                                    src={resultUrl}
                                    alt="Cropped result preview"
                                    style={{
                                        display: "block",
                                        maxWidth: "100%",
                                        maxHeight: 320,
                                        objectFit: "contain",
                                    }}
                                />
                            </Box>

                            <Group justify="flex-end" mt="md">
                                <Button
                                    leftSection={<IconDownload size={16} />}
                                    onClick={() => downloadBlob(result.blob, result.fileName)}
                                >
                                    Download image
                                </Button>
                            </Group>
                        </Card>
                    )}
                </Box>
            </Container>
        </>
    );
}

export default CropImage;
