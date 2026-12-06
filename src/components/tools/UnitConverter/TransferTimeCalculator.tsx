import {
    Badge,
    Button,
    Group,
    NumberInput,
    Paper,
    Select,
    SimpleGrid,
    Stack,
    Text,
} from "@mantine/core";
import { useMemo, useState } from "react";

import type { TransferSpeedUnitId } from "../../../types/unitConverter";
import {
    estimateTransferTime,
    formatUnitValue,
    getUnitCategory,
    TRANSFER_SPEED_PRESETS,
    TRANSFER_SPEED_UNITS,
} from "../../../utils/unitConverter";

const dataUnits = getUnitCategory("data").units.filter((u) => u.id !== "bit");

function TransferTimeCalculator() {
    const [fileSize, setFileSize] = useState<number | string>(10);
    const [sizeUnit, setSizeUnit] = useState<string>("GB");
    const [speed, setSpeed] = useState<number | string>(100);
    const [speedUnit, setSpeedUnit] = useState<TransferSpeedUnitId>("mbps");

    const numericFileSize =
        typeof fileSize === "number"
            ? fileSize
            : fileSize.trim() === ""
              ? Number.NaN
              : Number(fileSize);
    const numericSpeed =
        typeof speed === "number" ? speed : speed.trim() === "" ? Number.NaN : Number(speed);

    const estimate = useMemo(
        () => estimateTransferTime(numericFileSize, sizeUnit, numericSpeed, speedUnit),
        [numericFileSize, sizeUnit, numericSpeed, speedUnit],
    );

    return (
        <Stack gap="md">
            <Paper withBorder radius="md" p="md">
                <Stack gap="md">
                    <SimpleGrid cols={{ base: 1, sm: 2 }} spacing="md">
                        <Group align="flex-end" gap="xs" wrap="nowrap">
                            <NumberInput
                                label="File size"
                                value={fileSize}
                                min={0}
                                decimalScale={4}
                                onChange={setFileSize}
                                style={{ flex: 1 }}
                            />
                            <Select
                                label="Unit"
                                value={sizeUnit}
                                onChange={(val) => setSizeUnit(val || "GB")}
                                data={dataUnits.map((u) => ({
                                    value: u.id,
                                    label: `${u.symbol} — ${u.label}`,
                                }))}
                                allowDeselect={false}
                                w={180}
                            />
                        </Group>

                        <Group align="flex-end" gap="xs" wrap="nowrap">
                            <NumberInput
                                label="Transfer speed"
                                value={speed}
                                min={0.001}
                                decimalScale={4}
                                onChange={setSpeed}
                                style={{ flex: 1 }}
                            />
                            <Select
                                label="Speed unit"
                                value={speedUnit}
                                onChange={(val) =>
                                    setSpeedUnit((val as TransferSpeedUnitId) || "mbps")
                                }
                                data={TRANSFER_SPEED_UNITS.map((u) => ({
                                    value: u.id,
                                    label: u.label,
                                }))}
                                allowDeselect={false}
                                w={200}
                            />
                        </Group>
                    </SimpleGrid>

                    <Group gap="xs" wrap="wrap">
                        <Text size="xs" c="dimmed">
                            Presets:
                        </Text>
                        {TRANSFER_SPEED_PRESETS.map((preset) => (
                            <Button
                                key={preset.label}
                                size="xs"
                                variant="light"
                                onClick={() => {
                                    setSpeed(preset.speed);
                                    setSpeedUnit(preset.unit);
                                }}
                            >
                                {preset.label}
                            </Button>
                        ))}
                    </Group>
                </Stack>
            </Paper>

            {estimate && (
                <SimpleGrid cols={{ base: 1, sm: 2 }} spacing="md">
                    <Paper withBorder radius="md" p="lg">
                        <Stack gap={6}>
                            <Group justify="space-between">
                                <Text size="sm" c="dimmed">
                                    Theoretical Minimum
                                </Text>
                                <Badge variant="light" color="blue">
                                    100% line rate
                                </Badge>
                            </Group>
                            <Text fz={32} fw={600} style={{ fontVariantNumeric: "tabular-nums" }}>
                                {estimate.idealFormatted}
                            </Text>
                            <Text size="xs" c="dimmed">
                                Throughput: {formatUnitValue(estimate.bytesPerSecond / 1e6)} MB/s (
                                {formatUnitValue(estimate.bytesPerSecond / 1024 ** 2)} MiB/s)
                            </Text>
                        </Stack>
                    </Paper>

                    <Paper withBorder radius="md" p="lg">
                        <Stack gap={6}>
                            <Group justify="space-between">
                                <Text size="sm" c="dimmed">
                                    Realistic Estimate
                                </Text>
                                <Badge variant="light" color="teal">
                                    ~90% efficiency
                                </Badge>
                            </Group>
                            <Text fz={32} fw={600} style={{ fontVariantNumeric: "tabular-nums" }}>
                                {estimate.practicalFormatted}
                            </Text>
                            <Text size="xs" c="dimmed">
                                Accounts for typical TCP / filesystem protocol overhead
                            </Text>
                        </Stack>
                    </Paper>
                </SimpleGrid>
            )}
        </Stack>
    );
}

export default TransferTimeCalculator;
