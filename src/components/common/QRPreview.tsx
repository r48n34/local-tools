import { useState } from "react";
import { Button, Group, Stack, Text, Tooltip } from "@mantine/core";
import { IconArrowBarToDown } from "@tabler/icons-react";
import { QRCode, useQRCodeDownload } from "@gfazioli/mantine-qr-code";
import toast from "react-hot-toast";

import CopyBtn from "./CopyBtn";
import { defaultQRDesign, type QRDesign } from "../../types/qrCode";

export type QRDownloadFormat = "svg" | "png" | "jpeg" | "webp";

const downloadFormats: QRDownloadFormat[] = ["svg", "png", "jpeg", "webp"];

type QRPreviewProps = {
    /** Payload to encode. The preview renders an empty state when it is blank. */
    value: string;
    design?: QRDesign;
    /** Downloaded file name, without extension */
    fileName?: string;
    /** Maximum rendered width in pixels */
    maxSize?: number;
    showDownloads?: boolean;
    showCopy?: boolean;
    emptyLabel?: string;
};

function QRPreview({
    value,
    design = defaultQRDesign,
    fileName = "qr-code",
    maxSize = 320,
    showDownloads = true,
    showCopy = true,
    emptyLabel = "Fill in the content on the left to preview your QR code",
}: QRPreviewProps) {
    const { ref, download } = useQRCodeDownload({ fileName, scale: 8 });
    const [busyFormat, setBusyFormat] = useState<QRDownloadFormat | null>(null);

    const handleDownload = async (format: QRDownloadFormat) => {
        setBusyFormat(format);

        try {
            await download({ format });
            toast.success(`${format.toUpperCase()} QR code downloaded`);
        } catch (error) {
            console.error(error);
            toast.error(`Could not download the ${format.toUpperCase()} QR code`);
        } finally {
            setBusyFormat(null);
        }
    };

    return (
        <Stack align="center" gap="md">
            {value !== "" ? (
                <QRCode
                    ref={ref}
                    value={value}
                    color={design.color}
                    background={design.transparentBackground ? "transparent" : design.background}
                    errorCorrectionLevel={design.errorCorrectionLevel}
                    quietZone={design.quietZone}
                    dotStyle={design.dotStyle}
                    cornerStyle={design.cornerStyle}
                    image={design.image || undefined}
                    imageSize={design.imageSize}
                    imagePadding={design.imagePadding}
                    imageRadius={design.imageRadius}
                    imageExcavate={design.imageExcavate}
                    radius="md"
                    style={{
                        width: "100%",
                        maxWidth: maxSize,
                        height: "auto",
                        aspectRatio: "1",
                    }}
                />
            ) : (
                <Text c="dimmed" fz="sm" ta="center" py={48} maw={maxSize}>
                    {emptyLabel}
                </Text>
            )}

            {showDownloads && value !== "" && (
                <Group justify="center" gap="xs">
                    {downloadFormats.map((format) => (
                        <Tooltip key={format} label={`Download ${format.toUpperCase()}`}>
                            <Button
                                size="xs"
                                variant="light"
                                leftSection={<IconArrowBarToDown size="1rem" />}
                                loading={busyFormat === format}
                                onClick={() => handleDownload(format)}
                            >
                                {format.toUpperCase()}
                            </Button>
                        </Tooltip>
                    ))}

                    {showCopy && <CopyBtn value={value} size="sm" variant="light" />}
                </Group>
            )}
        </Stack>
    );
}

export default QRPreview;
