export type MetadataFormat = "jpeg" | "png" | "webp" | "gif" | "unknown";

export type CleanableFormat = "jpeg" | "png" | "webp";

export type MetadataGroup = "camera" | "dates" | "location" | "software" | "text" | "other";

export interface MetadataField {
    group: MetadataGroup;
    label: string;
    value: string;
}

export interface ImageMetadataReport {
    format: MetadataFormat;
    width: number | null;
    height: number | null;
    fields: MetadataField[];
    hasExif: boolean;
    hasXmp: boolean;
    hasGps: boolean;
    hasIcc: boolean;
    hasText: boolean;
    hasComment: boolean;
    hasIptc: boolean;
    animated: boolean;
    /** True when the file was longer than the inspected prefix or a block was malformed. */
    truncated: boolean;
    /** Size of the inspected file, not only the prefix. */
    byteLength: number;
}

export interface StrippedImage {
    blob: Blob;
    fileName: string;
    format: CleanableFormat;
    width: number;
    height: number;
    size: number;
    sourceSize: number;
}

export type MetadataItemStatus = "analyzing" | "ready" | "cleaning" | "cleaned" | "error";

export interface MetadataItem {
    id: string;
    file: File;
    status: MetadataItemStatus;
    report?: ImageMetadataReport;
    stripped?: StrippedImage;
    error?: string;
}
