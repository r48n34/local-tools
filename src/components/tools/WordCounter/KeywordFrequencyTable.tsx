import {
    Badge,
    Group,
    NumberInput,
    Paper,
    Progress,
    Stack,
    Switch,
    Table,
    Text,
} from "@mantine/core";

import type { KeywordEntry } from "../../../types/wordCounter";

type KeywordFrequencyTableProps = {
    keywords: KeywordEntry[];
    excludeStopWords: boolean;
    onExcludeStopWordsChange: (value: boolean) => void;
    minLength: number;
    onMinLengthChange: (value: number) => void;
};

function KeywordFrequencyTable({
    keywords,
    excludeStopWords,
    onExcludeStopWordsChange,
    minLength,
    onMinLengthChange,
}: KeywordFrequencyTableProps) {
    const maxCount = keywords[0]?.count ?? 1;

    return (
        <Paper withBorder radius="md" p="md">
            <Stack gap="sm">
                <Group justify="space-between" align="center" wrap="wrap" gap="sm">
                    <Text size="sm" fw={500}>
                        Top Keywords
                    </Text>

                    <Group gap="md" wrap="wrap">
                        <Switch
                            size="xs"
                            label="Exclude common stop words"
                            checked={excludeStopWords}
                            onChange={(event) =>
                                onExcludeStopWordsChange(event.currentTarget.checked)
                            }
                        />
                        <Group gap={6} align="center">
                            <Text size="xs" c="dimmed">
                                Min length:
                            </Text>
                            <NumberInput
                                size="xs"
                                w={68}
                                min={1}
                                max={12}
                                value={minLength}
                                onChange={(val) => {
                                    const num = Number(val);
                                    if (Number.isFinite(num) && num >= 1) {
                                        onMinLengthChange(Math.min(12, Math.round(num)));
                                    }
                                }}
                            />
                        </Group>
                    </Group>
                </Group>

                {keywords.length === 0 ? (
                    <Text size="sm" c="dimmed">
                        Start typing or pasting text above to see keyword density.
                    </Text>
                ) : (
                    <Table verticalSpacing="xs">
                        <Table.Thead>
                            <Table.Tr>
                                <Table.Th>Word</Table.Th>
                                <Table.Th w={90}>Count</Table.Th>
                                <Table.Th w={90}>Share</Table.Th>
                                <Table.Th w="35%">Relative</Table.Th>
                            </Table.Tr>
                        </Table.Thead>
                        <Table.Tbody>
                            {keywords.map((entry) => (
                                <Table.Tr key={entry.word}>
                                    <Table.Td>
                                        <Text
                                            size="sm"
                                            fw={500}
                                            style={{
                                                fontFamily: "var(--mantine-font-family-monospace)",
                                            }}
                                        >
                                            {entry.word}
                                        </Text>
                                    </Table.Td>
                                    <Table.Td>
                                        <Badge variant="light" color="blue" size="sm">
                                            {entry.count}
                                        </Badge>
                                    </Table.Td>
                                    <Table.Td>
                                        <Text
                                            size="xs"
                                            c="dimmed"
                                            style={{ fontVariantNumeric: "tabular-nums" }}
                                        >
                                            {entry.percentage}%
                                        </Text>
                                    </Table.Td>
                                    <Table.Td>
                                        <Progress
                                            value={Math.round((entry.count / maxCount) * 100)}
                                            size="sm"
                                            radius="xl"
                                            aria-label={`${entry.word} frequency`}
                                        />
                                    </Table.Td>
                                </Table.Tr>
                            ))}
                        </Table.Tbody>
                    </Table>
                )}
            </Stack>
        </Paper>
    );
}

export default KeywordFrequencyTable;
