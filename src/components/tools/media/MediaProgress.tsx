import { Box, Button, Group, Progress, Text } from "@mantine/core";
import { IconX } from "@tabler/icons-react";

interface MediaProgressProps {
    label: string;
    /** 0 - 100 */
    value: number;
    detail?: string;
    onCancel?: () => void;
}

function MediaProgress({ label, value, detail, onCancel }: MediaProgressProps) {
    const clamped = Math.min(100, Math.max(0, Math.round(value)));

    return (
        <Box mb={16}>
            <Group justify="space-between" mb={6} align="center">
                <Text fz={14} c="dimmed">
                    {label}
                </Text>
                <Group gap="sm">
                    <Text fz={14} fw={500}>
                        {clamped}%
                    </Text>
                    {onCancel && (
                        <Button
                            size="compact-xs"
                            variant="subtle"
                            color="red"
                            leftSection={<IconX size={12} />}
                            onClick={onCancel}
                        >
                            Cancel
                        </Button>
                    )}
                </Group>
            </Group>

            <Progress.Root size="xl">
                <Progress.Section value={clamped} animated={clamped < 100} />
            </Progress.Root>

            {detail && (
                <Text fz={12} c="dimmed" mt={6}>
                    {detail}
                </Text>
            )}
        </Box>
    );
}

export default MediaProgress;
