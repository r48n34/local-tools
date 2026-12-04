import {
    ActionIcon,
    Button,
    ColorInput,
    Divider,
    Group,
    Menu,
    Paper,
    Select,
    Slider,
    Stack,
    Switch,
    Text,
    Tooltip,
} from "@mantine/core";
import {
    IconArrowBackUp,
    IconArrowForwardUp,
    IconArrowUpRight,
    IconBlur,
    IconCircle,
    IconDownload,
    IconEraser,
    IconHighlight,
    IconLetterT,
    IconLine,
    IconPencil,
    IconPhotoOff,
    IconPhotoPlus,
    IconSquare,
    IconTrash,
} from "@tabler/icons-react";
import type { ComponentType } from "react";
import type { SketchBackground, SketchExportFormat, SketchTool } from "../../../types/sketchpad";

interface ToolOption {
    id: SketchTool;
    label: string;
    icon: ComponentType<{ size?: number }>;
}

const TOOL_OPTIONS: ToolOption[] = [
    { id: "pen", label: "Pen", icon: IconPencil },
    { id: "highlighter", label: "Highlighter", icon: IconHighlight },
    { id: "line", label: "Line", icon: IconLine },
    { id: "arrow", label: "Arrow", icon: IconArrowUpRight },
    { id: "rect", label: "Rectangle", icon: IconSquare },
    { id: "ellipse", label: "Ellipse", icon: IconCircle },
    { id: "text", label: "Text", icon: IconLetterT },
    { id: "pixelate", label: "Privacy Pixelate", icon: IconBlur },
    { id: "eraser", label: "Eraser", icon: IconEraser },
];

const COLOR_SWATCHES = [
    "#1a1b1e",
    "#ffffff",
    "#fa5252",
    "#fd7e14",
    "#fab005",
    "#40c057",
    "#228be6",
    "#7950f2",
];

interface SketchpadToolbarProps {
    tool: SketchTool;
    onToolChange: (tool: SketchTool) => void;
    color: string;
    onColorChange: (color: string) => void;
    strokeWidth: number;
    onStrokeWidthChange: (width: number) => void;
    filled: boolean;
    onFilledChange: (filled: boolean) => void;
    background: SketchBackground;
    onBackgroundChange: (bg: SketchBackground) => void;
    hasBaseImage: boolean;
    onUploadImage: () => void;
    onClearBaseImage: () => void;
    canUndo: boolean;
    canRedo: boolean;
    hasElements: boolean;
    onUndo: () => void;
    onRedo: () => void;
    onClearAll: () => void;
    onExport: (format: SketchExportFormat) => void;
}

function SketchpadToolbar({
    tool,
    onToolChange,
    color,
    onColorChange,
    strokeWidth,
    onStrokeWidthChange,
    filled,
    onFilledChange,
    background,
    onBackgroundChange,
    hasBaseImage,
    onUploadImage,
    onClearBaseImage,
    canUndo,
    canRedo,
    hasElements,
    onUndo,
    onRedo,
    onClearAll,
    onExport,
}: SketchpadToolbarProps) {
    const showFillToggle = tool === "rect" || tool === "ellipse";

    return (
        <Paper withBorder radius="md" p="sm">
            <Stack gap="sm">
                <Group justify="space-between" wrap="wrap" gap="xs">
                    <Group gap={6} wrap="wrap">
                        {TOOL_OPTIONS.map((option) => {
                            const Icon = option.icon;
                            const active = tool === option.id;
                            return (
                                <Tooltip key={option.id} label={option.label} withArrow>
                                    <ActionIcon
                                        size="lg"
                                        variant={active ? "filled" : "light"}
                                        color={option.id === "pixelate" ? "orange" : "blue"}
                                        aria-label={option.label}
                                        aria-pressed={active}
                                        onClick={() => onToolChange(option.id)}
                                    >
                                        <Icon size={18} />
                                    </ActionIcon>
                                </Tooltip>
                            );
                        })}
                    </Group>

                    <Group gap="xs" wrap="wrap">
                        <Tooltip label="Undo (Ctrl+Z)" withArrow>
                            <ActionIcon
                                size="lg"
                                variant="default"
                                aria-label="Undo"
                                disabled={!canUndo}
                                onClick={onUndo}
                            >
                                <IconArrowBackUp size={18} />
                            </ActionIcon>
                        </Tooltip>
                        <Tooltip label="Redo (Ctrl+Shift+Z)" withArrow>
                            <ActionIcon
                                size="lg"
                                variant="default"
                                aria-label="Redo"
                                disabled={!canRedo}
                                onClick={onRedo}
                            >
                                <IconArrowForwardUp size={18} />
                            </ActionIcon>
                        </Tooltip>
                        <Tooltip label="Clear drawings" withArrow>
                            <ActionIcon
                                size="lg"
                                variant="default"
                                color="red"
                                aria-label="Clear drawings"
                                disabled={!hasElements}
                                onClick={onClearAll}
                            >
                                <IconTrash size={18} />
                            </ActionIcon>
                        </Tooltip>

                        <Divider orientation="vertical" />

                        <Button
                            size="xs"
                            variant="light"
                            leftSection={<IconPhotoPlus size={16} />}
                            onClick={onUploadImage}
                        >
                            {hasBaseImage ? "Replace Image" : "Annotate Image"}
                        </Button>
                        {hasBaseImage && (
                            <Tooltip label="Remove background image" withArrow>
                                <ActionIcon
                                    size="lg"
                                    variant="subtle"
                                    color="red"
                                    aria-label="Remove background image"
                                    onClick={onClearBaseImage}
                                >
                                    <IconPhotoOff size={18} />
                                </ActionIcon>
                            </Tooltip>
                        )}

                        <Menu shadow="md" width={180}>
                            <Menu.Target>
                                <Button size="xs" leftSection={<IconDownload size={16} />}>
                                    Export
                                </Button>
                            </Menu.Target>
                            <Menu.Dropdown>
                                <Menu.Item onClick={() => onExport("png")}>
                                    Download PNG (Lossless)
                                </Menu.Item>
                                <Menu.Item onClick={() => onExport("jpeg")}>
                                    Download JPEG
                                </Menu.Item>
                                <Menu.Item onClick={() => onExport("webp")}>
                                    Download WebP
                                </Menu.Item>
                                <Menu.Divider />
                                <Menu.Item onClick={() => onExport("svg")}>
                                    Download SVG (Vector)
                                </Menu.Item>
                            </Menu.Dropdown>
                        </Menu>
                    </Group>
                </Group>

                <Divider />

                <Group align="center" gap="md" wrap="wrap">
                    <ColorInput
                        aria-label="Stroke color"
                        value={color}
                        onChange={onColorChange}
                        swatches={COLOR_SWATCHES}
                        swatchesPerRow={8}
                        size="xs"
                        w={150}
                        disabled={tool === "eraser" || tool === "pixelate"}
                    />

                    <Group gap="xs" align="center" style={{ minWidth: 180 }}>
                        <Text size="xs" c="dimmed" style={{ whiteSpace: "nowrap" }}>
                            {tool === "text"
                                ? `Font: ${Math.max(14, strokeWidth * 4)}px`
                                : tool === "pixelate"
                                  ? `Block: ${Math.max(8, strokeWidth * 2)}px`
                                  : `Size: ${strokeWidth}px`}
                        </Text>
                        <Slider
                            aria-label="Brush or text size"
                            min={1}
                            max={32}
                            value={strokeWidth}
                            onChange={onStrokeWidthChange}
                            w={110}
                            size="sm"
                        />
                    </Group>

                    {showFillToggle && (
                        <Switch
                            label="Fill shape"
                            size="xs"
                            checked={filled}
                            onChange={(event) => onFilledChange(event.currentTarget.checked)}
                        />
                    )}

                    <Select
                        aria-label="Canvas background"
                        size="xs"
                        w={150}
                        value={background}
                        onChange={(value) => {
                            if (value) {
                                onBackgroundChange(value as SketchBackground);
                            }
                        }}
                        data={[
                            { value: "white", label: "White canvas" },
                            { value: "grid", label: "Grid paper" },
                            { value: "dark", label: "Dark board" },
                            { value: "transparent", label: "Transparent" },
                        ]}
                    />
                </Group>
            </Stack>
        </Paper>
    );
}

export default SketchpadToolbar;
