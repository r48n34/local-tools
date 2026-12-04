import {
    ActionIcon,
    Alert,
    Badge,
    Box,
    Button,
    Divider,
    Group,
    Loader,
    Modal,
    Paper,
    Progress,
    RangeSlider,
    SimpleGrid,
    Stack,
    Text,
    TextInput,
    ThemeIcon,
    Tooltip,
} from "@mantine/core";
import {
    IconAlertTriangle,
    IconClock,
    IconDownload,
    IconPlayerPause,
    IconPlayerPlay,
    IconRefresh,
    IconScissors,
    IconShieldCheck,
} from "@tabler/icons-react";
import { useEffect, useRef, useState } from "react";
import type {
    AudioExtractionSuccess,
    AudioTrimPhase,
    AudioTrimSelection,
} from "../../../types/audioExtractor";
import {
    formatAudioTimestamp,
    getTrimmedDownloadName,
    parseAudioTimestamp,
} from "../../../utils/audioExtractorUtils";
import { trimAudio } from "../../../utils/audioTrimmer";

interface TimeFieldProps {
    label: string;
    value: number;
    min: number;
    max: number;
    disabled?: boolean;
    onChange: (value: number) => void;
}

function TimeField({ label, value, min, max, disabled = false, onChange }: TimeFieldProps) {
    const [draft, setDraft] = useState(() => formatAudioTimestamp(value));
    const [focused, setFocused] = useState(false);

    useEffect(() => {
        if (!focused) {
            setDraft(formatAudioTimestamp(value));
        }
    }, [value, focused]);

    function commit() {
        const parsed = parseAudioTimestamp(draft);
        if (parsed === null) {
            setDraft(formatAudioTimestamp(value));
            return;
        }
        const clamped = Math.min(Math.max(parsed, min), max);
        onChange(clamped);
        setDraft(formatAudioTimestamp(clamped));
    }

    return (
        <TextInput
            label={label}
            value={draft}
            onChange={(event) => setDraft(event.currentTarget.value)}
            onFocus={(event) => {
                setFocused(true);
                event.currentTarget.select();
            }}
            onBlur={() => {
                commit();
                setFocused(false);
            }}
            onKeyDown={(event) => {
                if (event.key === "Enter") {
                    event.currentTarget.blur();
                }
            }}
            leftSection={<IconClock size={16} />}
            placeholder="0:00.0"
            disabled={disabled}
            radius="md"
            size="md"
        />
    );
}

interface TrimAudioModalProps {
    opened: boolean;
    result: AudioExtractionSuccess | null;
    trim?: AudioTrimSelection;
    onClose: () => void;
    onApply: (selection: AudioTrimSelection) => void;
}

function TrimAudioModal({ opened, result, trim, onClose, onApply }: TrimAudioModalProps) {
    const [start, setStart] = useState(0);
    const [end, setEnd] = useState(0);
    const [duration, setDuration] = useState(0);
    const [currentTime, setCurrentTime] = useState(0);
    const [working, setWorking] = useState(false);
    const [phase, setPhase] = useState<AudioTrimPhase | null>(null);
    const [error, setError] = useState<string | null>(null);
    const [previewing, setPreviewing] = useState(false);
    const [audioUrl, setAudioUrl] = useState<string | null>(null);
    const abortRef = useRef<AbortController | null>(null);
    const audioRef = useRef<HTMLAudioElement>(null);

    useEffect(() => {
        if (!result) {
            setAudioUrl(null);
            return;
        }
        const url = URL.createObjectURL(result.blob);
        setAudioUrl(url);
        return () => URL.revokeObjectURL(url);
    }, [result]);

    useEffect(() => {
        if (!opened || !result) {
            return;
        }
        const nextDuration = result.duration > 0 ? result.duration : 0;
        setDuration(nextDuration);
        setStart(trim?.start ?? 0);
        setEnd(trim?.end ?? nextDuration);
        setCurrentTime(trim?.start ?? 0);
        setWorking(false);
        setPhase(null);
        setError(null);
        setPreviewing(false);
    }, [opened, result, trim]);

    useEffect(() => {
        if (!opened) {
            abortRef.current?.abort();
            audioRef.current?.pause();
            setPreviewing(false);
        }
    }, [opened]);

    useEffect(
        () => () => {
            abortRef.current?.abort();
        },
        [],
    );

    useEffect(() => {
        if (previewing) {
            return;
        }
        setCurrentTime(start);
        const audio = audioRef.current;
        if (audio && audio.readyState >= 1) {
            audio.currentTime = start;
        }
    }, [start, previewing]);

    function handleClose() {
        abortRef.current?.abort();
        audioRef.current?.pause();
        setPreviewing(false);
        onClose();
    }

    function handleLoadedMetadata() {
        const mediaDuration = audioRef.current?.duration;
        if (!Number.isFinite(mediaDuration) || !mediaDuration || mediaDuration <= 0) {
            return;
        }
        if (result && result.duration > 0) {
            return;
        }
        setDuration(mediaDuration);
        setStart(0);
        setEnd(mediaDuration);
    }

    function handleTimeUpdate() {
        const audio = audioRef.current;
        if (!audio) {
            return;
        }
        setCurrentTime(audio.currentTime);

        if (previewing && audio.currentTime >= end) {
            audio.pause();
            setPreviewing(false);
            setCurrentTime(end);
        }
    }

    function togglePreview() {
        const audio = audioRef.current;
        if (!audio) {
            return;
        }
        if (previewing) {
            audio.pause();
            setPreviewing(false);
            return;
        }
        if (end <= start) {
            return;
        }
        audio.currentTime = start;
        setCurrentTime(start);
        void audio
            .play()
            .then(() => setPreviewing(true))
            .catch(() => setPreviewing(false));
    }

    function handleRangeChange([nextStart, nextEnd]: [number, number]) {
        setStart(nextStart);
        setEnd(nextEnd);
    }

    function resetRange() {
        setStart(0);
        setEnd(duration);
    }

    async function handleTrimAndDownload() {
        if (!result || working) {
            return;
        }
        if (duration <= 0) {
            setError("This file has no known duration.");
            return;
        }
        if (end - start < 0.1) {
            setError("Choose a range of at least 0.1 seconds.");
            return;
        }

        const controller = new AbortController();
        abortRef.current = controller;
        setWorking(true);
        setError(null);
        setPhase("loading");
        audioRef.current?.pause();
        setPreviewing(false);

        try {
            const blob = await trimAudio(result, start, end, setPhase, controller.signal);
            const fileName = getTrimmedDownloadName(result.fileName, start, end);
            onApply({ start, end, blob, fileName });
            onClose();
        } catch (caught) {
            if (
                controller.signal.aborted ||
                (caught instanceof DOMException && caught.name === "AbortError")
            ) {
                return;
            }
            setError("The audio could not be trimmed. Try a shorter range or reload the page.");
        } finally {
            abortRef.current = null;
            setWorking(false);
            setPhase(null);
        }
    }

    const selectedDuration = Math.max(0, end - start);
    const isFullRange = duration > 0 && start <= 0.01 && end >= duration - 0.05;
    const playProgress =
        duration > 0 ? Math.min(100, Math.max(0, (currentTime / duration) * 100)) : 0;

    return (
        <Modal
            opened={opened}
            onClose={handleClose}
            title={
                <Group gap="sm" wrap="nowrap">
                    <ThemeIcon size={34} radius="md" variant="light" color="blue" aria-hidden>
                        <IconScissors size={18} stroke={1.8} />
                    </ThemeIcon>
                    <Box>
                        <Text fw={600} fz="lg" lh={1.2}>
                            Trim audio
                        </Text>
                        <Text size="xs" c="dimmed">
                            Set the start and end time
                        </Text>
                    </Box>
                </Group>
            }
            centered
            size="lg"
            radius="lg"
            padding="lg"
            closeOnClickOutside={!working}
        >
            {result && (
                <Stack gap="lg">
                    {audioUrl && (
                        <audio
                            ref={audioRef}
                            src={audioUrl}
                            preload="metadata"
                            onTimeUpdate={handleTimeUpdate}
                            onPause={() => setPreviewing(false)}
                            onEnded={() => setPreviewing(false)}
                            onLoadedMetadata={handleLoadedMetadata}
                            style={{ display: "none" }}
                        />
                    )}

                    <Paper withBorder radius="md" p="md" bg="var(--mantine-color-gray-light)">
                        <Group gap="md" wrap="nowrap" align="center">
                            <Tooltip
                                label={previewing ? "Pause preview" : "Play selected range"}
                                withArrow
                            >
                                <ActionIcon
                                    data-autofocus
                                    size={52}
                                    radius="xl"
                                    variant="filled"
                                    color="blue"
                                    aria-label={
                                        previewing ? "Pause preview" : "Play selected range"
                                    }
                                    onClick={togglePreview}
                                    disabled={working || duration <= 0}
                                >
                                    {previewing ? (
                                        <IconPlayerPause size={22} />
                                    ) : (
                                        <IconPlayerPlay size={22} />
                                    )}
                                </ActionIcon>
                            </Tooltip>

                            <Stack gap={6} style={{ flex: 1, minWidth: 0 }}>
                                <Group justify="space-between" gap="sm" wrap="nowrap">
                                    <Text size="sm" fw={600} truncate title={result.fileName}>
                                        {result.fileName}
                                    </Text>
                                    <Text
                                        size="xs"
                                        c="dimmed"
                                        ff="monospace"
                                        style={{ flexShrink: 0 }}
                                    >
                                        {formatAudioTimestamp(currentTime)} /{" "}
                                        {formatAudioTimestamp(duration)}
                                    </Text>
                                </Group>

                                <Progress
                                    value={playProgress}
                                    size="sm"
                                    radius="xl"
                                    bg="var(--mantine-color-default-border)"
                                />
                                <Text size="xs" c="dimmed">
                                    Preview plays only the selected range.
                                </Text>
                            </Stack>
                        </Group>
                    </Paper>

                    <Stack gap="sm">
                        <Group justify="space-between" align="center" gap="sm">
                            <Text fw={600} size="sm">
                                Trim range
                            </Text>
                            <Group gap={8} wrap="nowrap">
                                <Badge variant="light" color="blue" radius="sm">
                                    {formatAudioTimestamp(selectedDuration)}
                                </Badge>
                                <Button
                                    variant="subtle"
                                    size="compact-sm"
                                    leftSection={<IconRefresh size={14} />}
                                    onClick={resetRange}
                                    disabled={working || duration <= 0 || isFullRange}
                                >
                                    Full track
                                </Button>
                            </Group>
                        </Group>

                        <RangeSlider
                            min={0}
                            max={Math.max(duration, 0.1)}
                            step={0.1}
                            minRange={0.1}
                            size="lg"
                            radius="xl"
                            value={[start, end]}
                            onChange={handleRangeChange}
                            label={(value) => formatAudioTimestamp(value)}
                            thumbFromLabel="Start time"
                            thumbToLabel="End time"
                            disabled={working || duration <= 0}
                        />

                        <SimpleGrid cols={{ base: 1, sm: 2 }} spacing="md">
                            <TimeField
                                label="Start time"
                                value={start}
                                min={0}
                                max={Math.max(0, end - 0.1)}
                                disabled={working || duration <= 0}
                                onChange={setStart}
                            />
                            <TimeField
                                label="End time"
                                value={end}
                                min={Math.min(duration, start + 0.1)}
                                max={duration}
                                disabled={working || duration <= 0}
                                onChange={setEnd}
                            />
                        </SimpleGrid>
                    </Stack>

                    {working && (
                        <Group gap="xs">
                            <Loader size="xs" />
                            <Text size="sm" c="dimmed">
                                {phase === "loading"
                                    ? "Loading the local trimming engine…"
                                    : "Trimming audio locally…"}
                            </Text>
                        </Group>
                    )}

                    {error && (
                        <Alert color="red" variant="light" icon={<IconAlertTriangle />} p="sm">
                            <Text size="sm">{error}</Text>
                        </Alert>
                    )}

                    <Divider />

                    <Group justify="space-between" align="center" gap="sm" wrap="wrap">
                        <Group gap={6}>
                            <IconShieldCheck size={15} color="var(--mantine-color-teal-6)" />
                            <Text size="xs" c="dimmed">
                                Trimmed in your browser
                            </Text>
                        </Group>

                        <Group gap="sm">
                            <Button variant="default" onClick={handleClose}>
                                Cancel
                            </Button>
                            <Button
                                leftSection={
                                    isFullRange ? (
                                        <IconDownload size={16} />
                                    ) : (
                                        <IconScissors size={16} />
                                    )
                                }
                                onClick={() => void handleTrimAndDownload()}
                                loading={working}
                                disabled={duration <= 0}
                            >
                                {isFullRange ? "Download full track" : "Trim & download"}
                            </Button>
                        </Group>
                    </Group>
                </Stack>
            )}
        </Modal>
    );
}

export default TrimAudioModal;
