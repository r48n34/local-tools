export type SubtitleFormat = "srt" | "vtt" | "ass" | "txt";

export interface SubtitleCue {
    id: string;
    startMs: number;
    endMs: number;
    text: string;
}

export type SubtitleIssueKind = "invalid-range" | "overlap" | "long-line" | "fast-cps";

export interface SubtitleIssue {
    cueId: string;
    cueIndex: number;
    kind: SubtitleIssueKind;
    message: string;
}

export interface EmbeddedSubtitleTrack {
    streamIndex: number;
    language: string | null;
    codec: string;
    label: string;
}

export type SubtitleMuxContainer = "mkv" | "mp4";

export type SubtitleFfmpegPhase = "loading" | "probing" | "processing" | "finishing";

export interface SubtitleFfmpegCallbacks {
    onPhase: (phase: SubtitleFfmpegPhase) => void;
    onProgress: (percent: number) => void;
    onDetail?: (detail: string) => void;
}
