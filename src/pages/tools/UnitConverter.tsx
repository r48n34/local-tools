import {
    ActionIcon,
    Badge,
    Container,
    Group,
    Paper,
    Select,
    Stack,
    Table,
    Tabs,
    Text,
    TextInput,
    Tooltip,
} from "@mantine/core";
import { IconArrowsExchange, IconRulerMeasure } from "@tabler/icons-react";
import { useMemo, useState } from "react";
import { Helmet } from "react-helmet-async";

import CopyBtn from "../../components/common/CopyBtn";
import TransferTimeCalculator from "../../components/tools/UnitConverter/TransferTimeCalculator";
import type { UnitCategoryId } from "../../types/unitConverter";
import {
    convertToAllUnits,
    convertUnit,
    formatUnitValue,
    getUnitCategory,
    UNIT_CATEGORIES,
} from "../../utils/unitConverter";

type ActiveTab = UnitCategoryId | "transfer";

function UnitConverter() {
    const [activeTab, setActiveTab] = useState<ActiveTab>("data");
    const [rawInput, setRawInput] = useState("1");
    const [unitSelections, setUnitSelections] = useState<
        Record<UnitCategoryId, { from: string; to: string }>
    >(() => {
        const initial = {} as Record<UnitCategoryId, { from: string; to: string }>;
        for (const cat of UNIT_CATEGORIES) {
            initial[cat.id] = { from: cat.defaultFrom, to: cat.defaultTo };
        }
        return initial;
    });

    const isTransferTab = activeTab === "transfer";
    const activeCategoryId: UnitCategoryId = isTransferTab ? "data" : activeTab;
    const category = getUnitCategory(activeCategoryId);
    const { from: fromUnitId, to: toUnitId } = unitSelections[activeCategoryId];

    const numericValue = useMemo(() => {
        const trimmed = rawInput.trim();
        if (!trimmed) {
            return Number.NaN;
        }
        const parsed = Number(trimmed);
        return Number.isFinite(parsed) ? parsed : Number.NaN;
    }, [rawInput]);

    const convertedValue = useMemo(
        () => convertUnit(numericValue, activeCategoryId, fromUnitId, toUnitId),
        [numericValue, activeCategoryId, fromUnitId, toUnitId],
    );

    const formattedResult = useMemo(() => formatUnitValue(convertedValue), [convertedValue]);

    const allEquivalents = useMemo(
        () => convertToAllUnits(numericValue, activeCategoryId, fromUnitId),
        [numericValue, activeCategoryId, fromUnitId],
    );

    const targetUnit = category.units.find((u) => u.id === toUnitId);

    const updateSelection = (patch: Partial<{ from: string; to: string }>) => {
        setUnitSelections((prev) => ({
            ...prev,
            [activeCategoryId]: {
                ...prev[activeCategoryId],
                ...patch,
            },
        }));
    };

    const handleSwap = () => {
        updateSelection({ from: toUnitId, to: fromUnitId });
    };

    const unitSelectData = category.units.map((u) => ({
        value: u.id,
        label: `${u.symbol} — ${u.label}`,
    }));

    return (
        <>
            <Helmet>
                <title>Unit & Size Converter | Local Tools</title>
            </Helmet>

            <Container size="lg">
                <Text ta="center" fz={38} fw={300} mb={32} mt={12}>
                    <IconRulerMeasure size={30} /> Unit & Size Converter
                </Text>

                <Text ta="center" fz={22} fw={300} mt={-34} mb={24} c="dimmed">
                    Convert everyday units, SI vs. IEC data sizes, and transfer times locally
                </Text>

                <Stack gap="md">
                    <Tabs
                        value={activeTab}
                        onChange={(val) => setActiveTab((val as ActiveTab) || "data")}
                    >
                        <Tabs.List mb="md">
                            {UNIT_CATEGORIES.map((cat) => (
                                <Tabs.Tab key={cat.id} value={cat.id}>
                                    {cat.label}
                                </Tabs.Tab>
                            ))}
                            <Tabs.Tab value="transfer">Transfer Time</Tabs.Tab>
                        </Tabs.List>

                        {isTransferTab ? (
                            <TransferTimeCalculator />
                        ) : (
                            <Stack gap="md">
                                <Paper withBorder radius="md" p="md">
                                    <Stack gap="md">
                                        <Group align="flex-end" wrap="wrap" gap="sm">
                                            <TextInput
                                                label="Value"
                                                value={rawInput}
                                                onChange={(event) =>
                                                    setRawInput(event.currentTarget.value)
                                                }
                                                placeholder="Enter a number"
                                                style={{ flex: 1, minWidth: 160 }}
                                                styles={{
                                                    input: {
                                                        fontFamily:
                                                            "var(--mantine-font-family-monospace)",
                                                    },
                                                }}
                                            />

                                            <Select
                                                label="From"
                                                value={fromUnitId}
                                                onChange={(val) =>
                                                    val && updateSelection({ from: val })
                                                }
                                                data={unitSelectData}
                                                allowDeselect={false}
                                                style={{ flex: 1.2, minWidth: 200 }}
                                            />

                                            <Tooltip label="Swap units">
                                                <ActionIcon
                                                    variant="light"
                                                    size="lg"
                                                    mb={2}
                                                    aria-label="Swap units"
                                                    onClick={handleSwap}
                                                >
                                                    <IconArrowsExchange size={18} />
                                                </ActionIcon>
                                            </Tooltip>

                                            <Select
                                                label="To"
                                                value={toUnitId}
                                                onChange={(val) =>
                                                    val && updateSelection({ to: val })
                                                }
                                                data={unitSelectData}
                                                allowDeselect={false}
                                                style={{ flex: 1.2, minWidth: 200 }}
                                            />
                                        </Group>

                                        <Paper withBorder radius="md" p="md">
                                            <Group
                                                justify="space-between"
                                                align="center"
                                                wrap="wrap"
                                            >
                                                <div>
                                                    <Text size="xs" c="dimmed">
                                                        Converted result
                                                    </Text>
                                                    <Text
                                                        fz={28}
                                                        fw={600}
                                                        style={{
                                                            fontFamily:
                                                                "var(--mantine-font-family-monospace)",
                                                            fontVariantNumeric: "tabular-nums",
                                                        }}
                                                    >
                                                        {formattedResult}{" "}
                                                        <Text span fz={18} fw={400} c="dimmed">
                                                            {targetUnit?.symbol}
                                                        </Text>
                                                    </Text>
                                                </div>

                                                {Number.isFinite(convertedValue) && (
                                                    <CopyBtn value={formattedResult} width={18} />
                                                )}
                                            </Group>
                                        </Paper>
                                    </Stack>
                                </Paper>

                                <Paper withBorder radius="md" p="md">
                                    <Stack gap="xs">
                                        <Group justify="space-between" align="center">
                                            <Text size="sm" fw={500}>
                                                All {category.label} Equivalents
                                            </Text>
                                            {activeCategoryId === "data" && (
                                                <Text size="xs" c="dimmed">
                                                    SI uses powers of 1000 (storage labels); IEC
                                                    uses powers of 1024 (OS reporting)
                                                </Text>
                                            )}
                                        </Group>

                                        <Table highlightOnHover verticalSpacing="xs">
                                            <Table.Thead>
                                                <Table.Tr>
                                                    <Table.Th>Unit</Table.Th>
                                                    <Table.Th>Value</Table.Th>
                                                    <Table.Th w={48} />
                                                </Table.Tr>
                                            </Table.Thead>
                                            <Table.Tbody>
                                                {allEquivalents.map((row) => {
                                                    const isSelected = row.unit.id === toUnitId;
                                                    return (
                                                        <Table.Tr
                                                            key={row.unit.id}
                                                            style={{
                                                                cursor: "pointer",
                                                                fontWeight: isSelected
                                                                    ? 600
                                                                    : undefined,
                                                            }}
                                                            onClick={() =>
                                                                updateSelection({
                                                                    to: row.unit.id,
                                                                })
                                                            }
                                                        >
                                                            <Table.Td>
                                                                <Group gap="xs">
                                                                    <Text size="sm">
                                                                        {row.unit.label} (
                                                                        {row.unit.symbol})
                                                                    </Text>
                                                                    {row.unit.system &&
                                                                        row.unit.system !==
                                                                            "base" && (
                                                                            <Badge
                                                                                size="xs"
                                                                                variant="light"
                                                                                color={
                                                                                    row.unit
                                                                                        .system ===
                                                                                    "IEC"
                                                                                        ? "violet"
                                                                                        : "blue"
                                                                                }
                                                                            >
                                                                                {row.unit.system}
                                                                            </Badge>
                                                                        )}
                                                                    {isSelected && (
                                                                        <Badge
                                                                            size="xs"
                                                                            variant="light"
                                                                            color="teal"
                                                                        >
                                                                            Target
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
                                                                        fontVariantNumeric:
                                                                            "tabular-nums",
                                                                    }}
                                                                >
                                                                    {row.formatted}
                                                                </Text>
                                                            </Table.Td>
                                                            <Table.Td
                                                                onClick={(e) => e.stopPropagation()}
                                                            >
                                                                {Number.isFinite(row.value) && (
                                                                    <CopyBtn
                                                                        value={row.formatted}
                                                                    />
                                                                )}
                                                            </Table.Td>
                                                        </Table.Tr>
                                                    );
                                                })}
                                            </Table.Tbody>
                                        </Table>
                                    </Stack>
                                </Paper>
                            </Stack>
                        )}
                    </Tabs>
                </Stack>
            </Container>
        </>
    );
}

export default UnitConverter;
