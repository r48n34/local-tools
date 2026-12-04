export type AudioFormatId = "mp3" | "m4a" | "wav" | "ogg" | "flac";

export interface AudioQualityOption {
    value: string;
    label: string;
}

export interface AudioFormat {
    id: AudioFormatId;
    label: string;
    extension: string;
    mimeType: string;
    qualityLabel: string;
    qualities: AudioQualityOption[];
    defaultQuality: string;
}

export type AudioExtractPhase = "loading" | "preparing" | "converting";

export interface AudioCommandOptions {
    formatId: AudioFormatId;
    quality: string;
    inputPath: string;
    outputPath: string;
}

export interface AudioTrimCommandOptions extends AudioCommandOptions {
    start: number;
    end: number;
}

export interface AudioExtractionSuccess {
    status: "done";
    sourceName: string;
    fileName: string;
    blob: Blob;
    duration: number;
    mimeType: string;
    formatId: AudioFormatId;
    quality: string;
}

export interface AudioTrimSelection {
    start: number;
    end: number;
    blob: Blob;
    fileName: string;
}

export type AudioTrimPhase = "loading" | "trimming";

export interface AudioExtractionFailure {
    status: "error";
    sourceName: string;
    message: string;
}

export type AudioExtractionResult = AudioExtractionSuccess | AudioExtractionFailure;

export interface AudioExtractCallbacks {
    onPhase: (phase: AudioExtractPhase) => void;
    onFileStart: (index: number) => void;
    onProgress: (progress: number) => void;
    onFileResult: (index: number, result: AudioExtractionResult) => void;
}

export type AudioFileStatus = "queued" | "converting" | "done" | "error";

export interface AudioFileItem {
    id: string;
    file: File;
    status: AudioFileStatus;
    result?: AudioExtractionSuccess;
    error?: string;
}
