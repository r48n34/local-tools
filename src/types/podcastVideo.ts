export type VideoAspectPreset = "16:9" | "9:16" | "1:1";

export type VisualizerStyle = "none" | "waveform" | "bars";

export type BackgroundStyle = "blur-cover" | "gradient" | "solid";

export interface AspectDimensions {
    id: VideoAspectPreset;
    label: string;
    width: number;
    height: number;
}

export interface PodcastLayoutRect {
    x: number;
    y: number;
    width: number;
    height: number;
}

export interface PodcastLayout {
    cover: PodcastLayoutRect;
    titleY: number;
    subtitleY: number;
    visualizer: PodcastLayoutRect;
}

export interface PodcastVideoSettings {
    aspect: VideoAspectPreset;
    backgroundStyle: BackgroundStyle;
    backgroundColor: string;
    backgroundSecondaryColor: string;
    textColor: string;
    accentColor: string;
    title: string;
    subtitle: string;
    visualizer: VisualizerStyle;
    trimStart: number | null;
    trimEnd: number | null;
}

export type PodcastVideoPhase = "loading" | "probing" | "rendering" | "finishing";

export interface PodcastVideoCallbacks {
    onPhase: (phase: PodcastVideoPhase) => void;
    onProgress: (percent: number) => void;
    onDetail?: (detail: string) => void;
}

export interface PodcastVideoResult {
    blob: Blob;
    fileName: string;
    mimeType: string;
    duration: number | null;
}
