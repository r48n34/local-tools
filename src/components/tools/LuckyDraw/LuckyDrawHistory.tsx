import { Badge, Box, Button, Group, Table, Text } from "@mantine/core";
import { IconDownload } from "@tabler/icons-react";
import type { DrawResult } from "../../../types/luckyDraw";

type LuckyDrawHistoryProps = {
    results: DrawResult[];
    onExport: () => void;
};

function LuckyDrawHistory({ results, onExport }: LuckyDrawHistoryProps) {
    const prizeCount = new Set(results.map((result) => result.prizeId)).size;

    return (
        <Box mx="auto" mt={32}>
            <Text ta="center" fz={38} fw={300} mb={8} mt={12}>
                Winners
            </Text>

            <Text ta="center" c="dimmed" mb={24}>
                {results.length === 0
                    ? "Every spin lands here, ready to export when the event ends"
                    : `${results.length} winner${results.length === 1 ? "" : "s"} across ${prizeCount} prize round${prizeCount === 1 ? "" : "s"}`}
            </Text>

            {results.length > 0 && (
                <Table.ScrollContainer minWidth={650}>
                    <Table striped withTableBorder verticalSpacing="xs">
                        <Table.Thead>
                            <Table.Tr>
                                <Table.Th>#</Table.Th>
                                <Table.Th>Prize</Table.Th>
                                <Table.Th>Winner</Table.Th>
                                <Table.Th>ID</Table.Th>
                                <Table.Th>Drawn at</Table.Th>
                            </Table.Tr>
                        </Table.Thead>
                        <Table.Tbody>
                            {[...results].reverse().map((result, index) => (
                                <Table.Tr key={result.id}>
                                    <Table.Td>{results.length - index}</Table.Td>
                                    <Table.Td>
                                        <Badge color={result.prizeColor} variant="light">
                                            {result.prizeName}
                                        </Badge>
                                    </Table.Td>
                                    <Table.Td fw={600}>{result.participantName}</Table.Td>
                                    <Table.Td>{result.participantExternalId || "—"}</Table.Td>
                                    <Table.Td>{new Date(result.drawnAt).toLocaleString()}</Table.Td>
                                </Table.Tr>
                            ))}
                        </Table.Tbody>
                    </Table>
                </Table.ScrollContainer>
            )}

            <Group justify="flex-end" mb={16} mt={22}>
                <Button
                    variant="light"
                    leftSection={<IconDownload />}
                    onClick={onExport}
                    disabled={results.length === 0}
                >
                    Export CSV
                </Button>
            </Group>
        </Box>
    );
}

export default LuckyDrawHistory;
