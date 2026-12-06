import type { MediaContainer } from "../types/media.ts";

export const MAX_MEDIA_FILE_SIZE = 2 * 1024 ** 3 - 1;

const CONTAINER_INFO: Record<MediaContainer, { extension: string; mimeType: string }> = {
    mp4: { extension: "mp4", mimeType: "video/mp4" },
    mov: { extension: "mov", mimeType: "video/quicktime" },
    mkv: { extension: "mkv", mimeType: "video/x-matroska" },
    webm: { extension: "webm", mimeType: "video/webm" },
};

const INVALID_FILE_NAME_CHARACTERS = /[<>:"/\\|?*\p{Cc}]/gu;

export function sourceExtension(fileName: string): string {
    return fileName.match(/\.[a-zA-Z0-9]+$/)?.[0].toLowerCase() || ".media";
}

export function safeBaseName(fileName: string): string {
    const base = fileName.replace(/\.[^/.]+$/, "").trim();
    const safe = base.replace(INVALID_FILE_NAME_CHARACTERS, "_").replace(/[. ]+$/g, "");
    return safe || "video";
}

export function replaceExtension(fileName: string, extension: string): string {
    return `${safeBaseName(fileName)}.${extension.replace(/^\./, "")}`;
}

export function sourceContainer(fileName: string): MediaContainer | null {
    switch (sourceExtension(fileName)) {
        case ".mp4":
        case ".m4v":
            return "mp4";
        case ".mov":
            return "mov";
        case ".webm":
            return "webm";
        case ".mkv":
            return "mkv";
        default:
            return null;
    }
}

export function containerOutput(container: MediaContainer): {
    extension: string;
    mimeType: string;
} {
    return CONTAINER_INFO[container];
}

export function resolveContainerOutput(
    container: "source" | MediaContainer,
    sourceName: string,
): { extension: string; mimeType: string } {
    if (container === "source") {
        return containerOutput(sourceContainer(sourceName) ?? "mkv");
    }
    return containerOutput(container);
}
