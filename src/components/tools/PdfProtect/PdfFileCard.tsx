import { ActionIcon, Box, Card, Group, Text, ThemeIcon, Tooltip } from "@mantine/core";
import { IconFileTypePdf, IconTrash } from "@tabler/icons-react";

type PdfFileCardProps = {
    name: string;
    meta: string;
    color?: string;
    busy?: boolean;
    onRemove?: () => void;
};

function PdfFileCard({ name, meta, color = "red", busy, onRemove }: PdfFileCardProps) {
    return (
        <Card shadow="sm" padding="lg" radius="md">
            <Group wrap="nowrap" gap="lg">
                <ThemeIcon size={64} radius="md" variant="light" color={color} aria-hidden>
                    <IconFileTypePdf size={34} stroke={1.5} />
                </ThemeIcon>

                <Box style={{ flex: 1, minWidth: 0 }}>
                    <Text fw={500} fz="lg" truncate title={name}>
                        {name}
                    </Text>
                    <Text c="dimmed" fz={14} mt={4}>
                        {meta}
                    </Text>
                </Box>

                {onRemove && (
                    <Tooltip label="Remove file">
                        <ActionIcon
                            variant="light"
                            color="red"
                            size="lg"
                            aria-label={`Remove ${name}`}
                            disabled={busy}
                            onClick={onRemove}
                        >
                            <IconTrash style={{ width: "70%", height: "70%" }} stroke={1.5} />
                        </ActionIcon>
                    </Tooltip>
                )}
            </Group>
        </Card>
    );
}

export default PdfFileCard;
