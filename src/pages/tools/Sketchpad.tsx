import { Container, Group, Select, Stack, Text } from "@mantine/core";
import { IconBrush, IconShieldCheck } from "@tabler/icons-react";
import { useCallback, useEffect, useRef, useState } from "react";
import type { ChangeEvent } from "react";
import { Helmet } from "react-helmet-async";
import toast from "react-hot-toast";

import SketchpadCanvas from "../../components/tools/Sketchpad/SketchpadCanvas";
import SketchpadToolbar from "../../components/tools/Sketchpad/SketchpadToolbar";
import type {
    SketchBackground,
    SketchElement,
    SketchExportFormat,
    SketchTool,
} from "../../types/sketchpad";
import { downloadBlob } from "../../utils/downloadFile";
import {
    createSketchHistory,
    pushSketchHistory,
    redoSketchHistory,
    renderSketchToContext,
    serializeSketchToSvg,
    undoSketchHistory,
} from "../../utils/sketchpadUtils";

const CANVAS_PRESETS = [
    { value: "1200x750", label: "Landscape (1200 × 750)", width: 1200, height: 750 },
    { value: "1280x720", label: "Widescreen 16:9 (1280 × 720)", width: 1280, height: 720 },
    { value: "1000x1000", label: "Square (1000 × 1000)", width: 1000, height: 1000 },
    { value: "800x1100", label: "Portrait (800 × 1100)", width: 800, height: 1100 },
] as const;

const MAX_IMPORT_DIMENSION = 2400;

function Sketchpad() {
    const [tool, setTool] = useState<SketchTool>("pen");
    const [color, setColor] = useState("#fa5252");
    const [strokeWidth, setStrokeWidth] = useState(5);
    const [filled, setFilled] = useState(false);
    const [background, setBackground] = useState<SketchBackground>("white");
    const [preset, setPreset] = useState<string>("1200x750");
    const [dimensions, setDimensions] = useState({ width: 1200, height: 750 });

    const [history, setHistory] = useState(() => createSketchHistory());
    const [baseImage, setBaseImage] = useState<HTMLImageElement | null>(null);
    const [baseImageDataUrl, setBaseImageDataUrl] = useState<string | null>(null);

    const fileInputRef = useRef<HTMLInputElement | null>(null);

    const handleCommitElement = useCallback((element: SketchElement) => {
        setHistory((prev) => pushSketchHistory(prev, [...prev.present, element]));
    }, []);

    const handleUndo = useCallback(() => {
        setHistory((prev) => undoSketchHistory(prev));
    }, []);

    const handleRedo = useCallback(() => {
        setHistory((prev) => redoSketchHistory(prev));
    }, []);

    const handleClearAll = useCallback(() => {
        setHistory((prev) => (prev.present.length > 0 ? pushSketchHistory(prev, []) : prev));
    }, []);

    useEffect(() => {
        const handleKeyDown = (event: KeyboardEvent) => {
            if (!(event.ctrlKey || event.metaKey)) {
                return;
            }
            const tag = (event.target as HTMLElement | null)?.tagName;
            if (tag === "INPUT" || tag === "TEXTAREA") {
                return;
            }
            if (event.key.toLowerCase() === "z") {
                event.preventDefault();
                if (event.shiftKey) {
                    handleRedo();
                } else {
                    handleUndo();
                }
            }
        };

        window.addEventListener("keydown", handleKeyDown);
        return () => window.removeEventListener("keydown", handleKeyDown);
    }, [handleUndo, handleRedo]);

    const handlePresetChange = (value: string | null) => {
        if (!value) {
            return;
        }
        const match = CANVAS_PRESETS.find((item) => item.value === value);
        if (match) {
            setPreset(match.value);
            setDimensions({ width: match.width, height: match.height });
        }
    };

    const handleImageSelected = (event: ChangeEvent<HTMLInputElement>) => {
        const file = event.target.files?.[0];
        event.target.value = "";
        if (!file) {
            return;
        }
        if (!file.type.startsWith("image/")) {
            toast.error("Please select an image file.");
            return;
        }

        const reader = new FileReader();
        reader.onload = () => {
            const dataUrl = typeof reader.result === "string" ? reader.result : null;
            if (!dataUrl) {
                return;
            }
            const img = new Image();
            img.onload = () => {
                const rawWidth = img.naturalWidth > 0 ? img.naturalWidth : dimensions.width;
                const rawHeight = img.naturalHeight > 0 ? img.naturalHeight : dimensions.height;
                const scale = Math.min(1, MAX_IMPORT_DIMENSION / Math.max(rawWidth, rawHeight));
                const nextWidth = Math.max(1, Math.round(rawWidth * scale));
                const nextHeight = Math.max(1, Math.round(rawHeight * scale));
                setBaseImage(img);
                setBaseImageDataUrl(dataUrl);
                setDimensions({ width: nextWidth, height: nextHeight });
                toast.success(`Loaded image (${nextWidth} × ${nextHeight})`);
            };
            img.onerror = () => toast.error("Could not decode the selected image.");
            img.src = dataUrl;
        };
        reader.readAsDataURL(file);
    };

    const handleClearBaseImage = () => {
        setBaseImage(null);
        setBaseImageDataUrl(null);
        const match = CANVAS_PRESETS.find((item) => item.value === preset) ?? CANVAS_PRESETS[0];
        setDimensions({ width: match.width, height: match.height });
    };

    const handleExport = (format: SketchExportFormat) => {
        const stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, "-");

        if (format === "svg") {
            const hasPixelate = history.present.some((el) => el.kind === "pixelate");
            const hasCompositeEraser =
                history.present.some((el) => el.kind === "eraser") &&
                (background === "transparent" || background === "grid" || baseImage !== null);

            let svg: string;
            if (hasPixelate || hasCompositeEraser) {
                // Flatten pixelate redactions and alpha erasers into a raster PNG embedded in the SVG
                // so unredacted base images/text are never leaked in the SVG source.
                const flatCanvas = document.createElement("canvas");
                flatCanvas.width = dimensions.width;
                flatCanvas.height = dimensions.height;
                const flatCtx = flatCanvas.getContext("2d");
                if (!flatCtx) {
                    toast.error("Canvas export is unavailable in this browser.");
                    return;
                }
                renderSketchToContext(flatCtx, history.present, {
                    width: dimensions.width,
                    height: dimensions.height,
                    background,
                    baseImage,
                    forExport: true,
                });
                const flattenedUrl = flatCanvas.toDataURL("image/png");
                svg = serializeSketchToSvg(
                    [],
                    dimensions.width,
                    dimensions.height,
                    "transparent",
                    flattenedUrl,
                );
            } else {
                svg = serializeSketchToSvg(
                    history.present,
                    dimensions.width,
                    dimensions.height,
                    background,
                    baseImageDataUrl,
                );
            }
            const blob = new Blob([svg], { type: "image/svg+xml;charset=utf-8" });
            downloadBlob(blob, `sketch-${stamp}.svg`);
            toast.success("Downloaded SVG");
            return;
        }

        const exportCanvas = document.createElement("canvas");
        exportCanvas.width = dimensions.width;
        exportCanvas.height = dimensions.height;
        const ctx = exportCanvas.getContext("2d");
        if (!ctx) {
            toast.error("Canvas export is unavailable in this browser.");
            return;
        }

        const exportBg: SketchBackground =
            format === "jpeg" && background === "transparent" ? "white" : background;

        renderSketchToContext(ctx, history.present, {
            width: dimensions.width,
            height: dimensions.height,
            background: exportBg,
            baseImage,
            forExport: true,
        });

        const mimeType =
            format === "jpeg" ? "image/jpeg" : format === "webp" ? "image/webp" : "image/png";
        exportCanvas.toBlob(
            (blob) => {
                if (!blob) {
                    toast.error("Could not export canvas image.");
                    return;
                }
                downloadBlob(blob, `sketch-${stamp}.${format}`);
                toast.success(`Downloaded ${format.toUpperCase()}`);
            },
            mimeType,
            0.94,
        );
    };

    return (
        <>
            <Helmet>
                <title>Sketchpad & Image Annotator | Local Tools</title>
            </Helmet>

            <Container size="xl">
                <Text ta="center" fz={38} fw={300} mb={32} mt={12}>
                    <IconBrush size={30} /> Sketchpad & Image Annotator
                </Text>

                <Text ta="center" fz={22} fw={300} mt={-34} mb={24} c="dimmed">
                    Draw freehand, annotate screenshots, or pixelate sensitive areas locally
                </Text>

                <input
                    ref={fileInputRef}
                    type="file"
                    accept="image/*"
                    onChange={handleImageSelected}
                    style={{ display: "none" }}
                />

                <Stack gap="md">
                    <SketchpadToolbar
                        tool={tool}
                        onToolChange={setTool}
                        color={color}
                        onColorChange={setColor}
                        strokeWidth={strokeWidth}
                        onStrokeWidthChange={setStrokeWidth}
                        filled={filled}
                        onFilledChange={setFilled}
                        background={background}
                        onBackgroundChange={setBackground}
                        hasBaseImage={Boolean(baseImage)}
                        onUploadImage={() => fileInputRef.current?.click()}
                        onClearBaseImage={handleClearBaseImage}
                        canUndo={history.past.length > 0}
                        canRedo={history.future.length > 0}
                        hasElements={history.present.length > 0}
                        onUndo={handleUndo}
                        onRedo={handleRedo}
                        onClearAll={handleClearAll}
                        onExport={handleExport}
                    />

                    {!baseImage && (
                        <Group justify="space-between" align="center" wrap="wrap">
                            <Text size="xs" c="dimmed">
                                Tip: Use the orange Privacy Pixelate tool to redact sensitive text
                                or faces before exporting.
                            </Text>
                            <Select
                                aria-label="Canvas dimensions"
                                size="xs"
                                w={220}
                                value={preset}
                                onChange={handlePresetChange}
                                data={CANVAS_PRESETS.map((item) => ({
                                    value: item.value,
                                    label: item.label,
                                }))}
                            />
                        </Group>
                    )}

                    <SketchpadCanvas
                        width={dimensions.width}
                        height={dimensions.height}
                        tool={tool}
                        color={color}
                        strokeWidth={strokeWidth}
                        filled={filled}
                        background={background}
                        baseImage={baseImage}
                        elements={history.present}
                        onCommitElement={handleCommitElement}
                    />

                    <Group justify="center" gap="xs">
                        <IconShieldCheck size={16} color="var(--mantine-color-teal-6)" />
                        <Text size="sm" c="dimmed">
                            All drawing, screenshot annotation, and pixelation run locally in your
                            browser.
                        </Text>
                    </Group>
                </Stack>
            </Container>
        </>
    );
}

export default Sketchpad;
