import { Badge, Group, Table, Text } from "@mantine/core";
import type { HashAlgorithm, HashDigestMap } from "../../../types/hashChecksum";
import { formatDigest, HASH_ALGORITHMS } from "../../../utils/hashChecksum";
import CopyBtn from "../../common/CopyBtn";

interface HashResultTableProps {
    digests: HashDigestMap;
    uppercase: boolean;
    matchedAlgorithm: HashAlgorithm | null;
}

function HashResultTable({ digests, uppercase, matchedAlgorithm }: HashResultTableProps) {
    return (
        <Table striped highlightOnHover withTableBorder withColumnBorders>
            <Table.Thead>
                <Table.Tr>
                    <Table.Th style={{ width: 130 }}>Algorithm</Table.Th>
                    <Table.Th>Digest</Table.Th>
                    <Table.Th style={{ width: 54, textAlign: "center" }}>Copy</Table.Th>
                </Table.Tr>
            </Table.Thead>
            <Table.Tbody>
                {HASH_ALGORITHMS.map((algorithm) => {
                    const value = formatDigest(digests[algorithm], uppercase);
                    const isMatch = matchedAlgorithm === algorithm;

                    return (
                        <Table.Tr
                            key={algorithm}
                            style={
                                isMatch ? { backgroundColor: "rgba(64, 192, 87, 0.14)" } : undefined
                            }
                        >
                            <Table.Td>
                                <Group gap={6} wrap="nowrap">
                                    <Text size="sm" fw={600}>
                                        {algorithm}
                                    </Text>
                                    {isMatch && (
                                        <Badge size="xs" color="green" variant="filled">
                                            Match
                                        </Badge>
                                    )}
                                </Group>
                            </Table.Td>
                            <Table.Td>
                                <Text size="xs" ff="monospace" style={{ wordBreak: "break-all" }}>
                                    {value}
                                </Text>
                            </Table.Td>
                            <Table.Td style={{ textAlign: "center" }}>
                                <CopyBtn value={value} />
                            </Table.Td>
                        </Table.Tr>
                    );
                })}
            </Table.Tbody>
        </Table>
    );
}

export default HashResultTable;
