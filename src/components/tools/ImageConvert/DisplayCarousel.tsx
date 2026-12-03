import {
    ActionIcon,
    Box,
    Button,
    Card,
    Group,
    Image,
    Skeleton,
    Text,
    Tooltip,
} from "@mantine/core";
import { Carousel } from "@mantine/carousel";
import { useMediaQuery } from "@mantine/hooks";
import { memo } from "react";
import { IconDownload, IconTrash } from "@tabler/icons-react";
import { toDownloadFile } from "../../../utils/downloadFile";

interface DisplayCarouselProps {
    /** Object URLs, or undefined while a preview is still being generated */
    imgsList: (string | undefined)[];
    nameList?: (string | undefined)[];
    metaList?: (string | undefined)[];
    /** Show a download button per slide */
    showsDownload?: boolean;
    deleteCb?: (index: number) => void;
    /** Called with the full size file instead of the preview */
    downloadCb?: (index: number) => void;
}

function DisplayCarousel({
    imgsList,
    nameList,
    metaList,
    deleteCb,
    downloadCb,
    showsDownload = false,
}: DisplayCarouselProps) {
    const isCompact = useMediaQuery("(max-width: 62em)");
    const slidesPerView = isCompact ? 1 : 3;
    const showIndicators = imgsList.length > slidesPerView && imgsList.length <= 12;

    return (
        <Carousel
            slideSize={isCompact ? "100%" : "30%"}
            slideGap="md"
            withIndicators={showIndicators}
            height={430}
        >
            {imgsList.map((url, index) => {
                const name = nameList?.[index];
                const meta = metaList?.[index];

                return (
                    // Index keys keep slides mounted while their preview arrives.
                    <Carousel.Slide key={index}>
                        <Card shadow="sm" padding="lg" radius="md">
                            <Card.Section>
                                <Box>
                                    {url ? (
                                        <Image
                                            src={url}
                                            alt={name ?? "Image preview"}
                                            height={260}
                                            width="100%"
                                            fit="cover"
                                            loading="lazy"
                                            decoding="async"
                                        />
                                    ) : (
                                        <Skeleton height={260} radius="sm" />
                                    )}

                                    {name && (
                                        <Text
                                            ta="center"
                                            fw={300}
                                            fz={14}
                                            mt={12}
                                            lineClamp={1}
                                            title={name}
                                        >
                                            {name}
                                        </Text>
                                    )}

                                    {meta && (
                                        <Text ta="center" c="dimmed" fz={12} mt={4}>
                                            {meta}
                                        </Text>
                                    )}

                                    {deleteCb && (
                                        <Group justify="flex-end">
                                            <Tooltip label="Remove file">
                                                <ActionIcon
                                                    variant="light"
                                                    color="red"
                                                    aria-label={`Remove ${name ?? "file"}`}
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
                                </Box>
                            </Card.Section>

                            {showsDownload && (
                                <Button
                                    leftSection={<IconDownload />}
                                    mt={18}
                                    variant="light"
                                    fullWidth
                                    onClick={() => {
                                        if (downloadCb) {
                                            downloadCb(index);
                                        } else if (url) {
                                            toDownloadFile(url, name ?? "image.png");
                                        }
                                    }}
                                >
                                    Download
                                </Button>
                            )}
                        </Card>
                    </Carousel.Slide>
                );
            })}
        </Carousel>
    );
}

export default memo(DisplayCarousel);
