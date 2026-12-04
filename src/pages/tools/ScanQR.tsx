import { Suspense, lazy, useCallback, useEffect, useState } from "react";
import {
    ActionIcon,
    Alert,
    Anchor,
    Box,
    Button,
    Card,
    Container,
    FileButton,
    Group,
    Image,
    Kbd,
    Loader,
    Stack,
    Text,
    Tooltip,
} from "@mantine/core";
import { Dropzone, type FileRejection } from "@mantine/dropzone";
import {
    IconAlertCircle,
    IconCrop,
    IconDeviceLaptop,
    IconPhoto,
    IconQrcode,
    IconRefresh,
    IconUpload,
    IconX,
} from "@tabler/icons-react";
import { Helmet } from "react-helmet-async";
import toast from "react-hot-toast";

import QRcodeData from "../../components/tools/ScanQR/QRcodeData";
import { prepareQrScanner, scanQrImage } from "../../utils/qrUtils";
import type { QrScanResult } from "../../types/qrScan";

// The cropper is only needed once an image is loaded, so it stays out of the
// page's initial chunk.
const CropImagesCheck = lazy(() => import("../../components/tools/ScanQR/CropImagesCheck"));

const MAX_FILE_SIZE = 25 * 1024 ** 2;
const ACCEPTED_TYPES = [
    "image/png",
    "image/jpeg",
    "image/webp",
    "image/gif",
    "image/bmp",
    "image/avif",
];
const ACCEPT_ATTRIBUTE = ACCEPTED_TYPES.join(",");
const PASTE_MODIFIER =
    typeof navigator !== "undefined" && /Mac|iPhone|iPad|iPod/.test(navigator.platform)
        ? "⌘"
        : "Ctrl";

type ScanStatus = "idle" | "scanning" | "done" | "error";

function formatBytes(bytes: number): string {
    if (bytes < 1024) {
        return `${bytes} B`;
    }

    if (bytes < 1024 ** 2) {
        return `${(bytes / 1024).toFixed(1)} KB`;
    }

    return `${(bytes / 1024 ** 2).toFixed(1)} MB`;
}

function formatDuration(durationMs: number): string {
    if (durationMs < 1000) {
        return `${Math.max(1, Math.round(durationMs))} ms`;
    }

    return `${(durationMs / 1000).toFixed(1)} s`;
}

function validateFile(file: File): string | null {
    if (file.size === 0) {
        return "That file is empty";
    }

    if (file.size > MAX_FILE_SIZE) {
        return `Images must be smaller than ${formatBytes(MAX_FILE_SIZE)}`;
    }

    if (file.type !== "" && !file.type.startsWith("image/")) {
        return "Pick an image file: PNG, JPEG, WebP, GIF, BMP or AVIF";
    }

    return null;
}

function describeStatus(status: ScanStatus, result: QrScanResult | null): string {
    if (status === "error") {
        return "This image could not be read";
    }

    if (status !== "done" || !result) {
        return "";
    }

    if (result.found) {
        return `Decoded in ${formatDuration(result.durationMs)} · ${result.passes.length} pass${
            result.passes.length === 1 ? "" : "es"
        }`;
    }

    return `Scanned in ${formatDuration(result.durationMs)}, no QR code found`;
}

function ScanQR() {
    const [file, setFile] = useState<File | null>(null);
    const [imageUrl, setImageUrl] = useState("");
    const [status, setStatus] = useState<ScanStatus>("idle");
    const [result, setResult] = useState<QrScanResult | null>(null);
    const [errorMessage, setErrorMessage] = useState("");
    // The crop tool is heavy, so it only mounts when it is needed or opened.
    const [showCrop, setShowCrop] = useState(false);

    // Give the worker a head start so the first scan does not wait for jsQR.
    useEffect(() => {
        prepareQrScanner();
    }, []);

    useEffect(() => {
        if (!file) {
            setImageUrl("");

            return;
        }

        const objectUrl = URL.createObjectURL(file);
        setImageUrl(objectUrl);

        return () => URL.revokeObjectURL(objectUrl);
    }, [file]);

    useEffect(() => {
        if (imageUrl === "") {
            setStatus("idle");
            setResult(null);

            return;
        }

        let cancelled = false;
        setStatus("scanning");
        setResult(null);
        setErrorMessage("");

        scanQrImage(imageUrl)
            .then((scan) => {
                if (cancelled) {
                    return;
                }

                setResult(scan);
                setStatus("done");

                if (scan.found) {
                    toast.success(`QR code decoded in ${formatDuration(scan.durationMs)}`);
                }
            })
            .catch((error: unknown) => {
                if (cancelled) {
                    return;
                }

                console.error(error);
                setErrorMessage(
                    error instanceof Error ? error.message : "This image could not be read",
                );
                setStatus("error");
            });

        return () => {
            cancelled = true;
        };
    }, [imageUrl]);

    const selectFile = useCallback((candidate: File | null) => {
        if (!candidate) {
            return;
        }

        const problem = validateFile(candidate);
        if (problem) {
            toast.error(problem);

            return;
        }

        setResult(null);
        setErrorMessage("");
        setShowCrop(false);
        setFile(candidate);
    }, []);

    const reset = useCallback(() => {
        setFile(null);
        setResult(null);
        setErrorMessage("");
        setShowCrop(false);
        setStatus("idle");
    }, []);

    useEffect(() => {
        const handlePaste = (event: ClipboardEvent) => {
            const pasted = Array.from(event.clipboardData?.files ?? []).find((item) =>
                item.type.startsWith("image/"),
            );

            if (!pasted) {
                return;
            }

            event.preventDefault();
            selectFile(pasted);
        };

        window.addEventListener("paste", handlePaste);

        return () => window.removeEventListener("paste", handlePaste);
    }, [selectFile]);

    const handleReject = useCallback((rejections: FileRejection[]) => {
        toast.error(
            rejections[0]?.errors?.[0]?.message ??
                "Some files were rejected. Use a PNG, JPEG, WebP, GIF, BMP or AVIF image.",
        );
    }, []);

    const scanning = status === "scanning";
    const found = status === "done" && result?.found === true;

    return (
        <>
            <Helmet>
                <title>Scan QR | Local Tools</title>
                <meta
                    name="description"
                    content="Read a QR code from an image in your browser. Nothing is uploaded, decoding runs locally."
                />
            </Helmet>

            <Container size={"lg"}>
                <Text ta={"center"} fz={38} fw={300} mb={32} mt={12}>
                    <IconQrcode size={30} /> QR scan
                </Text>

                <Text ta={"center"} fz={22} fw={300} mt={-34} c="dimmed">
                    Read a QR code from an image, right in your browser
                </Text>

                <Box mt="xl">
                    {!file ? (
                        <Stack gap="md">
                            <Dropzone
                                onDrop={(files) => selectFile(files[0] ?? null)}
                                onReject={handleReject}
                                maxSize={MAX_FILE_SIZE}
                                maxFiles={1}
                                multiple={false}
                                accept={ACCEPTED_TYPES}
                                aria-label="Choose a QR code image to scan"
                            >
                                <Group
                                    justify="center"
                                    gap="xl"
                                    mih={190}
                                    style={{ pointerEvents: "none" }}
                                >
                                    <Dropzone.Accept>
                                        <IconUpload
                                            size={52}
                                            stroke={1.5}
                                            color="var(--mantine-color-blue-6)"
                                        />
                                    </Dropzone.Accept>
                                    <Dropzone.Reject>
                                        <IconX
                                            size={52}
                                            stroke={1.5}
                                            color="var(--mantine-color-red-6)"
                                        />
                                    </Dropzone.Reject>
                                    <Dropzone.Idle>
                                        <IconQrcode
                                            size={52}
                                            stroke={1.5}
                                            color="var(--mantine-color-dimmed)"
                                        />
                                    </Dropzone.Idle>

                                    <div>
                                        <Text size="xl" inline>
                                            Drop a QR image here or click to pick one
                                        </Text>
                                        <Text size="sm" c="dimmed" mt={8}>
                                            You can also paste a screenshot with{" "}
                                            <Kbd>{PASTE_MODIFIER}</Kbd> + <Kbd>V</Kbd>
                                        </Text>
                                        <Text size="sm" c="dimmed" mt={4}>
                                            PNG, JPEG, WebP, GIF, BMP, AVIF · up to{" "}
                                            {formatBytes(MAX_FILE_SIZE)}
                                        </Text>
                                    </div>
                                </Group>
                            </Dropzone>

                            <Group justify="center" gap="xs" c="dimmed" mt={4}>
                                <IconDeviceLaptop size={16} />
                                <Text size="sm">
                                    Decoded on this device. No upload, no account, works offline.
                                </Text>
                            </Group>

                            <Group justify="center" mt="xs">
                                <Anchor href="/cameraQR" size="sm">
                                    Or scan a code live with your camera
                                </Anchor>
                            </Group>
                        </Stack>
                    ) : (
                        <Stack gap="md">
                            <Card withBorder padding="md" radius="md">
                                <Group align="flex-start" wrap="nowrap" gap="md">
                                    {imageUrl !== "" && (
                                        <Image
                                            src={imageUrl}
                                            alt={`Preview of ${file.name}`}
                                            h={112}
                                            w={112}
                                            fit="contain"
                                            radius="sm"
                                            bg="gray.1"
                                        />
                                    )}

                                    <Stack gap={4} style={{ flex: 1, minWidth: 0 }}>
                                        <Text fw={500} truncate title={file.name}>
                                            {file.name}
                                        </Text>

                                        <Text size="sm" c="dimmed">
                                            {formatBytes(file.size)}
                                            {result
                                                ? ` · ${result.sourceWidth}×${result.sourceHeight}px`
                                                : ""}
                                        </Text>

                                        {scanning ? (
                                            <Group gap={6} mt={2}>
                                                <Loader size="xs" />
                                                <Text size="sm" c="dimmed">
                                                    Scanning the whole image…
                                                </Text>
                                            </Group>
                                        ) : (
                                            <Text size="sm" c="dimmed" mt={2}>
                                                {describeStatus(status, result)}
                                            </Text>
                                        )}
                                    </Stack>

                                    <Group gap="xs" wrap="nowrap">
                                        <FileButton onChange={selectFile} accept={ACCEPT_ATTRIBUTE}>
                                            {(props) => (
                                                <Button
                                                    {...props}
                                                    variant="light"
                                                    leftSection={<IconRefresh size={16} />}
                                                >
                                                    Replace
                                                </Button>
                                            )}
                                        </FileButton>

                                        <Tooltip label="Clear the selected image">
                                            <ActionIcon
                                                variant="subtle"
                                                color="red"
                                                onClick={reset}
                                                aria-label="Clear the selected image"
                                            >
                                                <IconX size={18} />
                                            </ActionIcon>
                                        </Tooltip>
                                    </Group>
                                </Group>
                            </Card>

                            {status === "error" && (
                                <Alert
                                    color="red"
                                    variant="light"
                                    icon={<IconAlertCircle size={18} />}
                                    title="Could not read this image"
                                >
                                    {errorMessage !== "" ? `${errorMessage}. ` : ""}
                                    Try another file; the browser was unable to decode this picture.
                                </Alert>
                            )}

                            {status === "done" && result && !result.found && (
                                <Alert
                                    color="orange"
                                    variant="light"
                                    icon={<IconAlertCircle size={18} />}
                                    title="No QR code found in the whole image"
                                >
                                    The code may be small or blurry. Crop it below and we will
                                    decode that area instead.
                                </Alert>
                            )}

                            {found && result && (
                                <QRcodeData
                                    result={result}
                                    title="QR content found in this image"
                                />
                            )}

                            {status === "done" && imageUrl !== "" && found && (
                                <Group justify="center">
                                    <Button
                                        variant="subtle"
                                        size="compact-sm"
                                        leftSection={<IconCrop size={16} />}
                                        onClick={() => setShowCrop((current) => !current)}
                                    >
                                        {showCrop
                                            ? "Hide the crop tool"
                                            : "Crop another part of the image"}
                                    </Button>
                                </Group>
                            )}

                            {status === "done" && imageUrl !== "" && (showCrop || !found) && (
                                <Suspense
                                    fallback={
                                        <Card withBorder padding="md" radius="md">
                                            <Group justify="center" gap="sm" py="md">
                                                <Loader size="sm" />
                                                <Text size="sm" c="dimmed">
                                                    Loading the crop tool…
                                                </Text>
                                            </Group>
                                        </Card>
                                    }
                                >
                                    <CropImagesCheck
                                        src={imageUrl}
                                        alreadyDecoded={found ? result?.data : undefined}
                                    />
                                </Suspense>
                            )}

                            <Group justify="center" mt="xs">
                                <Button
                                    variant="subtle"
                                    leftSection={<IconPhoto size={16} />}
                                    onClick={reset}
                                >
                                    Scan another image
                                </Button>
                            </Group>
                        </Stack>
                    )}
                </Box>
            </Container>
        </>
    );
}

export default ScanQR;
