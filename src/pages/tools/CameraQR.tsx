import { useCallback, useEffect, useState } from "react";
import { Anchor, Card, Container, Grid, Group, List, Stack, Text, ThemeIcon } from "@mantine/core";
import { IconCamera, IconDeviceLaptop, IconQrcode } from "@tabler/icons-react";
import { Helmet } from "react-helmet-async";
import toast from "react-hot-toast";

import CameraScanHistory from "../../components/tools/QRcamera/CameraScanHistory";
import CameraScanner from "../../components/tools/QRcamera/CameraScanner";
import QRcodeData from "../../components/tools/ScanQR/QRcodeData";
import { prepareQrScanner } from "../../utils/qrUtils";
import type { CameraScanEntry } from "../../types/qrCamera";
import type { QrScanResult } from "../../types/qrScan";

const MAX_HISTORY = 12;
let scanSequence = 0;

function createScanEntry(result: QrScanResult): CameraScanEntry {
    scanSequence += 1;
    const scannedAt = Date.now();

    return {
        id: `scan-${scannedAt}-${scanSequence}`,
        result,
        scannedAt,
    };
}

function CameraQR() {
    const [latest, setLatest] = useState<QrScanResult | null>(null);
    const [activeId, setActiveId] = useState<string | null>(null);
    const [history, setHistory] = useState<CameraScanEntry[]>([]);

    // Warm the decoder worker so the first camera frame is not delayed by it.
    useEffect(() => {
        prepareQrScanner();
    }, []);

    const handleScan = useCallback((result: QrScanResult) => {
        const entry = createScanEntry(result);
        setLatest(result);
        setActiveId(entry.id);
        setHistory((current) => {
            const [first, ...rest] = current;

            // Re-reading the same code updates the newest entry instead of
            // filling the history with duplicates.
            if (first !== undefined && first.result.data === result.data) {
                return [{ ...first, id: entry.id, result, scannedAt: entry.scannedAt }, ...rest];
            }

            return [entry, ...current].slice(0, MAX_HISTORY);
        });
        // A single toast id keeps rapid consecutive scans from stacking.
        toast.success("QR code read", { id: "camera-qr-scan" });
    }, []);

    const handleSelect = useCallback((entry: CameraScanEntry) => {
        setLatest(entry.result);
        setActiveId(entry.id);
    }, []);

    const handleClear = useCallback(() => {
        setHistory([]);
        setActiveId(null);
    }, []);

    return (
        <>
            <Helmet>
                <title>Camera QR scanner | Local Tools</title>
                <meta
                    name="description"
                    content="Scan QR codes with your camera in the browser. Frames are decoded locally and never uploaded."
                />
            </Helmet>

            <Container size={"lg"}>
                <Text ta={"center"} fz={38} fw={300} mb={32} mt={12}>
                    <IconCamera size={30} /> Camera QR scanner
                </Text>

                <Text ta={"center"} fz={22} fw={300} mt={-34} c="dimmed">
                    Point your camera at a QR code, decoded on your device
                </Text>

                <Grid gap="lg" mt="sm">
                    <Grid.Col span={{ base: 12, md: 7 }}>
                        <CameraScanner onScan={handleScan} />

                        <Group justify="center" gap="xs" c="dimmed" mt="sm">
                            <IconDeviceLaptop size={16} />
                            <Text size="sm">The camera feed never leaves this device.</Text>
                            <Anchor href="/scanQR" size="sm">
                                No camera? Scan an image instead
                            </Anchor>
                        </Group>
                    </Grid.Col>

                    <Grid.Col span={{ base: 12, md: 5 }}>
                        {latest ? (
                            <QRcodeData result={latest} title="Decoded content" />
                        ) : (
                            <Card withBorder radius="md" padding="lg">
                                <Stack gap="md">
                                    <Group gap="xs">
                                        <ThemeIcon variant="light" radius="xl" size="lg">
                                            <IconQrcode size={20} />
                                        </ThemeIcon>
                                        <Text fw={500}>How it works</Text>
                                    </Group>

                                    <List size="sm" spacing="xs" c="dimmed">
                                        <List.Item>
                                            Allow camera access when the browser asks for it.
                                        </List.Item>
                                        <List.Item>
                                            Hold the code flat and fill the square frame.
                                        </List.Item>
                                        <List.Item>
                                            Every frame is decoded in this tab, nothing is uploaded.
                                        </List.Item>
                                    </List>
                                </Stack>
                            </Card>
                        )}

                        <CameraScanHistory
                            entries={history}
                            activeId={activeId}
                            onSelect={handleSelect}
                            onClear={handleClear}
                        />
                    </Grid.Col>
                </Grid>
            </Container>
        </>
    );
}

export default CameraQR;
