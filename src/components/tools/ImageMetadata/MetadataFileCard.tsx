import {
    ActionIcon,
    Alert,
    Badge,
    Box,
    Button,
    Card,
    Group,
    Image,
    Loader,
    Skeleton,
    Stack,
    Text,
    ThemeIcon,
    Tooltip,
} from "@mantine/core";
import { useMediaQuery } from "@mantine/hooks";
import { useState } from "react";
import {
    IconAlertTriangle,
    IconAppWindow,
    IconCalendar,
    IconCamera,
    IconCheck,
    IconDownload,
    IconMapPin,
    IconMessage2,
    IconPhoto,
    IconShieldCheck,
    IconTag,
    IconTrash,
} from "@tabler/icons-react";

import type { MetadataGroup, MetadataItem } from "../../../types/imageMetadata";
import { downloadBlob } from "../../../utils/downloadFile";
import { formatFileSize } from "../../../utils/imageCore";
import { hasRemovableMetadata, isCleanableFormat } from "../../../utils/imageMetadata";

const FIELD_LIMIT = 8;

type GroupMeta = {
    label: string;
    color: string;
    Icon: typeof IconMapPin;
};

/** A readable label for every metadata group, most sensitive first. */
const GROUP_META: Record<MetadataGroup, GroupMeta> = {
    location: { label: "Location", color: "red", Icon: IconMapPin },
    camera: { label: "Camera", color: "blue", Icon: IconCamera },
    dates: { label: "Dates", color: "cyan", Icon: IconCalendar },
    software: { label: "Software", color: "grape", Icon: IconAppWindow },
    text: { label: "Captions", color: "violet", Icon: IconMessage2 },
    other: { label: "Other", color: "gray", Icon: IconTag },
};

const GROUP_ORDER: MetadataGroup[] = ["location", "camera", "dates", "software", "text", "other"];

const FLAG_LABELS = [
    { key: "hasExif", label: "EXIF" },
    { key: "hasXmp", label: "XMP" },
    { key: "hasGps", label: "GPS" },
    { key: "hasIcc", label: "ICC" },
    { key: "hasIptc", label: "IPTC" },
    { key: "hasText", label: "Text" },
    { key: "hasComment", label: "Comment" },
] as const;

type MetadataFileCardProps = {
    item: MetadataItem;
    previewUrl?: string;
    disabled?: boolean;
    onClean: () => void;
    onRemove: () => void;
};

function MetadataStatusBadge({ item }: { item: MetadataItem }) {
    if (item.stripped) {
        return (
            <Badge color="green" variant="light" leftSection={<IconCheck size={12} />}>
                Cleaned
            </Badge>
        );
    }

    if (item.status === "error") {
        return (
            <Badge color="red" variant="light">
                Failed
            </Badge>
        );
    }

    if (item.status === "cleaning") {
        return (
            <Badge color="blue" variant="light" leftSection={<Loader size={10} color="blue" />}>
                Cleaning
            </Badge>
        );
    }

    if (item.status === "analyzing" || !item.report) {
        return (
            <Badge color="gray" variant="light" leftSection={<Loader size={10} color="gray" />}>
                Checking
            </Badge>
        );
    }

    const { report } = item;
    if (!isCleanableFormat(report.format) || report.animated) {
        return (
            <Badge color="yellow" variant="light">
                Not supported
            </Badge>
        );
    }

    if (hasRemovableMetadata(report)) {
        return (
            <Badge color="red" variant="light">
                Exposed
            </Badge>
        );
    }

    return (
        <Badge color="green" variant="light" leftSection={<IconCheck size={12} />}>
            Safe
        </Badge>
    );
}

function MetadataFileCard({
    item,
    previewUrl,
    disabled = false,
    onClean,
    onRemove,
}: MetadataFileCardProps) {
    const [showAll, setShowAll] = useState(false);
    const isCompact = useMediaQuery("(max-width: 36em)");
    const report = item.report;
    const stripped = item.stripped;
    const removable = report ? hasRemovableMetadata(report) : false;
    const cleanable = report ? isCleanableFormat(report.format) && !report.animated : false;
    const isCleaning = item.status === "cleaning";

    const fileSize = formatFileSize(item.file.size);
    const formatLabel = report
        ? report.format === "unknown"
            ? (item.file.name.split(".").pop()?.toUpperCase() ?? "IMAGE")
            : report.format.toUpperCase()
        : (item.file.type.split("/")[1]?.toUpperCase() ?? "IMAGE");
    const dimensions =
        report?.width && report.height ? `${report.width} × ${report.height} px` : null;

    // Most sensitive groups first, so location and camera details are never
    // hidden behind "show all".
    const orderedFields = report
        ? [...report.fields].sort(
              (a, b) => GROUP_ORDER.indexOf(a.group) - GROUP_ORDER.indexOf(b.group),
          )
        : [];

    const visibleFields = showAll ? orderedFields : orderedFields.slice(0, FIELD_LIMIT);

    const riskGroups = report
        ? GROUP_ORDER.filter((group) => report.fields.some((field) => field.group === group))
        : [];

    const blocks = report
        ? FLAG_LABELS.filter((flag) => report[flag.key]).map((flag) => flag.label)
        : [];

    return (
        <Card shadow="sm" radius="md" padding="lg">
            <Group align="flex-start" gap="lg" wrap="nowrap">
                <Box
                    w={64}
                    h={64}
                    style={{
                        flexShrink: 0,
                        display: "grid",
                        placeItems: "center",
                        overflow: "hidden",
                        borderRadius: "var(--mantine-radius-md)",
                        backgroundColor:
                            "light-dark(var(--mantine-color-gray-1), var(--mantine-color-dark-5))",
                        color: "var(--mantine-color-dimmed)",
                    }}
                >
                    {previewUrl ? (
                        <Image src={previewUrl} alt="" w={64} h={64} fit="cover" />
                    ) : item.status === "analyzing" ? (
                        <Skeleton height={64} width={64} radius={0} />
                    ) : (
                        <IconPhoto size={26} stroke={1.5} />
                    )}
                </Box>

                <Box style={{ flex: 1, minWidth: 0 }}>
                    <Group justify="space-between" align="flex-start" wrap="nowrap" gap="sm">
                        <Box style={{ minWidth: 0 }}>
                            <Text fw={500} fz="lg" truncate title={item.file.name}>
                                {item.file.name}
                            </Text>
                            <Text fz={14} c="dimmed" mt={4} truncate>
                                {[formatLabel, dimensions, fileSize].filter(Boolean).join(" · ")}
                            </Text>
                        </Box>

                        <Group gap={8} wrap="nowrap" style={{ flexShrink: 0 }}>
                            {!isCompact && <MetadataStatusBadge item={item} />}
                            <Tooltip label="Remove file">
                                <ActionIcon
                                    variant="light"
                                    color="red"
                                    size="lg"
                                    aria-label={`Remove ${item.file.name}`}
                                    disabled={disabled}
                                    onClick={onRemove}
                                >
                                    <IconTrash
                                        style={{ width: "70%", height: "70%" }}
                                        stroke={1.5}
                                    />
                                </ActionIcon>
                            </Tooltip>
                        </Group>
                    </Group>

                    {isCompact && (
                        <Box mt={8}>
                            <MetadataStatusBadge item={item} />
                        </Box>
                    )}

                    {item.status === "analyzing" && (
                        <Group gap="sm" mt="md">
                            <Loader size="sm" />
                            <Text fz="sm" c="dimmed">
                                Reading metadata…
                            </Text>
                        </Group>
                    )}

                    {item.error && (
                        <Alert
                            color="red"
                            variant="light"
                            icon={<IconAlertTriangle size={16} />}
                            title={
                                report ? "Could not clean this file" : "Could not read this file"
                            }
                            mt="md"
                        >
                            <Text fz="sm">{item.error}</Text>
                        </Alert>
                    )}

                    {stripped && (
                        <Stack gap="sm" mt="md">
                            <Group gap="xs" wrap="wrap">
                                <ThemeIcon size="sm" radius="xl" variant="light" color="green">
                                    <IconCheck size={14} />
                                </ThemeIcon>
                                <Text fz="sm" fw={500}>
                                    Metadata removed
                                </Text>
                                <Text fz="sm" c="dimmed">
                                    {stripped.width} × {stripped.height} px ·{" "}
                                    {formatFileSize(stripped.size)}
                                    {stripped.sourceSize > stripped.size && (
                                        <Text span c="dimmed">
                                            {" "}
                                            (was {formatFileSize(stripped.sourceSize)})
                                        </Text>
                                    )}
                                </Text>
                            </Group>

                            <Text fz="xs" c="dimmed">
                                Saved as {stripped.fileName}. The re-encoded copy has no EXIF, GPS,
                                text, or comment blocks.
                            </Text>

                            <Group>
                                <Button
                                    size="sm"
                                    variant="light"
                                    leftSection={<IconDownload size={16} />}
                                    onClick={() => downloadBlob(stripped.blob, stripped.fileName)}
                                >
                                    Download clean image
                                </Button>
                            </Group>
                        </Stack>
                    )}

                    {!stripped && report && (
                        <Stack gap="sm" mt="md">
                            {riskGroups.length > 0 && (
                                <Group gap={6}>
                                    {riskGroups.map((group) => {
                                        const { label, color, Icon } = GROUP_META[group];
                                        return (
                                            <Badge
                                                key={group}
                                                color={color}
                                                variant="light"
                                                size="sm"
                                                leftSection={<Icon size={12} />}
                                            >
                                                {label}
                                            </Badge>
                                        );
                                    })}
                                </Group>
                            )}

                            {report.animated && (
                                <Alert
                                    color="yellow"
                                    variant="light"
                                    icon={<IconAlertTriangle size={16} />}
                                    title="Animated image"
                                >
                                    <Text fz="sm">
                                        Animated images are not supported. Export a single frame
                                        first, then clean it here.
                                    </Text>
                                </Alert>
                            )}

                            {!report.animated && !isCleanableFormat(report.format) && (
                                <Alert
                                    color="yellow"
                                    variant="light"
                                    icon={<IconAlertTriangle size={16} />}
                                    title="Unsupported format"
                                >
                                    <Text fz="sm">
                                        Metadata can only be removed from JPEG, PNG, and WebP files.
                                    </Text>
                                </Alert>
                            )}

                            {!removable && cleanable && (
                                <Text fz="sm" c="dimmed">
                                    Already safe to share — no EXIF, GPS, text, or comment blocks
                                    were found in the inspected part of this file.
                                </Text>
                            )}

                            {visibleFields.length > 0 && (
                                <Box
                                    p="sm"
                                    style={{
                                        borderRadius: "var(--mantine-radius-md)",
                                        backgroundColor:
                                            "light-dark(var(--mantine-color-gray-0), var(--mantine-color-dark-6))",
                                    }}
                                >
                                    <Stack gap={6}>
                                        {visibleFields.map((field, index) => (
                                            <Group
                                                key={`${field.label}-${index}`}
                                                justify="space-between"
                                                wrap="nowrap"
                                                gap="md"
                                                align="flex-start"
                                                style={
                                                    isCompact
                                                        ? { flexDirection: "column", gap: 2 }
                                                        : undefined
                                                }
                                            >
                                                <Group gap={6} wrap="nowrap">
                                                    <Badge
                                                        size="xs"
                                                        variant="dot"
                                                        color={GROUP_META[field.group].color}
                                                    />
                                                    <Text fz="xs" c="dimmed">
                                                        {field.label}
                                                    </Text>
                                                </Group>
                                                <Text
                                                    fz="xs"
                                                    ta={isCompact ? "left" : "right"}
                                                    style={{
                                                        wordBreak: "break-word",
                                                        minWidth: 0,
                                                    }}
                                                >
                                                    {field.value}
                                                </Text>
                                            </Group>
                                        ))}
                                    </Stack>
                                </Box>
                            )}

                            {report.fields.length > FIELD_LIMIT && (
                                <Button
                                    variant="subtle"
                                    size="compact-xs"
                                    onClick={() => setShowAll((current) => !current)}
                                    style={{ alignSelf: "flex-start" }}
                                >
                                    {showAll
                                        ? "Show fewer fields"
                                        : `Show all ${report.fields.length} fields`}
                                </Button>
                            )}

                            {blocks.length > 0 && (
                                <Text fz="xs" c="dimmed">
                                    Blocks found: {blocks.join(" · ")}
                                </Text>
                            )}

                            {report.truncated && (
                                <Text fz="xs" c="dimmed">
                                    Only the first 4 MB were inspected; the file is longer. Metadata
                                    near the end of the file may not be listed.
                                </Text>
                            )}

                            {cleanable && removable && (
                                <Group justify="flex-end" gap="sm" mt={4}>
                                    <Button
                                        size="sm"
                                        leftSection={<IconShieldCheck size={16} />}
                                        disabled={disabled}
                                        loading={isCleaning}
                                        onClick={onClean}
                                    >
                                        Clean metadata
                                    </Button>
                                </Group>
                            )}
                        </Stack>
                    )}
                </Box>
            </Group>
        </Card>
    );
}

export default MetadataFileCard;
