import {
    Badge,
    Box,
    Button,
    Checkbox,
    Group,
    ScrollArea,
    Table,
    Text,
    TextInput,
} from "@mantine/core";
import { IconSearch } from "@tabler/icons-react";
import { useMemo, useState } from "react";
import type { LuckyDrawParticipant } from "../../../types/luckyDraw";

type LuckyDrawParticipantsPanelProps = {
    participants: LuckyDrawParticipant[];
    disabled: boolean;
    onSetEnabled: (ids: string[], enabled: boolean) => void;
};

function LuckyDrawParticipantsPanel({
    participants,
    disabled,
    onSetEnabled,
}: LuckyDrawParticipantsPanelProps) {
    const [search, setSearch] = useState("");
    const filteredParticipants = useMemo(() => {
        const query = search.trim().toLowerCase();
        if (!query) {
            return participants;
        }
        return participants.filter(
            (participant) =>
                participant.name.toLowerCase().includes(query) ||
                participant.externalId.toLowerCase().includes(query),
        );
    }, [participants, search]);
    const enabledCount = participants.filter((participant) => participant.enabled).length;

    return (
        <Box>
            <Text fz={12} c="dimmed">
                Only enabled names enter the wheel. Uncheck anyone who should sit this round out.
            </Text>

            <Group justify="space-between" gap="xs" mt="sm" wrap="nowrap">
                <TextInput
                    placeholder="Search name or ID"
                    leftSection={<IconSearch size={16} />}
                    value={search}
                    onChange={(event) => setSearch(event.currentTarget.value)}
                    style={{ flex: 1 }}
                />
                <Badge variant="light">
                    {enabledCount}/{participants.length} enabled
                </Badge>
            </Group>

            <Group gap="xs" my="sm">
                <Button
                    size="xs"
                    variant="light"
                    onClick={() =>
                        onSetEnabled(
                            filteredParticipants.map((participant) => participant.id),
                            true,
                        )
                    }
                    disabled={disabled || filteredParticipants.length === 0}
                >
                    Include visible
                </Button>
                <Button
                    size="xs"
                    variant="subtle"
                    onClick={() =>
                        onSetEnabled(
                            filteredParticipants.map((participant) => participant.id),
                            false,
                        )
                    }
                    disabled={disabled || filteredParticipants.length === 0}
                >
                    Exclude visible
                </Button>
            </Group>

            {filteredParticipants.length === 0 ? (
                <Text c="dimmed" fz={14} ta="center" py="md">
                    No participants match “{search}”.
                </Text>
            ) : (
                <ScrollArea h={320} type="auto">
                    <Table striped stickyHeader verticalSpacing="xs">
                        <Table.Thead>
                            <Table.Tr>
                                <Table.Th>Use</Table.Th>
                                <Table.Th>Name</Table.Th>
                                <Table.Th>ID</Table.Th>
                                <Table.Th>Weight</Table.Th>
                            </Table.Tr>
                        </Table.Thead>
                        <Table.Tbody>
                            {filteredParticipants.map((participant) => (
                                <Table.Tr key={participant.id}>
                                    <Table.Td>
                                        <Checkbox
                                            aria-label={`Include ${participant.name}`}
                                            checked={participant.enabled}
                                            disabled={disabled}
                                            onChange={(event) =>
                                                onSetEnabled(
                                                    [participant.id],
                                                    event.currentTarget.checked,
                                                )
                                            }
                                        />
                                    </Table.Td>
                                    <Table.Td>{participant.name}</Table.Td>
                                    <Table.Td>{participant.externalId || "—"}</Table.Td>
                                    <Table.Td>{participant.weight}</Table.Td>
                                </Table.Tr>
                            ))}
                        </Table.Tbody>
                    </Table>
                </ScrollArea>
            )}
        </Box>
    );
}

export default LuckyDrawParticipantsPanel;
