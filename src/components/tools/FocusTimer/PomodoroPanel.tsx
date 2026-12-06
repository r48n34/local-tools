import {
    Badge,
    Button,
    Collapse,
    Group,
    NumberInput,
    Paper,
    RingProgress,
    SegmentedControl,
    SimpleGrid,
    Stack,
    Switch,
    Table,
    Text,
    TextInput,
} from "@mantine/core";
import {
    IconBellRinging,
    IconPlayerPause,
    IconPlayerPlay,
    IconPlayerSkipForward,
    IconRotateClockwise,
    IconSettings,
    IconTrash,
} from "@tabler/icons-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import toast from "react-hot-toast";

import type { FocusSessionEntry, PomodoroPhase, PomodoroSettings } from "../../../types/focusTimer";
import { playBreakCompleteChime, playFocusCompleteChime } from "../../../utils/focusTimerAudio";
import { loadFocusTimerState, saveFocusTimerState } from "../../../utils/focusTimerStorage";
import {
    formatCountdown,
    getNextPomodoroStep,
    getPhaseDurationMinutes,
    getPhaseDurationMs,
    PHASE_COLORS,
    PHASE_LABELS,
    summarizeTodaySessions,
} from "../../../utils/focusTimerUtils";
import CopyBtn from "../../common/CopyBtn";

type PomodoroPanelProps = {
    onActiveTitleChange: (title: string | null) => void;
};

function makeSessionId(): string {
    return typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
        ? crypto.randomUUID()
        : `${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

function PomodoroPanel({ onActiveTitleChange }: PomodoroPanelProps) {
    const initialState = useMemo(() => loadFocusTimerState(), []);
    const [settings, setSettings] = useState<PomodoroSettings>(initialState.settings);
    const [sessions, setSessions] = useState<FocusSessionEntry[]>(initialState.sessions);

    const [phase, setPhase] = useState<PomodoroPhase>("focus");
    const [taskLabel, setTaskLabel] = useState("");
    const [completedFocusInCycle, setCompletedFocusInCycle] = useState(0);
    const [remainingMs, setRemainingMs] = useState(() =>
        getPhaseDurationMs("focus", initialState.settings),
    );
    const [running, setRunning] = useState(false);
    const [settingsOpen, setSettingsOpen] = useState(false);

    const endTimeRef = useRef<number | null>(null);

    // Persist settings & sessions locally whenever they change.
    useEffect(() => {
        saveFocusTimerState({
            version: 1,
            settings,
            sessions,
        });
    }, [settings, sessions]);

    // Update page title while Pomodoro timer is running.
    useEffect(() => {
        if (running) {
            onActiveTitleChange(`${formatCountdown(remainingMs)} · ${PHASE_LABELS[phase]}`);
        } else {
            onActiveTitleChange(null);
        }
    }, [running, remainingMs, phase, onActiveTitleChange]);

    useEffect(() => {
        return () => onActiveTitleChange(null);
    }, [onActiveTitleChange]);

    const completePhase = useCallback(
        (skipped: boolean) => {
            if (!skipped) {
                if (settings.sound) {
                    if (phase === "focus") {
                        playFocusCompleteChime();
                    } else {
                        playBreakCompleteChime();
                    }
                }

                const completedEntry: FocusSessionEntry = {
                    id: makeSessionId(),
                    phase,
                    label: taskLabel.trim() || PHASE_LABELS[phase],
                    durationMinutes: getPhaseDurationMinutes(phase, settings),
                    completedAt: new Date().toISOString(),
                };
                setSessions((prev) => [completedEntry, ...prev].slice(0, 100));
                toast.success(`${PHASE_LABELS[phase]} complete!`);
            }

            const { nextPhase, nextCompletedFocusInCycle } = getNextPomodoroStep(
                phase,
                completedFocusInCycle,
                settings.roundsBeforeLongBreak,
            );
            const nextDuration = getPhaseDurationMs(nextPhase, settings);
            setPhase(nextPhase);
            setCompletedFocusInCycle(nextCompletedFocusInCycle);
            setRemainingMs(nextDuration);

            if (!skipped && settings.autoStartNext) {
                endTimeRef.current = Date.now() + nextDuration;
                setRunning(true);
            } else {
                endTimeRef.current = null;
                setRunning(false);
            }
        },
        [phase, completedFocusInCycle, settings, taskLabel],
    );

    useEffect(() => {
        if (!running) {
            return;
        }
        const timer = window.setInterval(() => {
            if (endTimeRef.current === null) {
                return;
            }
            const nextRemaining = endTimeRef.current - Date.now();
            if (nextRemaining <= 0) {
                endTimeRef.current = null;
                setRemainingMs(0);
                completePhase(false);
            } else {
                setRemainingMs(nextRemaining);
            }
        }, 250);

        return () => window.clearInterval(timer);
    }, [running, completePhase]);

    const handleToggleRun = () => {
        if (running) {
            if (endTimeRef.current !== null) {
                setRemainingMs(Math.max(0, endTimeRef.current - Date.now()));
            }
            endTimeRef.current = null;
            setRunning(false);
        } else {
            const duration = remainingMs > 0 ? remainingMs : getPhaseDurationMs(phase, settings);
            endTimeRef.current = Date.now() + duration;
            setRemainingMs(duration);
            setRunning(true);
        }
    };

    const handleReset = () => {
        endTimeRef.current = null;
        setRunning(false);
        setRemainingMs(getPhaseDurationMs(phase, settings));
    };

    const handleSelectPhase = (next: string) => {
        const nextPhase = next as PomodoroPhase;
        endTimeRef.current = null;
        setRunning(false);
        setPhase(nextPhase);
        setRemainingMs(getPhaseDurationMs(nextPhase, settings));
    };

    const updateSettings = (patch: Partial<PomodoroSettings>) => {
        setSettings((prev) => {
            const next = { ...prev, ...patch };
            if (!running) {
                setRemainingMs(getPhaseDurationMs(phase, next));
            }
            return next;
        });
    };

    const totalPhaseMs = getPhaseDurationMs(phase, settings);
    const progressPercent =
        totalPhaseMs > 0 ? Math.max(0, Math.min(100, (remainingMs / totalPhaseMs) * 100)) : 0;

    const todaySummary = useMemo(() => summarizeTodaySessions(sessions), [sessions]);

    const sessionLogText = useMemo(
        () =>
            sessions
                .slice(0, 20)
                .map(
                    (entry) =>
                        `${new Date(entry.completedAt).toLocaleTimeString([], {
                            hour: "2-digit",
                            minute: "2-digit",
                        })} | ${PHASE_LABELS[entry.phase]} (${entry.durationMinutes}m) — ${entry.label}`,
                )
                .join("\n"),
        [sessions],
    );

    return (
        <Stack gap="md">
            <Paper withBorder radius="md" p="lg">
                <Stack gap="md" align="center">
                    <SegmentedControl
                        value={phase}
                        onChange={handleSelectPhase}
                        data={[
                            { label: "Focus", value: "focus" },
                            { label: "Short Break", value: "shortBreak" },
                            { label: "Long Break", value: "longBreak" },
                        ]}
                    />

                    <TextInput
                        placeholder="What are you focusing on? (optional)"
                        value={taskLabel}
                        onChange={(event) => setTaskLabel(event.currentTarget.value)}
                        w="100%"
                        maw={420}
                    />

                    <RingProgress
                        size={230}
                        thickness={10}
                        roundCaps
                        sections={[{ value: progressPercent, color: PHASE_COLORS[phase] }]}
                        label={
                            <Stack gap={2} align="center">
                                <Text
                                    fz={42}
                                    fw={600}
                                    style={{
                                        fontFamily: "var(--mantine-font-family-monospace)",
                                        fontVariantNumeric: "tabular-nums",
                                        lineHeight: 1.1,
                                    }}
                                >
                                    {formatCountdown(remainingMs)}
                                </Text>
                                <Badge variant="light" color={PHASE_COLORS[phase]} size="sm">
                                    {PHASE_LABELS[phase]}
                                </Badge>
                            </Stack>
                        }
                    />

                    <Group gap="xs">
                        {Array.from({ length: settings.roundsBeforeLongBreak }).map((_, idx) => {
                            const filled = idx < completedFocusInCycle;
                            return (
                                <Badge
                                    key={idx}
                                    size="xs"
                                    circle
                                    variant={filled ? "filled" : "outline"}
                                    color="teal"
                                >
                                    {idx + 1}
                                </Badge>
                            );
                        })}
                        <Text size="xs" c="dimmed" ml={4}>
                            Round{" "}
                            {Math.min(completedFocusInCycle + 1, settings.roundsBeforeLongBreak)} of{" "}
                            {settings.roundsBeforeLongBreak}
                        </Text>
                    </Group>

                    <Group gap="sm" wrap="wrap" justify="center">
                        <Button
                            size="md"
                            color={PHASE_COLORS[phase]}
                            leftSection={
                                running ? (
                                    <IconPlayerPause size={18} />
                                ) : (
                                    <IconPlayerPlay size={18} />
                                )
                            }
                            onClick={handleToggleRun}
                        >
                            {running ? "Pause" : "Start"}
                        </Button>

                        <Button
                            size="md"
                            variant="light"
                            leftSection={<IconRotateClockwise size={18} />}
                            onClick={handleReset}
                        >
                            Reset
                        </Button>

                        <Button
                            size="md"
                            variant="subtle"
                            leftSection={<IconPlayerSkipForward size={18} />}
                            onClick={() => completePhase(true)}
                        >
                            Skip
                        </Button>

                        <Button
                            size="md"
                            variant="subtle"
                            leftSection={<IconSettings size={18} />}
                            onClick={() => setSettingsOpen((prev) => !prev)}
                        >
                            Settings
                        </Button>
                    </Group>
                </Stack>
            </Paper>

            <Collapse expanded={settingsOpen}>
                <Paper withBorder radius="md" p="md">
                    <Stack gap="md">
                        <Text size="sm" fw={500}>
                            Timer Preferences (saved locally)
                        </Text>

                        <SimpleGrid cols={{ base: 2, sm: 4 }} spacing="sm">
                            <NumberInput
                                label="Focus (min)"
                                min={1}
                                max={180}
                                value={settings.focusMinutes}
                                onChange={(val) => {
                                    const num = Number(val);
                                    if (Number.isFinite(num) && num >= 1) {
                                        updateSettings({
                                            focusMinutes: Math.min(180, Math.round(num)),
                                        });
                                    }
                                }}
                            />
                            <NumberInput
                                label="Short break (min)"
                                min={1}
                                max={60}
                                value={settings.shortBreakMinutes}
                                onChange={(val) => {
                                    const num = Number(val);
                                    if (Number.isFinite(num) && num >= 1) {
                                        updateSettings({
                                            shortBreakMinutes: Math.min(60, Math.round(num)),
                                        });
                                    }
                                }}
                            />
                            <NumberInput
                                label="Long break (min)"
                                min={1}
                                max={120}
                                value={settings.longBreakMinutes}
                                onChange={(val) => {
                                    const num = Number(val);
                                    if (Number.isFinite(num) && num >= 1) {
                                        updateSettings({
                                            longBreakMinutes: Math.min(120, Math.round(num)),
                                        });
                                    }
                                }}
                            />
                            <NumberInput
                                label="Rounds / cycle"
                                min={1}
                                max={12}
                                value={settings.roundsBeforeLongBreak}
                                onChange={(val) => {
                                    const num = Number(val);
                                    if (Number.isFinite(num) && num >= 1) {
                                        updateSettings({
                                            roundsBeforeLongBreak: Math.min(12, Math.round(num)),
                                        });
                                    }
                                }}
                            />
                        </SimpleGrid>

                        <Group justify="space-between" align="center" wrap="wrap">
                            <Group gap="lg" wrap="wrap">
                                <Switch
                                    label="Chime on completion"
                                    checked={settings.sound}
                                    onChange={(event) =>
                                        updateSettings({ sound: event.currentTarget.checked })
                                    }
                                />
                                <Switch
                                    label="Auto-start next phase"
                                    checked={settings.autoStartNext}
                                    onChange={(event) =>
                                        updateSettings({
                                            autoStartNext: event.currentTarget.checked,
                                        })
                                    }
                                />
                            </Group>

                            <Button
                                size="xs"
                                variant="light"
                                leftSection={<IconBellRinging size={14} />}
                                onClick={() => playFocusCompleteChime()}
                            >
                                Test chime
                            </Button>
                        </Group>
                    </Stack>
                </Paper>
            </Collapse>

            <Paper withBorder radius="md" p="md">
                <Stack gap="sm">
                    <Group justify="space-between" align="center" wrap="wrap">
                        <Group gap="xs">
                            <Text size="sm" fw={500}>
                                Session Log
                            </Text>
                            <Badge variant="light" color="teal">
                                Today: {todaySummary.focusSessions} focus (
                                {todaySummary.totalFocusMinutes} min)
                            </Badge>
                        </Group>

                        <Group gap="xs">
                            {sessions.length > 0 && <CopyBtn value={sessionLogText} />}
                            <Button
                                size="xs"
                                variant="subtle"
                                color="red"
                                leftSection={<IconTrash size={14} />}
                                disabled={sessions.length === 0}
                                onClick={() => {
                                    setSessions([]);
                                    toast("Cleared session history");
                                }}
                            >
                                Clear History
                            </Button>
                        </Group>
                    </Group>

                    {sessions.length === 0 ? (
                        <Text size="sm" c="dimmed">
                            Completed Pomodoro sessions will appear here and stay saved in your
                            browser.
                        </Text>
                    ) : (
                        <Table verticalSpacing="xs">
                            <Table.Thead>
                                <Table.Tr>
                                    <Table.Th>Phase</Table.Th>
                                    <Table.Th>Task / Note</Table.Th>
                                    <Table.Th w={90}>Duration</Table.Th>
                                    <Table.Th w={110}>Completed</Table.Th>
                                </Table.Tr>
                            </Table.Thead>
                            <Table.Tbody>
                                {sessions.slice(0, 15).map((entry) => (
                                    <Table.Tr key={entry.id}>
                                        <Table.Td>
                                            <Badge
                                                size="xs"
                                                variant="light"
                                                color={PHASE_COLORS[entry.phase]}
                                            >
                                                {PHASE_LABELS[entry.phase]}
                                            </Badge>
                                        </Table.Td>
                                        <Table.Td>
                                            <Text size="sm">{entry.label}</Text>
                                        </Table.Td>
                                        <Table.Td>
                                            <Text size="xs" c="dimmed">
                                                {entry.durationMinutes} min
                                            </Text>
                                        </Table.Td>
                                        <Table.Td>
                                            <Text size="xs" c="dimmed">
                                                {new Date(entry.completedAt).toLocaleTimeString(
                                                    [],
                                                    {
                                                        hour: "2-digit",
                                                        minute: "2-digit",
                                                    },
                                                )}
                                            </Text>
                                        </Table.Td>
                                    </Table.Tr>
                                ))}
                            </Table.Tbody>
                        </Table>
                    )}
                </Stack>
            </Paper>
        </Stack>
    );
}

export default PomodoroPanel;
