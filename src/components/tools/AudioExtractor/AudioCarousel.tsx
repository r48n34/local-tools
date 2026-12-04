import {
    ActionIcon,
    Badge,
    Box,
    Button,
    Card,
    Group,
    Progress,
    Text,
    Tooltip,
} from "@mantine/core";
import { Carousel } from "@mantine/carousel";
import { useMediaQuery } from "@mantine/hooks";
import { memo } from "react";
import {
    IconDownload,
    IconMovie,
    IconScissors,
    IconTrash,
    IconWaveSine,
} from "@tabler/icons-react";

export interface AudioCarouselItem {
    key: string;
    name: string;
    meta: string;
    isVideo?: boolean;
    badge?: { label: string; color: string };
    error?: string | null;
    /** 0 - 100, shown while the file is converting */
    progress?: number | null;
}

interface AudioCarouselProps {
    items: AudioCarouselItem[];
    showsDownload?: boolean;
    showsEdit?: boolean;
    deleteCb?: (index: number) => void;
    downloadCb?: (index: number) => void;
    editCb?: (index: number) => void;
}

function AudioCarousel({
    items,
    showsDownload = false,
    showsEdit = false,
    deleteCb,
    downloadCb,
    editCb,
}: AudioCarouselProps) {
    const isCompact = useMediaQuery("(max-width: 62em)");
    const slidesPerView = isCompact ? 1 : 3;
    const showIndicators = items.length > slidesPerView && items.length <= 12;

    return (
        <Carousel
            slideSize={isCompact ? "100%" : "30%"}
            slideGap="md"
            withIndicators={showIndicators}
            withControls={items.length > slidesPerView}
            height={430}
        >
            {items.map((item, index) => (
                <Carousel.Slide key={item.key}>
                    <Card shadow="sm" padding="lg" radius="md">
                        <Card.Section>
                            <Box
                                h={260}
                                pos="relative"
                                bg="var(--mantine-color-gray-light)"
                                style={{
                                    display: "flex",
                                    alignItems: "center",
                                    justifyContent: "center",
                                }}
                            >
                                {item.isVideo ? (
                                    <IconMovie
                                        size={72}
                                        stroke={1.2}
                                        color="var(--mantine-color-dimmed)"
                                    />
                                ) : (
                                    <IconWaveSine
                                        size={72}
                                        stroke={1.2}
                                        color="var(--mantine-color-dimmed)"
                                    />
                                )}

                                {item.badge && (
                                    <Badge
                                        variant="filled"
                                        color={item.badge.color}
                                        size="sm"
                                        radius="sm"
                                        pos="absolute"
                                        top={12}
                                        right={12}
                                    >
                                        {item.badge.label}
                                    </Badge>
                                )}

                                {typeof item.progress === "number" && (
                                    <Box pos="absolute" left={16} right={16} bottom={16}>
                                        <Progress
                                            value={item.progress}
                                            size="sm"
                                            radius="xl"
                                            animated
                                        />
                                    </Box>
                                )}
                            </Box>

                            <Text
                                ta="center"
                                fw={300}
                                fz={14}
                                mt={12}
                                lineClamp={1}
                                title={item.name}
                            >
                                {item.name}
                            </Text>

                            <Text ta="center" c="dimmed" fz={12} mt={4}>
                                {item.meta}
                            </Text>

                            {item.error && (
                                <Text ta="center" c="red" fz={12} mt={4} lineClamp={2}>
                                    {item.error}
                                </Text>
                            )}

                            {deleteCb && (
                                <Group justify="flex-end" px={16} pt={4} pb={8}>
                                    <Tooltip label="Remove file">
                                        <ActionIcon
                                            variant="light"
                                            color="red"
                                            aria-label={`Remove ${item.name}`}
                                            onClick={() => deleteCb(index)}
                                        >
                                            <IconTrash
                                                style={{ width: "70%", height: "70%" }}
                                                stroke={1.5}
                                            />
                                        </ActionIcon>
                                    </Tooltip>
                                </Group>
                            )}
                        </Card.Section>

                        {(showsEdit || showsDownload) && (
                            <Group grow mt={18} gap="xs">
                                {showsEdit && (
                                    <Button
                                        variant="default"
                                        leftSection={<IconScissors size={16} />}
                                        onClick={() => editCb?.(index)}
                                    >
                                        Edit
                                    </Button>
                                )}
                                {showsDownload && (
                                    <Button
                                        leftSection={<IconDownload />}
                                        variant="light"
                                        onClick={() => downloadCb?.(index)}
                                    >
                                        Download
                                    </Button>
                                )}
                            </Group>
                        )}
                    </Card>
                </Carousel.Slide>
            ))}
        </Carousel>
    );
}

export default memo(AudioCarousel);
