/** Formats a byte count for compact file-size labels. */
export function formatFileSize(bytes: number): string {
    if (bytes < 1024) {
        return `${bytes} B`;
    }
    if (bytes < 1024 ** 2) {
        return `${(bytes / 1024).toFixed(0)} KB`;
    }
    return `${(bytes / 1024 ** 2).toFixed(1)} MB`;
}
