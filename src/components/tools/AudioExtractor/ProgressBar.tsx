import { Box, Group, Progress, Text } from "@mantine/core";

type ProgressBarProps = {
    progressNumber: number;
    label?: string;
};

function ProgressBar({ progressNumber, label }: ProgressBarProps) {
    const value = Math.min(100, Math.max(0, Math.round(progressNumber)));

    return (
        <Box mb={12}>
            {label && (
                <Group justify="space-between" mb={6}>
                    <Text fz={14} c="dimmed">
                        {label}
                    </Text>
                    <Text fz={14} fw={500}>
                        {value}%
                    </Text>
                </Group>
            )}

            <Progress.Root size="xl">
                <Progress.Section value={value} animated={value < 100}>
                    {!label && <Progress.Label>{value} %</Progress.Label>}
                </Progress.Section>
            </Progress.Root>
        </Box>
    );
}

export default ProgressBar;
