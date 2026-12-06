import { Box, useComputedColorScheme } from "@mantine/core";
import { useEffect, useRef } from "react";
import type { AudioCutterMode } from "../../../types/audioCutter";

interface InteractiveWaveformProps {
    bars: number[];
    mode: AudioCutterMode;
    duration: number;
    selectionStart: number;
    selectionEnd: number;
    splitMarkers?: number[];
    playheadSec?: number;
    height?: number;
    onSeek?: (seconds: number) => void;
}

const CANVAS_WIDTH = 960;

function InteractiveWaveform({
    bars,
    mode,
    duration,
    selectionStart,
    selectionEnd,
    splitMarkers = [],
    playheadSec,
    height = 148,
    onSeek,
}: InteractiveWaveformProps) {
    const canvasRef = useRef<HTMLCanvasElement | null>(null);
    const colorScheme = useComputedColorScheme("light");

    useEffect(() => {
        const canvas = canvasRef.current;
        if (!canvas) {
            return;
        }
        const ctx = canvas.getContext("2d");
        if (!ctx) {
            return;
        }

        const width = CANVAS_WIDTH;
        const h = height;
        const isDark = colorScheme === "dark";
        const safeDur = duration > 0 ? duration : 1;
        const startRatio = Math.max(0, Math.min(1, selectionStart / safeDur));
        const endRatio = Math.max(startRatio, Math.min(1, selectionEnd / safeDur));

        ctx.clearRect(0, 0, width, h);
        ctx.fillStyle = isDark ? "#1f2229" : "#f8f9fa";
        ctx.fillRect(0, 0, width, h);

        // Center baseline
        const midY = h / 2;
        ctx.strokeStyle = isDark ? "rgba(255,255,255,0.08)" : "rgba(0,0,0,0.08)";
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(0, midY);
        ctx.lineTo(width, midY);
        ctx.stroke();

        // Selection shading
        if (mode === "keep" || mode === "remove") {
            const x1 = startRatio * width;
            const x2 = endRatio * width;
            const fill =
                mode === "keep"
                    ? isDark
                        ? "rgba(34, 139, 230, 0.16)"
                        : "rgba(34, 139, 230, 0.12)"
                    : isDark
                      ? "rgba(250, 82, 82, 0.22)"
                      : "rgba(250, 82, 82, 0.14)";
            const edge = mode === "keep" ? "#228be6" : "#fa5252";

            ctx.fillStyle = fill;
            ctx.fillRect(x1, 0, x2 - x1, h);

            ctx.strokeStyle = edge;
            ctx.lineWidth = 2;
            ctx.beginPath();
            ctx.moveTo(x1, 0);
            ctx.lineTo(x1, h);
            ctx.moveTo(x2, 0);
            ctx.lineTo(x2, h);
            ctx.stroke();
        }

        // Waveform bars
        const count = bars.length;
        if (count > 0) {
            const gap = 2;
            const slotWidth = width / count;
            const barWidth = Math.max(2, slotWidth - gap);
            const maxHalf = h * 0.42;

            for (let idx = 0; idx < count; idx += 1) {
                const value = Math.max(0.05, Math.min(1, bars[idx]));
                const halfH = value * maxHalf;
                const x = idx * slotWidth + (slotWidth - barWidth) / 2;
                const ratio = (idx + 0.5) / count;
                const inside = ratio >= startRatio && ratio <= endRatio;

                if (mode === "split") {
                    ctx.fillStyle = "#228be6";
                } else if (mode === "keep") {
                    ctx.fillStyle = inside
                        ? "#228be6"
                        : isDark
                          ? "rgba(255,255,255,0.22)"
                          : "rgba(0,0,0,0.18)";
                } else {
                    ctx.fillStyle = inside
                        ? "#fa5252"
                        : isDark
                          ? "rgba(34, 139, 230, 0.85)"
                          : "#228be6";
                }

                ctx.fillRect(x, midY - halfH, barWidth, halfH * 2);
            }
        }

        // Split markers
        if (mode === "split" && splitMarkers.length > 0) {
            ctx.save();
            ctx.strokeStyle = "#f59f00";
            ctx.lineWidth = 2;
            ctx.setLineDash([5, 4]);
            for (const marker of splitMarkers) {
                const ratio = Math.max(0, Math.min(1, marker / safeDur));
                const mx = ratio * width;
                ctx.beginPath();
                ctx.moveTo(mx, 0);
                ctx.lineTo(mx, h);
                ctx.stroke();
            }
            ctx.restore();
        }

        // Playhead
        if (typeof playheadSec === "number" && playheadSec >= 0 && duration > 0) {
            const px = Math.max(0, Math.min(1, playheadSec / safeDur)) * width;
            ctx.strokeStyle = isDark ? "#ffffff" : "#1a1b1e";
            ctx.lineWidth = 2;
            ctx.beginPath();
            ctx.moveTo(px, 0);
            ctx.lineTo(px, h);
            ctx.stroke();
        }
    }, [
        bars,
        mode,
        duration,
        selectionStart,
        selectionEnd,
        splitMarkers,
        playheadSec,
        height,
        colorScheme,
    ]);

    const handlePointerClick = (event: React.MouseEvent<HTMLCanvasElement>) => {
        if (!onSeek || duration <= 0) {
            return;
        }
        const rect = event.currentTarget.getBoundingClientRect();
        if (rect.width <= 0) {
            return;
        }
        const ratio = Math.max(0, Math.min(1, (event.clientX - rect.left) / rect.width));
        onSeek(Number((ratio * duration).toFixed(2)));
    };

    return (
        <Box
            style={{
                borderRadius: "var(--mantine-radius-md)",
                overflow: "hidden",
                border: "1px solid var(--mantine-color-default-border)",
            }}
        >
            <canvas
                ref={canvasRef}
                width={CANVAS_WIDTH}
                height={height}
                onClick={handlePointerClick}
                aria-label="Interactive audio waveform"
                style={{
                    width: "100%",
                    height: `${height}px`,
                    display: "block",
                    cursor: onSeek && duration > 0 ? "pointer" : "default",
                }}
            />
        </Box>
    );
}

export default InteractiveWaveform;
