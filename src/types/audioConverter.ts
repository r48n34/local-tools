export type AudioConverterFormatId = "mp3" | "m4a" | "opus" | "ogg" | "wav" | "flac";

export type AudioConverterSampleRate = "source" | 48000 | 44100 | 32000 | 22050;

export type AudioConverterChannels = "source" | "stereo" | "mono";

export interface AudioConverterQualityOption {
    value: string;
    label: string;
}

export interface AudioConverterFormat {
    id: AudioConverterFormatId;
    label: string;
    shortLabel: string;
    extension: string;
    mimeType: string;
    qualityLabel: string;
    qualities: AudioConverterQualityOption[];
    defaultQuality: string;
}

export interface AudioConverterSettings {
    formatId: AudioConverterFormatId;
    quality: string;
    sampleRate: AudioConverterSampleRate;
    channels: AudioConverterChannels;
    stripMetadata: boolean;
}

export interface AudioConverterItem {
    id: string;
    file: File;
    name: string;
    size: number;
}

export type AudioConvertPhase = "loading" | "converting" | "finishing";

export interface AudioConvertCallbacks {
    onPhase: (phase: AudioConvertPhase) => void;
    onProgress: (percent: number) => void;
    onDetail?: (detail: string) => void;
}

export interface AudioConvertedItemResult {
    id: string;
    sourceName: string;
    originalSize: number;
    fileName: string;
    mimeType: string;
    blob: Blob;
    duration: number | null;
}

export interface AudioConvertCommandOptions {
    inputPath: string;
    outputPath: string;
    settings: AudioConverterSettings;
}
