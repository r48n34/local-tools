import { Badge, Button, Card, Group, Stack, Text, Tooltip } from "@mantine/core";
import { IconHistory, IconTrash } from "@tabler/icons-react";

import CopyBtn from "../../common/CopyBtn";
import { describeQrPayload } from "../../../utils/qrPayload";
import type { CameraScanEntry } from "../../../types/qrCamera";
import classes from "./CameraScanHistory.module.css";

type CameraScanHistoryProps = {
    entries: CameraScanEntry[];
    activeId: string | null;
    onSelect: (entry: CameraScanEntry) => void;
    onClear: () => void;
};

function formatTime(timestamp: number): string {
    return new Date(timestamp).toLocaleTimeString(undefined, {
        hour: "2-digit",
        minute: "2-digit",
        second: "2-digit",
    });
}

function CameraScanHistory({ entries, activeId, onSelect, onClear }: CameraScanHistoryProps) {
    if (entries.length === 0) {
        return null;
    }

    return (
        <Card withBorder radius="md" padding="md" mt="md">
            <Group justify="space-between" align="center" mb="xs">
                <Group gap={8}>
                    <IconHistory size={18} aria-hidden="true" />
                    <Text fw={500}>Recent scans</Text>
                    <Badge size="sm" variant="light" color="gray">
                        {entries.length}
                    </Badge>
                </Group>

                <Tooltip label="Clear the scan history">
                    <Button
                        variant="subtle"
                        color="gray"
                        size="compact-sm"
                        leftSection={<IconTrash size={14} />}
                        onClick={onClear}
                    >
                        Clear
                    </Button>
                </Tooltip>
            </Group>

            <Stack gap={2}>
                {entries.map((entry) => {
                    const payload = describeQrPayload(entry.result.data);

                    return (
                        <div
                            key={entry.id}
                            className={classes.row}
                            data-active={entry.id === activeId}
                        >
                            <button
                                type="button"
                                className={classes.select}
                                title={entry.result.data}
                                aria-pressed={entry.id === activeId}
                                onClick={() => onSelect(entry)}
                            >
                                <span className={classes.kind}>{payload.label}</span>
                                <span className={classes.data}>{entry.result.data}</span>
                            </button>

                            <span className={classes.time}>{formatTime(entry.scannedAt)}</span>

                            <CopyBtn value={entry.result.data} size="sm" />
                        </div>
                    );
                })}
            </Stack>
        </Card>
    );
}

export default CameraScanHistory;
