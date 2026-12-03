import { useCallback, useEffect, useRef, useState } from "react";
import {
    ActionIcon,
    Alert,
    Box,
    Card,
    Grid,
    Group,
    Loader,
    Slider,
    Stack,
    Text,
    Tooltip,
} from "@mantine/core";
import { IconAlertCircle, IconRefresh } from "@tabler/icons-react";
import Cropper from "react-easy-crop";

import {
    CROP_MAX_SIZE,
    canvasToObjectUrl,
    cropRegionToCanvas,
    loadCropImage,
    type CroppedObj,
} from "../../../utils/cropImage";
import { scanQrCanvas, closeImageSource } from "../../../utils/qrUtils";
import type { QrScanResult } from "../../../types/qrScan";
import QRcodeData from "./QRcodeData";
import DownloadImagesBtn from "./DownloadImagesBtn";

/** Wait for the drag to settle before paying for a crop + decode. */
const SCAN_DEBOUNCE_MS = 180;
const MIN_ZOOM = 1;
const MAX_ZOOM = 4;

type CropSource = ImageBitmap | HTMLImageElement;

type CropImagesCheckProps = {
    src: string;
    /** Payload the full image scan already showed; the crop result is hidden for the same code. */
    alreadyDecoded?: string;
};

function CropImagesCheck({ src, alreadyDecoded }: CropImagesCheckProps) {
    const [crop, setCrop] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
    const [zoom, setZoom] = useState<number>(MIN_ZOOM);
    const [preview, setPreview] = useState<string>("");
    const [result, setResult] = useState<QrScanResult | null>(null);
    const [scanning, setScanning] = useState<boolean>(false);
    const [failed, setFailed] = useState<boolean>(false);

    const sourceRef = useRef<CropSource | null>(null);
    const sourcePromiseRef = useRef<Promise<CropSource> | null>(null);
    // Invalidates an in-flight image decode when the source changes.
    const sourceGenerationRef = useRef<number>(0);
    const previewRef = useRef<string>("");
    // Every crop job gets an id so late results never overwrite a newer crop.
    const jobRef = useRef<number>(0);
    const timerRef = useRef<number | null>(null);
    const latestRegionRef = useRef<CroppedObj | null>(null);

    const revokePreview = useCallback(() => {
        if (previewRef.current !== "") {
            URL.revokeObjectURL(previewRef.current);
            previewRef.current = "";
        }
    }, []);

    /** Decodes the image once and shares it with every crop pass. */
    const ensureSource = useCallback(() => {
        if (sourceRef.current) {
            return Promise.resolve(sourceRef.current);
        }

        if (!sourcePromiseRef.current) {
            const generation = sourceGenerationRef.current;

            sourcePromiseRef.current = loadCropImage(src).then((source) => {
                if (generation !== sourceGenerationRef.current) {
                    // The image changed while decoding; drop this bitmap.
                    closeImageSource(source);
                } else {
                    sourceRef.current = source;
                }

                return source;
            });
        }

        return sourcePromiseRef.current;
    }, [src]);

    const runCropScan = useCallback(
        async (region: CroppedObj) => {
            const job = ++jobRef.current;
            setScanning(true);

            try {
                const source = await ensureSource();
                const canvas = cropRegionToCanvas(source, region, CROP_MAX_SIZE);
                if (!canvas) {
                    throw new Error("Could not crop the image");
                }

                const [scan, url] = await Promise.all([
                    scanQrCanvas(canvas),
                    canvasToObjectUrl(canvas),
                ]);

                if (job !== jobRef.current) {
                    URL.revokeObjectURL(url);

                    return;
                }

                revokePreview();
                previewRef.current = url;
                setPreview(url);
                setResult(scan);
                setFailed(false);
            } catch (error) {
                if (job === jobRef.current) {
                    console.error(error);
                    setFailed(true);
                }
            } finally {
                if (job === jobRef.current) {
                    setScanning(false);
                }
            }
        },
        [ensureSource, revokePreview],
    );

    const scheduleCropScan = useCallback(
        (region: CroppedObj) => {
            latestRegionRef.current = region;

            if (timerRef.current !== null) {
                window.clearTimeout(timerRef.current);
            }

            timerRef.current = window.setTimeout(() => {
                timerRef.current = null;
                const pendingRegion = latestRegionRef.current;
                latestRegionRef.current = null;

                if (pendingRegion) {
                    void runCropScan(pendingRegion);
                }
            }, SCAN_DEBOUNCE_MS);
        },
        [runCropScan],
    );

    const onCropComplete = useCallback(
        (_croppedArea: CroppedObj, croppedAreaPixels: CroppedObj) => {
            scheduleCropScan(croppedAreaPixels);
        },
        [scheduleCropScan],
    );

    useEffect(() => {
        revokePreview();
        sourceRef.current = null;
        sourcePromiseRef.current = null;
        latestRegionRef.current = null;
        setPreview("");
        setResult(null);
        setScanning(false);
        setFailed(false);
        setCrop({ x: 0, y: 0 });
        setZoom(MIN_ZOOM);

        ensureSource().catch(() => setFailed(true));

        return () => {
            jobRef.current += 1;
            sourceGenerationRef.current += 1;

            if (timerRef.current !== null) {
                window.clearTimeout(timerRef.current);
                timerRef.current = null;
            }

            sourcePromiseRef.current = null;

            if (sourceRef.current) {
                closeImageSource(sourceRef.current);
                sourceRef.current = null;
            }
        };
    }, [src, ensureSource, revokePreview]);

    useEffect(
        () => () => {
            revokePreview();
        },
        [revokePreview],
    );

    const resetCrop = useCallback(() => {
        setCrop({ x: 0, y: 0 });
        setZoom(MIN_ZOOM);
    }, []);

    return (
        <Stack gap="sm">
            <Group justify="space-between" wrap="nowrap">
                <Text fw={500} fz={14}>
                    Crop the code for a better read
                </Text>

                <Tooltip label="Reset crop">
                    <ActionIcon variant="subtle" onClick={resetCrop} aria-label="Reset crop">
                        <IconRefresh size={18} />
                    </ActionIcon>
                </Tooltip>
            </Group>

            <Grid>
                <Grid.Col span={{ base: 12, md: 7, lg: 8 }}>
                    <Card padding="sm" radius="md" withBorder>
                        <Box h={240} pos="relative">
                            <Cropper
                                image={src}
                                crop={crop}
                                zoom={zoom}
                                zoomSpeed={0.2}
                                onCropChange={setCrop}
                                onCropComplete={onCropComplete}
                                onZoomChange={setZoom}
                                restrictPosition={false}
                                showGrid={false}
                                aspect={1}
                                objectFit="contain"
                            />
                        </Box>

                        <Group gap="xs" mt="sm" px={4}>
                            <Text size="xs" c="dimmed">
                                Zoom
                            </Text>

                            <Slider
                                flex={1}
                                min={MIN_ZOOM}
                                max={MAX_ZOOM}
                                step={0.05}
                                value={zoom}
                                onChange={setZoom}
                                label={null}
                                aria-label="Crop zoom"
                            />

                            <Text size="xs" c="dimmed" w={32} ta="right">
                                {zoom.toFixed(1)}×
                            </Text>
                        </Group>
                    </Card>
                </Grid.Col>

                <Grid.Col span={{ base: 12, md: 5, lg: 4 }}>
                    <Card padding="sm" radius="md" withBorder h="100%">
                        <Group justify="center" align="center" h={240}>
                            {scanning ? (
                                <Group gap="sm">
                                    <Loader size="sm" />
                                    <Text fz="sm" c="dimmed">
                                        Reading the crop…
                                    </Text>
                                </Group>
                            ) : preview !== "" ? (
                                <img
                                    src={preview}
                                    alt="Cropped QR code preview"
                                    style={{
                                        maxWidth: "100%",
                                        maxHeight: 220,
                                        objectFit: "contain",
                                    }}
                                />
                            ) : (
                                <Text fz="sm" c="dimmed" ta="center">
                                    Move or zoom the crop to select a code
                                </Text>
                            )}
                        </Group>

                        <Group justify="flex-end" mt={4} mr={4}>
                            {preview !== "" && !scanning && (
                                <DownloadImagesBtn imgSrc={preview} fileName="cropped_qr.jpg" />
                            )}
                        </Group>
                    </Card>
                </Grid.Col>
            </Grid>

            {failed && (
                <Alert
                    color="red"
                    variant="light"
                    icon={<IconAlertCircle size={18} />}
                    title="Could not read this image"
                >
                    Try another image; the crop tool needs a picture the browser can decode.
                </Alert>
            )}

            {result && (!alreadyDecoded || (result.found && result.data !== alreadyDecoded)) && (
                <QRcodeData
                    result={result}
                    title="QR content found in the cropped area"
                    showEmptyState={alreadyDecoded === undefined}
                    emptyTitle="No QR code in this crop"
                    emptyMessage="Move or zoom the crop box above so the code sits inside it."
                />
            )}
        </Stack>
    );
}

export default CropImagesCheck;
