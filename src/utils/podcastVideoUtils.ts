import type {
    AspectDimensions,
    PodcastLayout,
    PodcastVideoSettings,
    VideoAspectPreset,
} from "../types/podcastVideo.ts";

const INVALID_FILE_NAME_CHARACTERS = /[<>:"/\\|?*\p{Cc}]/gu;

export const ASPECT_PRESETS: Record<VideoAspectPreset, AspectDimensions> = {
    "16:9": { id: "16:9", label: "16:9 Landscape (1280×720 — YouTube)", width: 1280, height: 720 },
    "9:16": {
        id: "9:16",
        label: "9:16 Vertical (720×1280 — Shorts / Reels)",
        width: 720,
        height: 1280,
    },
    "1:1": {
        id: "1:1",
        label: "1:1 Square (1080×1080 — Social feed)",
        width: 1080,
        height: 1080,
    },
};

export const DEFAULT_PODCAST_SETTINGS: PodcastVideoSettings = {
    aspect: "16:9",
    backgroundStyle: "gradient",
    backgroundColor: "#141b2d",
    backgroundSecondaryColor: "#2b1e4a",
    textColor: "#ffffff",
    accentColor: "#38d9a9",
    title: "",
    subtitle: "",
    visualizer: "waveform",
    trimStart: null,
    trimEnd: null,
};

function decimal(value: number): string {
    return Number(value.toFixed(3)).toString();
}

function even(value: number): number {
    const rounded = Math.max(2, Math.round(value));
    return rounded % 2 === 0 ? rounded : rounded - 1;
}

/** Normalizes a CSS hex color (#rrggbb or #rgb) into FFmpeg's `0xRRGGBB` format. */
export function normalizeFfmpegHexColor(color: string, fallback = "0x38d9a9"): string {
    const trimmed = color.trim().replace(/^#|^0x/i, "");
    if (/^[0-9a-fA-F]{6}$/.test(trimmed)) {
        return `0x${trimmed.toLowerCase()}`;
    }
    if (/^[0-9a-fA-F]{3}$/.test(trimmed)) {
        const expanded = trimmed
            .split("")
            .map((ch) => `${ch}${ch}`)
            .join("");
        return `0x${expanded.toLowerCase()}`;
    }
    return fallback;
}

/**
 * Computes responsive positions for the cover art card, title/subtitle, and
 * visualizer overlay across 16:9, 9:16, and 1:1 canvases.
 */
export function computePodcastLayout(
    width: number,
    height: number,
    hasCover: boolean,
    hasVisualizer: boolean,
): PodcastLayout {
    const isPortrait = height > width;
    const isSquare = width === height;

    if (isPortrait) {
        const coverSide = even(width * 0.62);
        const coverY = Math.round(height * 0.14);
        const titleY = hasCover ? coverY + coverSide + 64 : Math.round(height * 0.36);
        const subtitleY = titleY + 46;
        const vizW = even(width * 0.84);
        const vizH = even(height * 0.14);
        const vizY = hasVisualizer ? Math.round(height * 0.78) : height;
        return {
            cover: {
                x: Math.round((width - coverSide) / 2),
                y: coverY,
                width: coverSide,
                height: coverSide,
            },
            titleY,
            subtitleY,
            visualizer: { x: Math.round((width - vizW) / 2), y: vizY, width: vizW, height: vizH },
        };
    }

    if (isSquare) {
        const coverSide = even(width * 0.44);
        const coverY = Math.round(height * 0.12);
        const titleY = hasCover ? coverY + coverSide + 62 : Math.round(height * 0.38);
        const subtitleY = titleY + 46;
        const vizW = even(width * 0.82);
        const vizH = even(height * 0.14);
        const vizY = Math.round(height * 0.78);
        return {
            cover: {
                x: Math.round((width - coverSide) / 2),
                y: coverY,
                width: coverSide,
                height: coverSide,
            },
            titleY,
            subtitleY,
            visualizer: { x: Math.round((width - vizW) / 2), y: vizY, width: vizW, height: vizH },
        };
    }

    // 16:9 landscape
    const coverSide = even(height * 0.48);
    const coverY = Math.round(height * (hasVisualizer ? 0.1 : 0.16));
    const titleY = hasCover ? coverY + coverSide + 52 : Math.round(height * 0.38);
    const subtitleY = titleY + 40;
    const vizW = even(width * 0.78);
    const vizH = even(height * 0.17);
    const vizY = Math.round(height * 0.78);

    return {
        cover: {
            x: Math.round((width - coverSide) / 2),
            y: coverY,
            width: coverSide,
            height: coverSide,
        },
        titleY,
        subtitleY,
        visualizer: { x: Math.round((width - vizW) / 2), y: vizY, width: vizW, height: vizH },
    };
}

export interface PodcastCommandOptions {
    backgroundPath: string;
    audioPath: string;
    outputPath: string;
    settings: PodcastVideoSettings;
    hasCover: boolean;
    duration?: number;
}

export function buildPodcastVideoCommand(options: PodcastCommandOptions): string[] {
    const { backgroundPath, audioPath, outputPath, settings, hasCover, duration } = options;
    if (!backgroundPath || !audioPath || !outputPath) {
        throw new Error("Background, audio, and output paths are required");
    }

    const hasTrim =
        settings.trimStart !== null &&
        settings.trimEnd !== null &&
        Number.isFinite(settings.trimStart) &&
        Number.isFinite(settings.trimEnd);

    if (hasTrim) {
        if (settings.trimStart! < 0 || settings.trimEnd! - settings.trimStart! < 0.2) {
            throw new Error("Choose a trim range of at least 0.2 seconds.");
        }
    }

    const dims = ASPECT_PRESETS[settings.aspect];
    const audioInputArgs: string[] = [];
    if (hasTrim) {
        audioInputArgs.push(
            "-ss",
            decimal(settings.trimStart!),
            "-t",
            decimal(settings.trimEnd! - settings.trimStart!),
        );
    }
    audioInputArgs.push("-i", audioPath);

    if (settings.visualizer === "none") {
        const staticDuration = hasTrim
            ? settings.trimEnd! - settings.trimStart!
            : typeof duration === "number" && Number.isFinite(duration) && duration > 0
              ? duration
              : null;
        return [
            "-loop",
            "1",
            "-framerate",
            "2",
            "-i",
            backgroundPath,
            ...audioInputArgs,
            "-map",
            "0:v:0",
            "-map",
            "1:a:0",
            "-c:v",
            "libx264",
            "-tune",
            "stillimage",
            "-preset",
            "ultrafast",
            "-crf",
            "23",
            "-pix_fmt",
            "yuv420p",
            "-c:a",
            "aac",
            "-b:a",
            "192k",
            ...(staticDuration !== null ? ["-t", decimal(staticDuration)] : []),
            "-shortest",
            "-movflags",
            "+faststart",
            outputPath,
        ];
    }

    const layout = computePodcastLayout(dims.width, dims.height, hasCover, true);
    const viz = layout.visualizer;
    const hexColor = normalizeFfmpegHexColor(settings.accentColor);

    const vizFilter =
        settings.visualizer === "waveform"
            ? `[1:a]showwaves=s=${viz.width}x${viz.height}:mode=cline:rate=25:colors=${hexColor},format=rgba[viz]`
            : `[1:a]aformat=channel_layouts=mono,showfreqs=s=${viz.width}x${viz.height}:mode=bar:fscale=log:ascale=sqrt:colors=${hexColor},format=rgba,colorkey=0x000000:0.08:0.1[viz]`;

    const filterComplex = `${vizFilter};[0:v][viz]overlay=x=${viz.x}:y=${viz.y}:shortest=1,format=yuv420p[vout]`;

    return [
        "-loop",
        "1",
        "-framerate",
        "25",
        "-i",
        backgroundPath,
        ...audioInputArgs,
        "-filter_complex",
        filterComplex,
        "-map",
        "[vout]",
        "-map",
        "1:a:0",
        "-c:v",
        "libx264",
        "-preset",
        "ultrafast",
        "-crf",
        "23",
        "-r",
        "25",
        "-pix_fmt",
        "yuv420p",
        "-c:a",
        "aac",
        "-b:a",
        "192k",
        "-shortest",
        "-movflags",
        "+faststart",
        outputPath,
    ];
}

export function getPodcastVideoFileName(audioName: string, aspect: VideoAspectPreset): string {
    const stem = audioName.replace(/\.[^/.]+$/, "").trim();
    const safe = stem.replace(INVALID_FILE_NAME_CHARACTERS, "_").replace(/[. ]+$/g, "");
    const aspectTag = aspect.replace(":", "x");
    return `${safe || "podcast"}-${aspectTag}.mp4`;
}
