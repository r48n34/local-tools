import {
    ActionIcon,
    Badge,
    Box,
    Group,
    Stack,
    Text,
    Textarea,
    TextInput,
    Tooltip,
} from "@mantine/core";
import { IconClockEdit, IconPlayerPlay, IconPlus, IconTrash } from "@tabler/icons-react";
import { memo, useEffect, useState } from "react";
import type { SubtitleCue, SubtitleIssue } from "../../../types/subtitleEditor";
import { formatSrtTime, parseTimestampMs } from "../../../utils/subtitleParser";

interface CueRowProps {
    cue: SubtitleCue;
    index: number;
    isActive: boolean;
    issues: SubtitleIssue[];
    hasVideo: boolean;
    onUpdate: (id: string, patch: Partial<Pick<SubtitleCue, "startMs" | "endMs" | "text">>) => void;
    onDelete: (id: string) => void;
    onInsertAfter: (id: string) => void;
    onSeekVideo?: (seconds: number) => void;
    onCaptureVideoTime?: (id: string, field: "startMs" | "endMs") => void;
}

const CueRow = memo(function CueRow({
    cue,
    index,
    isActive,
    issues,
    hasVideo,
    onUpdate,
    onDelete,
    onInsertAfter,
    onSeekVideo,
    onCaptureVideoTime,
}: CueRowProps) {
    const [startDraft, setStartDraft] = useState(formatSrtTime(cue.startMs));
    const [endDraft, setEndDraft] = useState(formatSrtTime(cue.endMs));

    useEffect(() => {
        setStartDraft(formatSrtTime(cue.startMs));
    }, [cue.startMs]);

    useEffect(() => {
        setEndDraft(formatSrtTime(cue.endMs));
    }, [cue.endMs]);

    const durationSec = Math.max(0, (cue.endMs - cue.startMs) / 1000);
    const charCount = cue.text.replace(/\s+/g, "").length;
    const cps = durationSec > 0 ? Math.round(charCount / durationSec) : 0;

    const commitTime = (field: "startMs" | "endMs", raw: string) => {
        const parsed = parseTimestampMs(raw);
        if (parsed !== null) {
            onUpdate(cue.id, { [field]: parsed });
        } else {
            if (field === "startMs") {
                setStartDraft(formatSrtTime(cue.startMs));
            } else {
                setEndDraft(formatSrtTime(cue.endMs));
            }
        }
    };

    return (
        <Box
            p="xs"
            style={{
                border: isActive
                    ? "1.5px solid var(--mantine-color-blue-5)"
                    : "1px solid var(--mantine-color-default-border)",
                borderRadius: "var(--mantine-radius-sm)",
                background: isActive ? "var(--mantine-color-blue-light)" : undefined,
            }}
        >
            <Stack gap="xs">
                <Group justify="space-between" wrap="wrap" gap="xs">
                    <Group gap="xs" wrap="wrap">
                        <Badge size="sm" variant="light" color={isActive ? "blue" : "gray"}>
                            #{index + 1}
                        </Badge>
                        <TextInput
                            size="xs"
                            w={124}
                            ff="monospace"
                            aria-label={`Cue ${index + 1} start time`}
                            value={startDraft}
                            onChange={(e) => setStartDraft(e.currentTarget.value)}
                            onBlur={() => commitTime("startMs", startDraft)}
                        />
                        {hasVideo && onCaptureVideoTime && (
                            <Tooltip label="Set start to current video time">
                                <ActionIcon
                                    size="sm"
                                    variant="subtle"
                                    onClick={() => onCaptureVideoTime(cue.id, "startMs")}
                                    aria-label="Set start from video"
                                >
                                    <IconClockEdit size={14} />
                                </ActionIcon>
                            </Tooltip>
                        )}
                        <Text size="xs" c="dimmed">
                            →
                        </Text>
                        <TextInput
                            size="xs"
                            w={124}
                            ff="monospace"
                            aria-label={`Cue ${index + 1} end time`}
                            value={endDraft}
                            onChange={(e) => setEndDraft(e.currentTarget.value)}
                            onBlur={() => commitTime("endMs", endDraft)}
                        />
                        {hasVideo && onCaptureVideoTime && (
                            <Tooltip label="Set end to current video time">
                                <ActionIcon
                                    size="sm"
                                    variant="subtle"
                                    onClick={() => onCaptureVideoTime(cue.id, "endMs")}
                                    aria-label="Set end from video"
                                >
                                    <IconClockEdit size={14} />
                                </ActionIcon>
                            </Tooltip>
                        )}
                        <Text size="xs" c="dimmed">
                            {durationSec.toFixed(1)}s · {cps} cps
                        </Text>
                    </Group>

                    <Group gap={4}>
                        {hasVideo && onSeekVideo && (
                            <Tooltip label="Jump video to this cue">
                                <ActionIcon
                                    size="sm"
                                    variant="subtle"
                                    color="blue"
                                    onClick={() => onSeekVideo(cue.startMs / 1000)}
                                    aria-label="Seek video to cue"
                                >
                                    <IconPlayerPlay size={14} />
                                </ActionIcon>
                            </Tooltip>
                        )}
                        <Tooltip label="Insert cue after">
                            <ActionIcon
                                size="sm"
                                variant="subtle"
                                onClick={() => onInsertAfter(cue.id)}
                                aria-label="Insert cue after"
                            >
                                <IconPlus size={14} />
                            </ActionIcon>
                        </Tooltip>
                        <Tooltip label="Delete cue">
                            <ActionIcon
                                size="sm"
                                variant="subtle"
                                color="red"
                                onClick={() => onDelete(cue.id)}
                                aria-label="Delete cue"
                            >
                                <IconTrash size={14} />
                            </ActionIcon>
                        </Tooltip>
                    </Group>
                </Group>

                <Textarea
                    size="xs"
                    autosize
                    minRows={1}
                    maxRows={4}
                    aria-label={`Cue ${index + 1} text`}
                    value={cue.text}
                    onChange={(e) => onUpdate(cue.id, { text: e.currentTarget.value })}
                />

                {issues.length > 0 && (
                    <Group gap={6} wrap="wrap">
                        {issues.map((issue, idx) => (
                            <Badge
                                key={`${issue.kind}-${idx}`}
                                size="xs"
                                variant="light"
                                color={
                                    issue.kind === "invalid-range" || issue.kind === "overlap"
                                        ? "red"
                                        : "yellow"
                                }
                            >
                                {issue.message}
                            </Badge>
                        ))}
                    </Group>
                )}
            </Stack>
        </Box>
    );
});

export default CueRow;
