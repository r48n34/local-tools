import { Alert, Box, Loader, Text } from "@mantine/core";
import { IconAlertTriangle } from "@tabler/icons-react";
import { useEffect, useRef, useState } from "react";

import type { WatermarkSettings } from "../../../types/imageWatermark";
import { decodeImageFile, renderToCanvas, toErrorMessage } from "../../../utils/imageCore";
import type { DecodedImage } from "../../../utils/imageCore";
import { drawWatermark } from "../../../utils/imageWatermark";

const PREVIEW_MAX_WIDTH = 860;
const PREVIEW_MAX_HEIGHT = 520;
const PREVIEW_DEBOUNCE_MS = 120;

type WatermarkPreviewProps = {
    file: File | null;
    settings: WatermarkSettings;
};

function WatermarkPreview({ file, settings }: WatermarkPreviewProps) {
    const canvasRef = useRef<HTMLCanvasElement | null>(null);
    const decodedRef = useRef<DecodedImage | null>(null);
    const [ready, setReady] = useState(false);
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState<string | null>(null);

    useEffect(() => {
        let cancelled = false;

        decodedRef.current?.release();
        decodedRef.current = null;
        setReady(false);
        setError(null);

        if (!file) {
            setLoading(false);
            return;
        }

        setLoading(true);
        decodeImageFile(file)
            .then((decoded) => {
                if (cancelled) {
                    decoded.release();
                    return;
                }
                decodedRef.current = decoded;
                setReady(true);
                setLoading(false);
            })
            .catch((decodeError: unknown) => {
                if (cancelled) {
                    return;
                }
                setError(toErrorMessage(decodeError, "This image could not be decoded."));
                setLoading(false);
            });

        return () => {
            cancelled = true;
            decodedRef.current?.release();
            decodedRef.current = null;
        };
    }, [file]);

    useEffect(() => {
        if (!ready) {
            return;
        }

        const decoded = decodedRef.current;
        const canvas = canvasRef.current;
        if (!decoded || !canvas) {
            return;
        }

        const timer = window.setTimeout(() => {
            try {
                const scale = Math.min(
                    1,
                    PREVIEW_MAX_WIDTH / Math.max(1, decoded.width),
                    PREVIEW_MAX_HEIGHT / Math.max(1, decoded.height),
                );
                const width = Math.max(1, Math.round(decoded.width * scale));
                const height = Math.max(1, Math.round(decoded.height * scale));

                const rendered = renderToCanvas(
                    decoded,
                    width,
                    height,
                    settings.format === "jpeg" ? "#ffffff" : undefined,
                );

                try {
                    const context = rendered.getContext("2d");
                    if (!context) {
                        setError("This browser cannot draw the watermark preview.");
                        return;
                    }

                    drawWatermark(context, width, height, settings);

                    canvas.width = width;
                    canvas.height = height;
                    const visibleContext = canvas.getContext("2d");
                    visibleContext?.drawImage(rendered, 0, 0);
                } finally {
                    rendered.width = 0;
                    rendered.height = 0;
                }
            } catch (renderError) {
                setError(toErrorMessage(renderError, "The preview could not be rendered."));
            }
        }, PREVIEW_DEBOUNCE_MS);

        return () => {
            window.clearTimeout(timer);
        };
    }, [ready, settings]);

    return (
        <Box>
            {error && (
                <Alert
                    color="red"
                    variant="light"
                    icon={<IconAlertTriangle size={16} />}
                    title="Preview unavailable"
                    mb="sm"
                >
                    <Text fz="sm">{error}</Text>
                </Alert>
            )}

            <Box
                pos="relative"
                style={{
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                    minHeight: 260,
                    overflow: "hidden",
                    borderRadius: 8,
                    background: "var(--mantine-color-gray-1)",
                }}
            >
                {loading && <Loader size="md" pos="absolute" />}

                <canvas
                    ref={canvasRef}
                    aria-label="Watermark preview"
                    style={{
                        maxWidth: "100%",
                        height: "auto",
                        display: loading ? "none" : "block",
                    }}
                />

                {!file && !loading && (
                    <Text c="dimmed" fz="sm" ta="center" p="md">
                        Add an image to preview the watermark
                    </Text>
                )}
            </Box>
        </Box>
    );
}

export default WatermarkPreview;
