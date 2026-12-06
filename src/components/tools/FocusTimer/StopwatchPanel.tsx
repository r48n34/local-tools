import { Badge, Button, Group, Paper, Stack, Table, Text } from "@mantine/core";
import {
    IconFlag,
    IconPlayerPause,
    IconPlayerPlay,
    IconRotateClockwise,
} from "@tabler/icons-react";
import { useEffect, useMemo, useRef, useState } from "react";

import type { StopwatchLap } from "../../../types/focusTimer";
import {
    computeLapExtremes,
    formatLapsText,
    formatStopwatch,
} from "../../../utils/focusTimerUtils";
import CopyBtn from "../../common/CopyBtn";

function makeLapId(): string {
    return typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
        ? crypto.randomUUID()
        : `${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

function StopwatchPanel() {
    const [running, setRunning] = useState(false);
    const [elapsedMs, setElapsedMs] = useState(0);
    const [laps, setLaps] = useState<StopwatchLap[]>([]);

    const startedAtRef = useRef<number | null>(null);
    const accumulatedRef = useRef(0);

    useEffect(() => {
        if (!running) {
            return;
        }
        const timer = window.setInterval(() => {
            if (startedAtRef.current !== null) {
                setElapsedMs(accumulatedRef.current + (Date.now() - startedAtRef.current));
            }
        }, 30);

        return () => window.clearInterval(timer);
    }, [running]);

    const currentElapsedMs = () =>
        running && startedAtRef.current !== null
            ? accumulatedRef.current + (Date.now() - startedAtRef.current)
            : accumulatedRef.current;

    const handleToggle = () => {
        if (running) {
            const total = currentElapsedMs();
            accumulatedRef.current = total;
            startedAtRef.current = null;
            setElapsedMs(total);
            setRunning(false);
        } else {
            startedAtRef.current = Date.now();
            setRunning(true);
        }
    };

    const handleLap = () => {
        const totalMs = currentElapsedMs();
        const prevTotalMs = laps.length > 0 ? laps[0].totalMs : 0;
        const splitMs = Math.max(0, totalMs - prevTotalMs);
        const lap: StopwatchLap = {
            id: makeLapId(),
            lapNumber: laps.length + 1,
            splitMs,
            totalMs,
        };
        setLaps((prev) => [lap, ...prev]);
    };

    const handleReset = () => {
        startedAtRef.current = null;
        accumulatedRef.current = 0;
        setRunning(false);
        setElapsedMs(0);
        setLaps([]);
    };

    const extremes = useMemo(() => computeLapExtremes(laps), [laps]);
    const lapsText = useMemo(() => formatLapsText([...laps].reverse()), [laps]);

    return (
        <Stack gap="md">
            <Paper withBorder radius="md" p="xl">
                <Stack gap="md" align="center">
                    <Text
                        fz={52}
                        fw={600}
                        style={{
                            fontFamily: "var(--mantine-font-family-monospace)",
                            fontVariantNumeric: "tabular-nums",
                        }}
                    >
                        {formatStopwatch(elapsedMs)}
                    </Text>

                    <Group gap="sm" justify="center">
                        <Button
                            size="md"
                            leftSection={
                                running ? (
                                    <IconPlayerPause size={18} />
                                ) : (
                                    <IconPlayerPlay size={18} />
                                )
                            }
                            onClick={handleToggle}
                        >
                            {running ? "Pause" : elapsedMs > 0 ? "Resume" : "Start"}
                        </Button>

                        <Button
                            size="md"
                            variant="light"
                            leftSection={<IconFlag size={18} />}
                            disabled={!running && elapsedMs === 0}
                            onClick={handleLap}
                        >
                            Lap
                        </Button>

                        <Button
                            size="md"
                            variant="subtle"
                            color="red"
                            leftSection={<IconRotateClockwise size={18} />}
                            disabled={!running && elapsedMs === 0 && laps.length === 0}
                            onClick={handleReset}
                        >
                            Reset
                        </Button>
                    </Group>
                </Stack>
            </Paper>

            {laps.length > 0 && (
                <Paper withBorder radius="md" p="md">
                    <Stack gap="sm">
                        <Group justify="space-between" align="center">
                            <Text size="sm" fw={500}>
                                Laps ({laps.length})
                            </Text>
                            <CopyBtn value={lapsText} />
                        </Group>

                        <Table verticalSpacing="xs">
                            <Table.Thead>
                                <Table.Tr>
                                    <Table.Th>Lap</Table.Th>
                                    <Table.Th>Split</Table.Th>
                                    <Table.Th>Total</Table.Th>
                                </Table.Tr>
                            </Table.Thead>
                            <Table.Tbody>
                                {laps.map((lap) => (
                                    <Table.Tr key={lap.id}>
                                        <Table.Td>
                                            <Group gap="xs">
                                                <Text size="sm" fw={500}>
                                                    #{lap.lapNumber}
                                                </Text>
                                                {lap.id === extremes.fastestId && (
                                                    <Badge size="xs" color="teal" variant="light">
                                                        Fastest
                                                    </Badge>
                                                )}
                                                {lap.id === extremes.slowestId && (
                                                    <Badge size="xs" color="red" variant="light">
                                                        Slowest
                                                    </Badge>
                                                )}
                                            </Group>
                                        </Table.Td>
                                        <Table.Td>
                                            <Text
                                                size="sm"
                                                style={{
                                                    fontFamily:
                                                        "var(--mantine-font-family-monospace)",
                                                    fontVariantNumeric: "tabular-nums",
                                                }}
                                            >
                                                {formatStopwatch(lap.splitMs)}
                                            </Text>
                                        </Table.Td>
                                        <Table.Td>
                                            <Text
                                                size="sm"
                                                c="dimmed"
                                                style={{
                                                    fontFamily:
                                                        "var(--mantine-font-family-monospace)",
                                                    fontVariantNumeric: "tabular-nums",
                                                }}
                                            >
                                                {formatStopwatch(lap.totalMs)}
                                            </Text>
                                        </Table.Td>
                                    </Table.Tr>
                                ))}
                            </Table.Tbody>
                        </Table>
                    </Stack>
                </Paper>
            )}
        </Stack>
    );
}

export default StopwatchPanel;
