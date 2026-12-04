import type { MediaContainer, MediaInfo } from "../types/media.ts";
import type {
    CompressContainer,
    CompressMode,
    CompressQuality,
    CompressSettings,
    CompressSpeed,
} from "../types/videoCompress.ts";
import { safeBaseName, sourceContainer } from "./mediaFiles.ts";
import { canCopyToContainer } from "./mediaProbe.ts";

export const HEIGHT_OPTIONS = [
    { value: 0, label: "Keep source resolution" },
    { value: 1080, label: "1080p" },
    { value: 720, label: "720p — recommended" },
    { value: 480, label: "480p" },
    { value: 360, label: "360p" },
];

export const QUALITY_PRESETS: Record<
    CompressQuality,
    { label: string; h264Crf: number; vp9Crf: number }
> = {
    high: { label: "High quality", h264Crf: 20, vp9Crf: 28 },
    balanced: { label: "Balanced", h264Crf: 24, vp9Crf: 32 },
    small: { label: "Small file", h264Crf: 28, vp9Crf: 36 },
};

export const SPEED_PRESETS: Record<
    CompressSpeed,
    { label: string; h264Preset: string; vp9Deadline: string; vp9CpuUsed: number }
> = {
    fast: { label: "Fast", h264Preset: "ultrafast", vp9Deadline: "realtime", vp9CpuUsed: 8 },
    balanced: {
        label: "Balanced",
        h264Preset: "veryfast",
        vp9Deadline: "good",
        vp9CpuUsed: 5,
    },
};

function decimal(value: number): string {
    return Number(value.toFixed(3)).toString();
}

export function resolveCompressContainer(
    container: CompressContainer,
    sourceName: string,
    mode: CompressMode,
): MediaContainer {
    if (container !== "source") {
        return container;
    }
    const detected = sourceContainer(sourceName);
    if (detected) {
        return detected;
    }
    return mode === "copy" ? "mkv" : "mp4";
}

export function getCompressedName(sourceName: string, extension: string): string {
    return `${safeBaseName(sourceName)}-compressed.${extension.replace(/^\./, "")}`;
}

export function validateCompressSettings(
    settings: CompressSettings,
    info: MediaInfo,
    target: MediaContainer,
): void {
    if (!info.video) {
        throw new Error("This file has no video stream to compress.");
    }
    if (!HEIGHT_OPTIONS.some((option) => option.value === settings.height)) {
        throw new Error("Choose a supported output resolution.");
    }

    if (settings.trim) {
        if (
            !Number.isFinite(settings.trim.start) ||
            !Number.isFinite(settings.trim.end) ||
            settings.trim.start < 0 ||
            settings.trim.end - settings.trim.start < 0.1
        ) {
            throw new Error("Choose a trim range of at least 0.1 seconds.");
        }
        if (info.duration !== null && settings.trim.end > info.duration + 0.05) {
            throw new Error("The trim range is outside the video.");
        }
    }

    if (settings.mode === "copy") {
        const compatibility = canCopyToContainer(info, target);
        if (!compatibility.ok) {
            throw new Error(
                compatibility.reason ??
                    `This video cannot be copied into ${target.toUpperCase()}.`,
            );
        }
    }
}

export function getCompressWarnings(
    settings: CompressSettings,
    info: MediaInfo,
    target: MediaContainer,
): string[] {
    const warnings: string[] = [];

    if (target === "webm" && settings.mode === "reencode") {
        warnings.push(
            "VP9 encoding runs on a single browser thread. For anything beyond a short clip, expect several minutes and keep this tab open.",
        );
    }

    if (info.duration !== null && info.duration > 600) {
        warnings.push(
            "This video is longer than 10 minutes. Re-encoding in the browser can take a long time.",
        );
    }

    if (settings.mode === "copy") {
        const compatibility = canCopyToContainer(info, target);
        if (!compatibility.ok && compatibility.reason) {
            warnings.push(compatibility.reason);
        }
    } else {
        const sourceHeight = info.video?.height ?? null;
        if (
            settings.height > 0 &&
            sourceHeight !== null &&
            sourceHeight <= settings.height
        ) {
            warnings.push(
                `The source is already ${sourceHeight}p or smaller, so the resolution will stay unchanged.`,
            );
        }
    }

    return warnings;
}

export interface CompressCommandOptions {
    settings: CompressSettings;
    info: MediaInfo;
    target: MediaContainer;
    extension: string;
    inputPath: string;
    outputPath: string;
}

export function buildCompressCommand(options: CompressCommandOptions): string[] {
    const { settings, info, target, extension, inputPath, outputPath } = options;
    if (!inputPath || !outputPath) {
        throw new Error("Input and output paths are required");
    }
    if (!info.video) {
        throw new Error("This file has no video stream to compress.");
    }

    const args: string[] = [];
    if (settings.trim) {
        const length = settings.trim.end - settings.trim.start;
        if (!Number.isFinite(length) || length < 0.1) {
            throw new Error("Choose a trim range of at least 0.1 seconds.");
        }
        args.push("-ss", decimal(settings.trim.start), "-i", inputPath, "-t", decimal(length));
    } else {
        args.push("-i", inputPath);
    }

    args.push("-map", "0:v:0", "-map", "0:a?");

    const isQuickTime = extension === "mp4" || extension === "mov";

    if (settings.mode === "copy") {
        const compatibility = canCopyToContainer(info, target);
        if (!compatibility.ok) {
            throw new Error(
                compatibility.reason ??
                    `This video cannot be copied into ${target.toUpperCase()}.`,
            );
        }

        args.push("-c", "copy", "-map_metadata", "-1", "-map_chapters", "-1");
        if (settings.audio === "mute") {
            args.push("-an");
        }
        if (isQuickTime) {
            args.push("-movflags", "+faststart");
        }
        args.push(outputPath);
        return args;
    }

    if (
        settings.height > 0 &&
        info.video.height !== null &&
        info.video.height > settings.height
    ) {
        args.push("-vf", `scale=-2:${settings.height}`);
    }

    const quality = QUALITY_PRESETS[settings.quality];
    const speed = SPEED_PRESETS[settings.speed];

    if (target === "webm") {
        args.push(
            "-c:v",
            "libvpx-vp9",
            "-crf",
            String(quality.vp9Crf),
            "-b:v",
            "0",
            "-deadline",
            speed.vp9Deadline,
            "-cpu-used",
            String(speed.vp9CpuUsed),
        );
        if (settings.audio === "mute") {
            args.push("-an");
        } else {
            args.push("-c:a", "libopus", "-b:a", "96k");
        }
    } else {
        args.push(
            "-c:v",
            "libx264",
            "-preset",
            speed.h264Preset,
            "-crf",
            String(quality.h264Crf),
            "-pix_fmt",
            "yuv420p",
        );
        if (settings.audio === "mute") {
            args.push("-an");
        } else {
            args.push("-c:a", "aac", "-b:a", "128k");
        }
    }

    args.push("-map_metadata", "-1", "-map_chapters", "-1");
    if (isQuickTime) {
        args.push("-movflags", "+faststart");
    }
    args.push(outputPath);
    return args;
}
