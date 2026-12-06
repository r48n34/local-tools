import type {
    PipCorner,
    PipRect,
    PipShape,
    PipSize,
    VideoQualityPreset,
} from "../types/screenRecorder.ts";

const VIDEO_MIME_CANDIDATES = [
    "video/webm;codecs=vp9,opus",
    "video/webm;codecs=vp8,opus",
    "video/webm;codecs=h264,opus",
    "video/webm",
    "video/mp4;codecs=avc1.42E01E,mp4a.40.2",
    "video/mp4",
] as const;

export const VIDEO_BITRATE_PRESETS: Record<
    VideoQualityPreset,
    { label: string; videoBitsPerSecond: number; audioBitsPerSecond: number }
> = {
    standard: {
        label: "Standard (2.5 Mbps)",
        videoBitsPerSecond: 2_500_000,
        audioBitsPerSecond: 128_000,
    },
    high: {
        label: "High (5 Mbps — recommended)",
        videoBitsPerSecond: 5_000_000,
        audioBitsPerSecond: 128_000,
    },
    ultra: {
        label: "Ultra (8 Mbps)",
        videoBitsPerSecond: 8_000_000,
        audioBitsPerSecond: 192_000,
    },
};

const PIP_WIDTH_RATIO: Record<PipSize, number> = {
    small: 0.16,
    medium: 0.22,
    large: 0.28,
};

function decimal(value: number): string {
    return Number(value.toFixed(3)).toString();
}

export function pickSupportedVideoMimeType(
    isTypeSupported?: (mimeType: string) => boolean,
): string {
    if (!isTypeSupported) {
        return "";
    }
    for (const candidate of VIDEO_MIME_CANDIDATES) {
        try {
            if (isTypeSupported(candidate)) {
                return candidate;
            }
        } catch {
            // Ignore unsupported codec query throws.
        }
    }
    return "";
}

export function videoExtensionFromMime(mimeType: string): string {
    const lower = mimeType.toLowerCase();
    if (lower.includes("mp4")) {
        return "mp4";
    }
    return "webm";
}

export function computePipRect(
    canvasWidth: number,
    canvasHeight: number,
    camWidth: number,
    camHeight: number,
    corner: PipCorner,
    size: PipSize,
    shape: PipShape,
): PipRect {
    const safeCanvasW = Math.max(1, canvasWidth);
    const safeCanvasH = Math.max(1, canvasHeight);
    const margin = Math.round(Math.min(safeCanvasW, safeCanvasH) * 0.025);
    const targetWidth = Math.round(safeCanvasW * PIP_WIDTH_RATIO[size]);

    let width = targetWidth;
    let height: number;

    if (shape === "circle") {
        const side = Math.min(targetWidth, Math.round(safeCanvasH * 0.35));
        width = side;
        height = side;
    } else {
        const aspect = camWidth > 0 && camHeight > 0 ? camWidth / camHeight : 16 / 9;
        height = Math.round(targetWidth / aspect);
        const maxH = Math.round(safeCanvasH * 0.38);
        if (height > maxH) {
            height = maxH;
            width = Math.round(height * aspect);
        }
    }

    const x = corner.endsWith("right") ? Math.max(0, safeCanvasW - width - margin) : margin;
    const y = corner.startsWith("bottom") ? Math.max(0, safeCanvasH - height - margin) : margin;
    const radius = shape === "circle" ? Math.floor(Math.min(width, height) / 2) : 14;

    return { x, y, width, height, radius };
}

export function buildScreenRecordingFileName(extension: string, date = new Date()): string {
    const pad = (value: number) => String(value).padStart(2, "0");
    const stamp = `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}-${pad(
        date.getHours(),
    )}${pad(date.getMinutes())}${pad(date.getSeconds())}`;
    const safeExt = extension.replace(/^\./, "").trim() || "webm";
    return `screen-recording-${stamp}.${safeExt}`;
}

export interface Mp4ConvertCommandOptions {
    inputPath: string;
    outputPath: string;
    trimStart?: number;
    trimEnd?: number;
}

export function buildScreenMp4Command(options: Mp4ConvertCommandOptions): string[] {
    const { inputPath, outputPath, trimStart, trimEnd } = options;
    if (!inputPath || !outputPath) {
        throw new Error("Input and output paths are required");
    }

    const args: string[] = [];
    const hasTrim =
        typeof trimStart === "number" &&
        typeof trimEnd === "number" &&
        Number.isFinite(trimStart) &&
        Number.isFinite(trimEnd) &&
        trimEnd - trimStart >= 0.1;

    if (hasTrim) {
        args.push(
            "-ss",
            decimal(Math.max(0, trimStart)),
            "-i",
            inputPath,
            "-t",
            decimal(trimEnd - Math.max(0, trimStart)),
        );
    } else {
        args.push("-i", inputPath);
    }

    // Ensure even dimensions for yuv420p H.264 compatibility.
    args.push(
        "-vf",
        "scale=trunc(iw/2)*2:trunc(ih/2)*2",
        "-c:v",
        "libx264",
        "-preset",
        "veryfast",
        "-crf",
        "22",
        "-pix_fmt",
        "yuv420p",
        "-c:a",
        "aac",
        "-b:a",
        "128k",
        "-movflags",
        "+faststart",
        outputPath,
    );

    return args;
}

export function hasScreenCaptureSupport(): boolean {
    if (typeof navigator === "undefined" || !navigator.mediaDevices) {
        return false;
    }
    return typeof navigator.mediaDevices.getDisplayMedia === "function";
}

export function hasWebcamSupport(): boolean {
    if (typeof navigator === "undefined" || !navigator.mediaDevices) {
        return false;
    }
    return typeof navigator.mediaDevices.getUserMedia === "function";
}
