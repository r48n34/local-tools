import type { ZipFileEntry } from "../types/imageConvert";

/** Anchors must be in the document for Safari to start the download. */
function triggerDownload(url: string, fileName: string): void {
    const link = document.createElement("a");
    link.href = url;
    link.download = fileName;
    link.rel = "noopener";
    document.body.append(link);
    link.click();
    link.remove();
}

export function toDownloadFile(url: string, fileName: string = crypto.randomUUID()): void {
    if (typeof window === "undefined") {
        return;
    }
    triggerDownload(url, fileName);
}

export function downloadBlob(blob: Blob, fileName: string): void {
    if (typeof window === "undefined") {
        return;
    }

    const url = URL.createObjectURL(blob);
    triggerDownload(url, fileName);
    // Keep the URL alive until the browser has picked the blob up.
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function defaultZipName(prefix = "local-tools-images", date = new Date()): string {
    const pad = (value: number) => String(value).padStart(2, "0");
    const stamp = `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}-${pad(
        date.getHours(),
    )}${pad(date.getMinutes())}`;
    return `${prefix}-${stamp}.zip`;
}

/**
 * Zips the converted images and downloads them. JSZip is imported on demand so
 * it stays out of the page bundle until the ZIP button is actually used.
 */
export async function toDownloadFileZip(
    entries: ZipFileEntry[],
    zipName: string = defaultZipName(),
): Promise<void> {
    if (entries.length === 0 || typeof window === "undefined") {
        return;
    }

    const { default: JSZip } = await import("jszip");
    const zip = new JSZip();
    const usedNames = new Set<string>();

    for (const entry of entries) {
        const name = uniqueZipEntryName(entry.name || "image", usedNames);
        // Already compressed formats would only burn CPU, everything else benefits.
        const compression = entry.blob.type === "image/bmp" ? "DEFLATE" : "STORE";
        zip.file(name, entry.blob, { compression });
    }

    const zipBlob = await zip.generateAsync({ type: "blob", streamFiles: true });
    downloadBlob(zipBlob, zipName);
}

function uniqueZipEntryName(name: string, usedNames: Set<string>): string {
    if (!usedNames.has(name)) {
        usedNames.add(name);
        return name;
    }

    const dot = name.lastIndexOf(".");
    const base = dot > 0 ? name.slice(0, dot) : name;
    const extension = dot > 0 ? name.slice(dot) : "";

    let counter = 2;
    let candidate = `${base} (${counter})${extension}`;
    while (usedNames.has(candidate)) {
        counter += 1;
        candidate = `${base} (${counter})${extension}`;
    }

    usedNames.add(candidate);
    return candidate;
}
