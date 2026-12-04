import { ActionIcon, Box, Card, Group, SimpleGrid, Text, Tooltip } from "@mantine/core";
import { IconDownload } from "@tabler/icons-react";
import { formatFileSize } from "../../../utils/audioExtractorUtils";

export interface FrameGridItem {
    name: string;
    size: number;
    url: string;
}

interface FrameGridProps {
    items: FrameGridItem[];
    onDownload: (index: number) => void;
}

function FrameGrid({ items, onDownload }: FrameGridProps) {
    return (
        <SimpleGrid cols={{ base: 2, sm: 3, md: 4 }} spacing="md">
            {items.map((item, index) => (
                <Card key={item.name} padding="xs" radius="md" withBorder>
                    <Card.Section>
                        <Box
                            h={120}
                            bg="var(--mantine-color-gray-light)"
                            style={{ display: "grid", placeItems: "center", overflow: "hidden" }}
                        >
                            <img
                                src={item.url}
                                alt={item.name}
                                loading="lazy"
                                style={{ width: "100%", height: "100%", objectFit: "contain" }}
                            />
                        </Box>
                    </Card.Section>

                    <Group justify="space-between" wrap="nowrap" mt={8} gap={4}>
                        <Box style={{ minWidth: 0 }}>
                            <Text size="xs" fw={500} truncate title={item.name}>
                                {item.name}
                            </Text>
                            <Text size="xs" c="dimmed">
                                {formatFileSize(item.size)}
                            </Text>
                        </Box>

                        <Tooltip label="Download frame">
                            <ActionIcon
                                variant="light"
                                size="sm"
                                aria-label={`Download ${item.name}`}
                                onClick={() => onDownload(index)}
                            >
                                <IconDownload size={14} />
                            </ActionIcon>
                        </Tooltip>
                    </Group>
                </Card>
            ))}
        </SimpleGrid>
    );
}

export default FrameGrid;
