import { Box } from "@mantine/core";
import { useEffect, useRef } from "react";
import type { PodcastVideoSettings } from "../../../types/podcastVideo";
import {
    ASPECT_PRESETS,
    computePodcastLayout,
    DEFAULT_PODCAST_SETTINGS,
} from "../../../utils/podcastVideoUtils";

const HEX_COLOR_RE = /^#(?:[0-9a-f]{3}|[0-9a-f]{4}|[0-9a-f]{6}|[0-9a-f]{8})$/i;

function safeCanvasColor(color: string, fallback: string): string {
    const trimmed = color.trim();
    if (!trimmed) {
        return fallback;
    }
    if (HEX_COLOR_RE.test(trimmed)) {
        return trimmed;
    }
    if (typeof CSS !== "undefined" && typeof CSS.supports === "function") {
        return CSS.supports("color", trimmed) ? trimmed : fallback;
    }
    return fallback;
}

interface PodcastPreviewCanvasProps {
    settings: PodcastVideoSettings;
    coverImage: HTMLImageElement | null;
    /** When true, draws a simulated waveform/bars preview on top for WYSIWYG editing. */
    showSimulatedVisualizer?: boolean;
}

function drawRoundedRect(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    w: number,
    h: number,
    r: number,
) {
    const radius = Math.min(r, w / 2, h / 2);
    ctx.beginPath();
    ctx.moveTo(x + radius, y);
    ctx.arcTo(x + w, y, x + w, y + h, radius);
    ctx.arcTo(x + w, y + h, x, y + h, radius);
    ctx.arcTo(x, y + h, x, y, radius);
    ctx.arcTo(x, y, x + w, y, radius);
    ctx.closePath();
}

export function drawPodcastFrame(
    ctx: CanvasRenderingContext2D,
    settings: PodcastVideoSettings,
    coverImage: HTMLImageElement | null,
    includeSimulatedVisualizer: boolean,
) {
    const { width, height } = ASPECT_PRESETS[settings.aspect];
    const hasCover = coverImage !== null;
    const layout = computePodcastLayout(width, height, hasCover, settings.visualizer !== "none");

    ctx.clearRect(0, 0, width, height);

    // 1. Background
    if (settings.backgroundStyle === "blur-cover" && coverImage) {
        ctx.save();
        const coverRatio = Math.max(width / coverImage.width, height / coverImage.height);
        const drawW = coverImage.width * coverRatio * 1.08;
        const drawH = coverImage.height * coverRatio * 1.08;
        ctx.filter = "blur(28px) brightness(0.45)";
        ctx.drawImage(coverImage, (width - drawW) / 2, (height - drawH) / 2, drawW, drawH);
        ctx.restore();
    } else if (settings.backgroundStyle === "gradient") {
        const grad = ctx.createLinearGradient(0, 0, width, height);
        grad.addColorStop(
            0,
            safeCanvasColor(settings.backgroundColor, DEFAULT_PODCAST_SETTINGS.backgroundColor),
        );
        grad.addColorStop(
            1,
            safeCanvasColor(
                settings.backgroundSecondaryColor,
                DEFAULT_PODCAST_SETTINGS.backgroundSecondaryColor,
            ),
        );
        ctx.fillStyle = grad;
        ctx.fillRect(0, 0, width, height);
    } else {
        ctx.fillStyle = safeCanvasColor(
            settings.backgroundColor,
            DEFAULT_PODCAST_SETTINGS.backgroundColor,
        );
        ctx.fillRect(0, 0, width, height);
    }

    // 2. Cover artwork card
    if (coverImage) {
        const { x, y, width: cw, height: ch } = layout.cover;
        ctx.save();
        ctx.shadowColor = "rgba(0,0,0,0.45)";
        ctx.shadowBlur = 32;
        ctx.shadowOffsetY = 12;
        drawRoundedRect(ctx, x, y, cw, ch, 24);
        ctx.fillStyle = "rgba(0,0,0,0.35)";
        ctx.fill();
        ctx.restore();

        ctx.save();
        drawRoundedRect(ctx, x, y, cw, ch, 24);
        ctx.clip();
        const scale = Math.max(cw / coverImage.width, ch / coverImage.height);
        const dw = coverImage.width * scale;
        const dh = coverImage.height * scale;
        ctx.drawImage(coverImage, x + (cw - dw) / 2, y + (ch - dh) / 2, dw, dh);
        ctx.restore();
    }

    // 3. Title & subtitle text
    const maxTextWidth = width * 0.84;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";

    if (settings.title.trim()) {
        ctx.fillStyle = settings.textColor;
        const titleSize = Math.round(Math.min(width, height) * 0.052);
        ctx.font = `700 ${titleSize}px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif`;
        ctx.fillText(settings.title.trim(), width / 2, layout.titleY, maxTextWidth);
    }

    if (settings.subtitle.trim()) {
        ctx.fillStyle = settings.textColor;
        ctx.globalAlpha = 0.78;
        const subSize = Math.round(Math.min(width, height) * 0.032);
        ctx.font = `500 ${subSize}px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif`;
        ctx.fillText(settings.subtitle.trim(), width / 2, layout.subtitleY, maxTextWidth);
        ctx.globalAlpha = 1;
    }

    // 4. Optional simulated visualizer (preview only — FFmpeg renders the real live visualizer)
    if (includeSimulatedVisualizer && settings.visualizer !== "none") {
        const viz = layout.visualizer;
        ctx.save();
        ctx.fillStyle = settings.accentColor;

        if (settings.visualizer === "waveform") {
            const barCount = 64;
            const slot = viz.width / barCount;
            const barW = Math.max(3, slot * 0.55);
            const midY = viz.y + viz.height / 2;
            for (let i = 0; i < barCount; i += 1) {
                const amp = 0.18 + 0.75 * Math.abs(Math.sin(i * 0.38) * Math.cos(i * 0.14));
                const halfH = viz.height * 0.44 * amp;
                ctx.fillRect(viz.x + i * slot + (slot - barW) / 2, midY - halfH, barW, halfH * 2);
            }
        } else {
            const barCount = 36;
            const slot = viz.width / barCount;
            const barW = Math.max(4, slot * 0.65);
            for (let i = 0; i < barCount; i += 1) {
                const amp = 0.15 + 0.8 * Math.abs(Math.sin(i * 0.45 + 0.6));
                const barH = viz.height * 0.85 * amp;
                ctx.fillRect(
                    viz.x + i * slot + (slot - barW) / 2,
                    viz.y + viz.height - barH,
                    barW,
                    barH,
                );
            }
        }
        ctx.restore();
    }
}

export async function renderPodcastBackgroundPng(
    settings: PodcastVideoSettings,
    coverImage: HTMLImageElement | null,
): Promise<File> {
    const { width, height } = ASPECT_PRESETS[settings.aspect];
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d");
    if (!ctx) {
        throw new Error("Canvas 2D context is unavailable.");
    }

    drawPodcastFrame(ctx, settings, coverImage, false);

    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png"));
    if (!blob) {
        throw new Error("Could not export canvas background image.");
    }
    return new File([blob], "podcast-bg.png", { type: "image/png" });
}

function PodcastPreviewCanvas({
    settings,
    coverImage,
    showSimulatedVisualizer = true,
}: PodcastPreviewCanvasProps) {
    const canvasRef = useRef<HTMLCanvasElement | null>(null);
    const dims = ASPECT_PRESETS[settings.aspect];

    useEffect(() => {
        const canvas = canvasRef.current;
        if (!canvas) {
            return;
        }
        const ctx = canvas.getContext("2d");
        if (!ctx) {
            return;
        }
        drawPodcastFrame(ctx, settings, coverImage, showSimulatedVisualizer);
    }, [settings, coverImage, showSimulatedVisualizer]);

    return (
        <Box
            style={{
                borderRadius: "var(--mantine-radius-md)",
                overflow: "hidden",
                border: "1px solid var(--mantine-color-default-border)",
                background: "#0d0f12",
                display: "flex",
                justifyContent: "center",
                alignItems: "center",
                padding: 12,
            }}
        >
            <canvas
                ref={canvasRef}
                width={dims.width}
                height={dims.height}
                aria-label="Podcast video frame preview"
                style={{
                    maxWidth: "100%",
                    maxHeight: 420,
                    width: "auto",
                    height: "auto",
                    borderRadius: 6,
                    display: "block",
                }}
            />
        </Box>
    );
}

export default PodcastPreviewCanvas;
