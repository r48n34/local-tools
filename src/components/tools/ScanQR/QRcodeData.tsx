import { lazy, Suspense, useState } from "react";
import {
    Accordion,
    ActionIcon,
    Alert,
    Badge,
    Card,
    Group,
    Loader,
    Text,
    Textarea,
    Tooltip,
} from "@mantine/core";
import { IconAlertCircle, IconArrowBarToDown } from "@tabler/icons-react";

import CopyBtn from "../../common/CopyBtn";
import { describeQrPayload } from "../../../utils/qrPayload";
import { downloadBlob } from "../../../utils/downloadFile";
import type { QrScanResult } from "../../../types/qrScan";

// The QR generator is only needed if the user opens the re-generate panel.
const QRPreview = lazy(() => import("../../common/QRPreview"));

type QRcodeDataProps = {
    result: QrScanResult | null;
    title: string;
    /** Explain the failure instead of rendering nothing when no QR code is found */
    showEmptyState?: boolean;
    emptyTitle?: string;
    emptyMessage?: string;
};

function formatDuration(durationMs: number): string {
    if (durationMs < 1000) {
        return `${Math.max(1, Math.round(durationMs))} ms`;
    }

    return `${(durationMs / 1000).toFixed(1)} s`;
}

function downloadPayload(data: string) {
    downloadBlob(new Blob([data], { type: "text/plain;charset=utf-8" }), "qr-content.txt");
}

function QRcodeData({
    result,
    title,
    showEmptyState = false,
    emptyTitle = "No QR code found",
    emptyMessage = "The whole image could not be decoded. Crop the code below and we will try again.",
}: QRcodeDataProps) {
    const [openPanel, setOpenPanel] = useState<string | null>(null);

    if (!result) {
        return null;
    }

    if (!result.found) {
        if (!showEmptyState) {
            return null;
        }

        return (
            <Alert
                color="orange"
                variant="light"
                icon={<IconAlertCircle size={18} />}
                title={emptyTitle}
                mb={12}
            >
                {emptyMessage}
            </Alert>
        );
    }

    const payload = describeQrPayload(result.data);
    const scanDetails = `${result.passes.length} pass${result.passes.length === 1 ? "" : "es"} · ${result.width}×${result.height}px`;

    return (
        <Card shadow="sm" padding="md" radius="md" withBorder mb={12}>
            <Group justify="space-between" align="flex-start" gap="sm">
                <Text fw={500} fz={18}>
                    {title}
                </Text>

                <Group gap={6} wrap="nowrap">
                    <Badge variant="light">{payload.label}</Badge>

                    <Tooltip label={`Decoded in ${scanDetails}`}>
                        <Badge variant="light" color="gray">
                            {formatDuration(result.durationMs)}
                        </Badge>
                    </Tooltip>

                    <CopyBtn value={result.data} />

                    <Tooltip label="Download as text">
                        <ActionIcon
                            variant="subtle"
                            aria-label="Download the decoded content as a text file"
                            onClick={() => downloadPayload(result.data)}
                        >
                            <IconArrowBarToDown size={18} />
                        </ActionIcon>
                    </Tooltip>
                </Group>
            </Group>

            <Text
                {...(payload.href
                    ? {
                          component: "a" as const,
                          href: payload.href,
                          target: "_blank",
                          rel: "noreferrer",
                          c: "blue.6",
                      }
                    : { component: "span" as const })}
                fw={300}
                fz="sm"
                mt={8}
                mb={12}
                style={{ wordBreak: "break-all" }}
            >
                {result.data}
            </Text>

            <Accordion variant="separated" value={openPanel} onChange={setOpenPanel}>
                <Accordion.Item value="raw">
                    <Accordion.Control>Raw data</Accordion.Control>

                    <Accordion.Panel>
                        <Textarea value={result.data} autosize readOnly maxRows={8} />
                    </Accordion.Panel>
                </Accordion.Item>

                <Accordion.Item value="qr">
                    <Accordion.Control>Re-generate and download</Accordion.Control>

                    <Accordion.Panel>
                        {openPanel === "qr" ? (
                            <Suspense
                                fallback={
                                    <Group justify="center" py="md">
                                        <Loader size="sm" />
                                    </Group>
                                }
                            >
                                <QRPreview
                                    value={result.data}
                                    fileName="scanned-qr"
                                    maxSize={260}
                                />
                            </Suspense>
                        ) : null}
                    </Accordion.Panel>
                </Accordion.Item>
            </Accordion>
        </Card>
    );
}

export default QRcodeData;
