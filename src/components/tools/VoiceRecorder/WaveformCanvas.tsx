import { Box, useComputedColorScheme } from "@mantine/core";
import { useEffect, useRef } from "react";

interface WaveformCanvasProps {
    /** Normalized [0, 1] amplitude bars. */
    bars: number[];
    /** Current recording/playback status for visual tinting. */
    mode: "idle" | "live" | "paused" | "recorded";
    /** Optional trim highlight fraction [0, 1]. */
    trimStartRatio?: number;
    trimEndRatio?: number;
    /** Optional playback head fraction [0, 1]. */
    playheadRatio?: number;
    height?: number;
}

const CANVAS_WIDTH = 900;

function WaveformCanvas({
    bars,
    mode,
    trimStartRatio = 0,
    trimEndRatio = 1,
    playheadRatio,
    height = 132,
}: WaveformCanvasProps) {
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

        ctx.clearRect(0, 0, width, h);

        // Background surface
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

        // Trim region highlight when a clip is recorded
        if (mode === "recorded") {
            const x1 = Math.max(0, Math.min(1, trimStartRatio)) * width;
            const x2 = Math.max(x1, Math.min(1, trimEndRatio)) * width;

            ctx.fillStyle = isDark ? "rgba(34, 139, 230, 0.14)" : "rgba(34, 139, 230, 0.1)";
            ctx.fillRect(x1, 0, x2 - x1, h);

            ctx.strokeStyle = "#228be6";
            ctx.lineWidth = 2;
            ctx.beginPath();
            ctx.moveTo(x1, 0);
            ctx.lineTo(x1, h);
            ctx.moveTo(x2, 0);
            ctx.lineTo(x2, h);
            ctx.stroke();
        }

        const count = bars.length;
        if (count > 0) {
            const gap = 3;
            const slotWidth = width / count;
            const barWidth = Math.max(2, slotWidth - gap);
            const maxBarHalfHeight = h * 0.42;

            for (let index = 0; index < count; index += 1) {
                const value = Math.max(0.04, Math.min(1, bars[index]));
                const barHalfHeight = value * maxBarHalfHeight;
                const x = index * slotWidth + (slotWidth - barWidth) / 2;
                const ratio = (index + 0.5) / count;

                if (mode === "live") {
                    ctx.fillStyle = "#fa5252";
                } else if (mode === "paused") {
                    ctx.fillStyle = "#fab005";
                } else if (mode === "recorded") {
                    const insideTrim = ratio >= trimStartRatio && ratio <= trimEndRatio;
                    ctx.fillStyle = insideTrim
                        ? "#228be6"
                        : isDark
                          ? "rgba(255,255,255,0.22)"
                          : "rgba(0,0,0,0.18)";
                } else {
                    ctx.fillStyle = isDark ? "rgba(255,255,255,0.16)" : "rgba(0,0,0,0.14)";
                }

                ctx.fillRect(x, midY - barHalfHeight, barWidth, barHalfHeight * 2);
            }
        }

        // Playhead indicator
        if (mode === "recorded" && typeof playheadRatio === "number" && playheadRatio >= 0) {
            const px = Math.max(0, Math.min(1, playheadRatio)) * width;
            ctx.strokeStyle = isDark ? "#ffffff" : "#1a1b1e";
            ctx.lineWidth = 2;
            ctx.beginPath();
            ctx.moveTo(px, 0);
            ctx.lineTo(px, h);
            ctx.stroke();
        }
    }, [bars, mode, trimStartRatio, trimEndRatio, playheadRatio, height, colorScheme]);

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
                aria-label="Audio waveform visualization"
                style={{
                    width: "100%",
                    height: `${height}px`,
                    display: "block",
                }}
            />
        </Box>
    );
}

export default WaveformCanvas;
