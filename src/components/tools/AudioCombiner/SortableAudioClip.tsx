import { useSortable } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import {
    ActionIcon,
    Badge,
    Box,
    Button,
    Card,
    Group,
    RangeSlider,
    Stack,
    Text,
    Tooltip,
} from "@mantine/core";
import {
    IconArrowDown,
    IconArrowUp,
    IconCopy,
    IconGripVertical,
    IconPlayerPause,
    IconPlayerPlay,
    IconScissors,
    IconTrash,
} from "@tabler/icons-react";
import { useState } from "react";
import type { AudioCombinerClip } from "../../../types/audioCombiner";
import {
    getEffectiveClipDuration,
    isClipTrimmed,
    MIN_CLIP_TRIM_DURATION,
} from "../../../utils/audioCombinerUtils";
import {
    formatAudioDuration,
    formatAudioTimestamp,
    formatFileSize,
} from "../../../utils/audioExtractorUtils";

interface SortableAudioClipProps {
    clip: AudioCombinerClip;
    index: number;
    total: number;
    playing: boolean;
    disabled: boolean;
    onChange: (clip: AudioCombinerClip) => void;
    onTogglePlay: (id: string) => void;
    onMoveUp: (index: number) => void;
    onMoveDown: (index: number) => void;
    onDuplicate: (id: string) => void;
    onRemove: (id: string) => void;
}

function SortableAudioClip({
    clip,
    index,
    total,
    playing,
    disabled,
    onChange,
    onTogglePlay,
    onMoveUp,
    onMoveDown,
    onDuplicate,
    onRemove,
}: SortableAudioClipProps) {
    const [trimOpen, setTrimOpen] = useState(false);
    const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
        id: clip.id,
        disabled,
    });

    const trimmed = isClipTrimmed(clip);
    const effectiveDuration = getEffectiveClipDuration(clip);
    const canTrim = clip.duration !== null && clip.duration > MIN_CLIP_TRIM_DURATION;
    const sliderMax = clip.duration ?? 0;
    const sliderEnd = clip.trimEnd ?? sliderMax;

    return (
        <Card
            ref={setNodeRef}
            withBorder
            radius="md"
            p="sm"
            shadow={isDragging ? "md" : undefined}
            style={{
                transform: CSS.Transform.toString(transform),
                transition,
                opacity: isDragging ? 0.65 : 1,
                borderColor: playing ? "var(--mantine-color-blue-5)" : undefined,
                position: "relative",
                zIndex: isDragging ? 2 : "auto",
            }}
        >
            <Stack gap="xs">
                <Group justify="space-between" align="center" wrap="wrap" gap="xs">
                    <Group gap="xs" wrap="nowrap" style={{ minWidth: 0, flex: 1 }}>
                        <Tooltip label="Drag to reorder">
                            <ActionIcon
                                variant="subtle"
                                color="gray"
                                size="md"
                                disabled={disabled}
                                aria-label={`Drag ${clip.name} to reorder`}
                                {...attributes}
                                {...listeners}
                            >
                                <IconGripVertical size={18} />
                            </ActionIcon>
                        </Tooltip>

                        <Badge variant="light" color="gray" size="sm" miw={34}>
                            #{index + 1}
                        </Badge>

                        <Tooltip label={playing ? "Pause preview" : "Play preview"}>
                            <ActionIcon
                                variant={playing ? "filled" : "light"}
                                color="blue"
                                size="md"
                                aria-label={playing ? `Pause ${clip.name}` : `Play ${clip.name}`}
                                onClick={() => onTogglePlay(clip.id)}
                            >
                                {playing ? (
                                    <IconPlayerPause size={16} />
                                ) : (
                                    <IconPlayerPlay size={16} />
                                )}
                            </ActionIcon>
                        </Tooltip>

                        <Box style={{ minWidth: 0, flex: 1 }}>
                            <Group gap="xs" wrap="nowrap">
                                <Text size="sm" fw={500} truncate="end">
                                    {clip.name}
                                </Text>
                                {trimmed && (
                                    <Badge size="xs" variant="light" color="grape">
                                        Trimmed
                                    </Badge>
                                )}
                            </Group>
                            <Text size="xs" c="dimmed">
                                {formatFileSize(clip.file.size)}
                                {effectiveDuration !== null
                                    ? ` · ${formatAudioDuration(effectiveDuration)}`
                                    : " · duration detected on merge"}
                                {trimmed && clip.duration !== null
                                    ? ` (from ${formatAudioTimestamp(clip.trimStart)} to ${formatAudioTimestamp(sliderEnd)})`
                                    : ""}
                            </Text>
                        </Box>
                    </Group>

                    <Group gap={4} wrap="nowrap">
                        <Tooltip
                            label={
                                canTrim
                                    ? trimOpen
                                        ? "Hide trim controls"
                                        : "Trim clip"
                                    : "Trimming unavailable when browser cannot read duration"
                            }
                        >
                            <ActionIcon
                                variant={trimOpen || trimmed ? "light" : "subtle"}
                                color={trimmed ? "grape" : "blue"}
                                size="md"
                                disabled={!canTrim || disabled}
                                aria-label={`Trim ${clip.name}`}
                                onClick={() => setTrimOpen((open) => !open)}
                            >
                                <IconScissors size={16} />
                            </ActionIcon>
                        </Tooltip>

                        <Tooltip label="Move up">
                            <ActionIcon
                                variant="subtle"
                                color="gray"
                                size="md"
                                disabled={index === 0 || disabled}
                                aria-label={`Move ${clip.name} up`}
                                onClick={() => onMoveUp(index)}
                            >
                                <IconArrowUp size={16} />
                            </ActionIcon>
                        </Tooltip>

                        <Tooltip label="Move down">
                            <ActionIcon
                                variant="subtle"
                                color="gray"
                                size="md"
                                disabled={index === total - 1 || disabled}
                                aria-label={`Move ${clip.name} down`}
                                onClick={() => onMoveDown(index)}
                            >
                                <IconArrowDown size={16} />
                            </ActionIcon>
                        </Tooltip>

                        <Tooltip label="Duplicate clip">
                            <ActionIcon
                                variant="subtle"
                                color="gray"
                                size="md"
                                disabled={disabled}
                                aria-label={`Duplicate ${clip.name}`}
                                onClick={() => onDuplicate(clip.id)}
                            >
                                <IconCopy size={16} />
                            </ActionIcon>
                        </Tooltip>

                        <Tooltip label="Remove clip">
                            <ActionIcon
                                variant="subtle"
                                color="red"
                                size="md"
                                disabled={disabled}
                                aria-label={`Remove ${clip.name}`}
                                onClick={() => onRemove(clip.id)}
                            >
                                <IconTrash size={16} />
                            </ActionIcon>
                        </Tooltip>
                    </Group>
                </Group>

                {canTrim && trimOpen && (
                    <Box pt="xs" px="xs">
                        <Group justify="space-between" mb={6}>
                            <Text size="xs" c="dimmed" ff="monospace">
                                {formatAudioTimestamp(clip.trimStart)} –{" "}
                                {formatAudioTimestamp(sliderEnd)} (
                                {formatAudioTimestamp(Math.max(0, sliderEnd - clip.trimStart))})
                            </Text>
                            {trimmed && (
                                <Button
                                    size="compact-xs"
                                    variant="subtle"
                                    disabled={disabled}
                                    onClick={() =>
                                        onChange({
                                            ...clip,
                                            trimStart: 0,
                                            trimEnd: clip.duration,
                                        })
                                    }
                                >
                                    Reset trim
                                </Button>
                            )}
                        </Group>
                        <RangeSlider
                            min={0}
                            max={sliderMax}
                            minRange={Math.min(MIN_CLIP_TRIM_DURATION, sliderMax)}
                            step={0.1}
                            disabled={disabled}
                            value={[clip.trimStart, Math.min(sliderEnd, sliderMax)]}
                            label={(value) => formatAudioTimestamp(value)}
                            thumbFromLabel="Trim start"
                            thumbToLabel="Trim end"
                            onChange={([trimStart, rawTrimEnd]) => {
                                const snappedEnd =
                                    sliderMax - rawTrimEnd < 0.099 ? sliderMax : rawTrimEnd;
                                onChange({ ...clip, trimStart, trimEnd: snappedEnd });
                            }}
                        />
                    </Box>
                )}
            </Stack>
        </Card>
    );
}

export default SortableAudioClip;
