import type { SubtitleCue, SubtitleFormat, SubtitleIssue } from "../types/subtitleEditor.ts";

const INVALID_FILE_NAME_CHARACTERS = /[<>:"/\\|?*\p{Cc}]/gu;

function stripBomAndNormalize(input: string): string {
    return input.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n");
}

function pad(value: number, width = 2): string {
    return String(Math.floor(Math.max(0, value))).padStart(width, "0");
}

/** Parses HH:MM:SS,mmm / HH:MM:SS.mmm / MM:SS.mmm / H:MM:SS.cc into milliseconds. */
export function parseTimestampMs(raw: string): number | null {
    const cleaned = raw.trim();
    const match = /^(?:(\d+):)?(\d{1,2}):(\d{1,2})(?:[.,](\d{1,3}))?$/.exec(cleaned);
    if (!match) {
        return null;
    }

    const hours = match[1] ? Number(match[1]) : 0;
    const minutes = Number(match[2]);
    const seconds = Number(match[3]);
    let ms = 0;

    if (match[4]) {
        const frac = match[4];
        if (frac.length === 1) {
            ms = Number(frac) * 100;
        } else if (frac.length === 2) {
            // ASS uses centiseconds (0.01s)
            ms = Number(frac) * 10;
        } else {
            ms = Number(frac);
        }
    }

    if (!Number.isFinite(hours) || !Number.isFinite(minutes) || !Number.isFinite(seconds)) {
        return null;
    }

    return Math.round(((hours * 60 + minutes) * 60 + seconds) * 1000 + ms);
}

export function formatSrtTime(ms: number): string {
    const clamped = Math.max(0, Math.round(ms));
    const hours = Math.floor(clamped / 3_600_000);
    const minutes = Math.floor((clamped % 3_600_000) / 60_000);
    const seconds = Math.floor((clamped % 60_000) / 1000);
    const millis = clamped % 1000;
    return `${pad(hours)}:${pad(minutes)}:${pad(seconds)},${pad(millis, 3)}`;
}

export function formatVttTime(ms: number): string {
    return formatSrtTime(ms).replace(",", ".");
}

export function formatAssTime(ms: number): string {
    const clamped = Math.max(0, Math.round(ms));
    const hours = Math.floor(clamped / 3_600_000);
    const minutes = Math.floor((clamped % 3_600_000) / 60_000);
    const seconds = Math.floor((clamped % 60_000) / 1000);
    const centis = Math.floor((clamped % 1000) / 10);
    return `${hours}:${pad(minutes)}:${pad(seconds)}.${pad(centis, 2)}`;
}

export function detectSubtitleFormat(
    content: string,
    fileName = "",
): Exclude<SubtitleFormat, "txt"> {
    const lowerName = fileName.toLowerCase();
    if (lowerName.endsWith(".vtt")) {
        return "vtt";
    }
    if (lowerName.endsWith(".ass") || lowerName.endsWith(".ssa")) {
        return "ass";
    }
    if (lowerName.endsWith(".srt")) {
        return "srt";
    }

    const normalized = stripBomAndNormalize(content).trimStart();
    if (/^WEBVTT\b/i.test(normalized)) {
        return "vtt";
    }
    if (/^\[Script Info\]/im.test(normalized) || /^Dialogue:/im.test(normalized)) {
        return "ass";
    }
    return "srt";
}

function makeCue(startMs: number, endMs: number, text: string, idx: number): SubtitleCue {
    return {
        id: typeof crypto !== "undefined" && crypto.randomUUID ? crypto.randomUUID() : `cue-${idx}`,
        startMs: Math.max(0, Math.round(startMs)),
        endMs: Math.max(0, Math.round(endMs)),
        text: text.trim(),
    };
}

export function parseSrt(input: string): SubtitleCue[] {
    const text = stripBomAndNormalize(input).trim();
    if (!text) {
        return [];
    }

    const blocks = text.split(/\n[ \t]*\n+/);
    const cues: SubtitleCue[] = [];

    for (const block of blocks) {
        const lines = block.split("\n").map((line) => line.trimEnd());
        const timeIdx = lines.findIndex((line) => line.includes("-->"));
        if (timeIdx === -1) {
            continue;
        }

        const timeLine = lines[timeIdx];
        const parts = timeLine.split("-->");
        if (parts.length < 2) {
            continue;
        }
        const startMs = parseTimestampMs(parts[0]);
        const endToken = parts[1].trim().split(/\s+/)[0] ?? "";
        const endMs = parseTimestampMs(endToken);
        if (startMs === null || endMs === null) {
            continue;
        }

        const body = lines
            .slice(timeIdx + 1)
            .join("\n")
            .trim();
        cues.push(makeCue(startMs, endMs, body, cues.length));
    }

    return cues;
}

export function parseVtt(input: string): SubtitleCue[] {
    const text = stripBomAndNormalize(input).trim();
    if (!text) {
        return [];
    }

    const blocks = text.split(/\n[ \t]*\n+/);
    const cues: SubtitleCue[] = [];

    for (const block of blocks) {
        const trimmed = block.trim();
        if (
            !trimmed ||
            /^WEBVTT\b/i.test(trimmed) ||
            /^NOTE\b/i.test(trimmed) ||
            /^STYLE\b/i.test(trimmed) ||
            /^REGION\b/i.test(trimmed)
        ) {
            continue;
        }

        const lines = trimmed.split("\n");
        const timeIdx = lines.findIndex((line) => line.includes("-->"));
        if (timeIdx === -1) {
            continue;
        }

        const parts = lines[timeIdx].split("-->");
        if (parts.length < 2) {
            continue;
        }
        const startMs = parseTimestampMs(parts[0]);
        const endToken = parts[1].trim().split(/\s+/)[0] ?? "";
        const endMs = parseTimestampMs(endToken);
        if (startMs === null || endMs === null) {
            continue;
        }

        const body = lines
            .slice(timeIdx + 1)
            .join("\n")
            .replace(/<\/?[^>]+>/g, "")
            .trim();
        cues.push(makeCue(startMs, endMs, body, cues.length));
    }

    return cues;
}

export function parseAss(input: string): SubtitleCue[] {
    const lines = stripBomAndNormalize(input).split("\n");
    const cues: SubtitleCue[] = [];

    let startIdx = 1;
    let endIdx = 2;
    let textIdx = 9;

    for (const rawLine of lines) {
        const line = rawLine.trim();
        if (/^Format:/i.test(line)) {
            const cols = line
                .slice("Format:".length)
                .split(",")
                .map((col) => col.trim().toLowerCase());
            const s = cols.indexOf("start");
            const e = cols.indexOf("end");
            const t = cols.indexOf("text");
            if (s !== -1 && e !== -1 && t !== -1) {
                startIdx = s;
                endIdx = e;
                textIdx = t;
            }
            continue;
        }

        if (!/^Dialogue:/i.test(line)) {
            continue;
        }

        const payload = line.slice("Dialogue:".length).trimStart();
        const fields: string[] = [];
        let cursor = 0;
        for (let i = 0; i < textIdx; i += 1) {
            const comma = payload.indexOf(",", cursor);
            if (comma === -1) {
                break;
            }
            fields.push(payload.slice(cursor, comma).trim());
            cursor = comma + 1;
        }
        fields.push(payload.slice(cursor));

        if (fields.length <= Math.max(startIdx, endIdx, textIdx)) {
            continue;
        }

        const startMs = parseTimestampMs(fields[startIdx]);
        const endMs = parseTimestampMs(fields[endIdx]);
        if (startMs === null || endMs === null) {
            continue;
        }

        const cleanText = fields[textIdx]
            .replace(/\{[^}]*\}/g, "")
            .replace(/\\N|\\n/g, "\n")
            .replace(/\\h/g, " ")
            .trim();
        cues.push(makeCue(startMs, endMs, cleanText, cues.length));
    }

    return cues;
}

export function parseSubtitles(
    content: string,
    format?: Exclude<SubtitleFormat, "txt">,
    fileName = "",
): { format: Exclude<SubtitleFormat, "txt">; cues: SubtitleCue[] } {
    const detected = format ?? detectSubtitleFormat(content, fileName);
    switch (detected) {
        case "vtt":
            return { format: "vtt", cues: parseVtt(content) };
        case "ass":
            return { format: "ass", cues: parseAss(content) };
        default:
            return { format: "srt", cues: parseSrt(content) };
    }
}

function sanitizeSubtitleBlockText(text: string): string {
    return stripBomAndNormalize(text).replace(/\n[ \t]*\n+/g, "\n");
}

export function serializeSrt(cues: readonly SubtitleCue[]): string {
    return cues
        .map(
            (cue, index) =>
                `${index + 1}\n${formatSrtTime(cue.startMs)} --> ${formatSrtTime(cue.endMs)}\n${sanitizeSubtitleBlockText(cue.text)}`,
        )
        .join("\n\n");
}

export function serializeVtt(cues: readonly SubtitleCue[]): string {
    const body = cues
        .map(
            (cue) =>
                `${formatVttTime(cue.startMs)} --> ${formatVttTime(cue.endMs)}\n${sanitizeSubtitleBlockText(cue.text).replace(/-->/g, "--&gt;")}`,
        )
        .join("\n\n");
    return body ? `WEBVTT\n\n${body}\n` : "WEBVTT\n";
}

export function serializeAss(cues: readonly SubtitleCue[]): string {
    const header = [
        "[Script Info]",
        "ScriptType: v4.00+",
        "PlayResX: 1920",
        "PlayResY: 1080",
        "WrapStyle: 0",
        "",
        "[V4+ Styles]",
        "Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding",
        "Style: Default,Arial,48,&H00FFFFFF,&H000000FF,&H00000000,&H64000000,0,0,0,0,100,100,0,0,1,2,1,2,40,40,36,1",
        "",
        "[Events]",
        "Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text",
    ];

    const events = cues.map((cue) => {
        const escaped = cue.text.replace(/\r\n?/g, "\n").replace(/\n/g, "\\N");
        return `Dialogue: 0,${formatAssTime(cue.startMs)},${formatAssTime(cue.endMs)},Default,,0,0,0,,${escaped}`;
    });

    return `${[...header, ...events].join("\n")}\n`;
}

export function serializeTranscript(
    cues: readonly SubtitleCue[],
    includeTimestamps = false,
): string {
    if (!includeTimestamps) {
        return cues
            .map((cue) => cue.text.trim())
            .filter(Boolean)
            .join("\n\n");
    }

    return cues
        .map((cue) => `[${formatVttTime(cue.startMs)}] ${cue.text.replace(/\n+/g, " ").trim()}`)
        .join("\n");
}

export function shiftCues(cues: readonly SubtitleCue[], offsetMs: number): SubtitleCue[] {
    if (!Number.isFinite(offsetMs) || offsetMs === 0) {
        return cues.map((cue) => ({ ...cue }));
    }
    const delta = Math.round(offsetMs);
    return cues.map((cue) => {
        const duration = Math.max(0, cue.endMs - cue.startMs);
        const nextStart = Math.max(0, cue.startMs + delta);
        const nextEnd = Math.max(nextStart, cue.endMs + delta);
        return {
            ...cue,
            startMs: nextStart,
            endMs: nextStart === 0 && cue.startMs + delta < 0 ? Math.max(0, duration) : nextEnd,
        };
    });
}

export function scaleCues(cues: readonly SubtitleCue[], factor: number): SubtitleCue[] {
    if (!Number.isFinite(factor) || factor <= 0) {
        throw new Error("Scale factor must be a positive number.");
    }
    return cues.map((cue) => ({
        ...cue,
        startMs: Math.max(0, Math.round(cue.startMs * factor)),
        endMs: Math.max(0, Math.round(cue.endMs * factor)),
    }));
}

export function analyzeSubtitleIssues(cues: readonly SubtitleCue[]): SubtitleIssue[] {
    const issues: SubtitleIssue[] = [];

    for (let index = 0; index < cues.length; index += 1) {
        const cue = cues[index];
        const durationSec = (cue.endMs - cue.startMs) / 1000;

        if (cue.endMs <= cue.startMs) {
            issues.push({
                cueId: cue.id,
                cueIndex: index,
                kind: "invalid-range",
                message: `Cue #${index + 1} ends before or at its start time.`,
            });
        }

        if (index > 0 && cue.startMs < cues[index - 1].endMs) {
            issues.push({
                cueId: cue.id,
                cueIndex: index,
                kind: "overlap",
                message: `Cue #${index + 1} overlaps with cue #${index}.`,
            });
        }

        const lines = cue.text.split("\n");
        const maxLineLength = Math.max(0, ...lines.map((line) => line.trim().length));
        if (maxLineLength > 42) {
            issues.push({
                cueId: cue.id,
                cueIndex: index,
                kind: "long-line",
                message: `Cue #${index + 1} has a line with ${maxLineLength} characters (>42).`,
            });
        }

        if (durationSec > 0) {
            const charCount = cue.text.replace(/\s+/g, "").length;
            const cps = charCount / durationSec;
            if (cps > 25) {
                issues.push({
                    cueId: cue.id,
                    cueIndex: index,
                    kind: "fast-cps",
                    message: `Cue #${index + 1} reads fast (${Math.round(cps)} chars/sec).`,
                });
            }
        }
    }

    return issues;
}

export function fixSubtitleOverlaps(cues: readonly SubtitleCue[]): SubtitleCue[] {
    const sorted = [...cues]
        .map((cue) => ({ ...cue }))
        .sort((a, b) => a.startMs - b.startMs || a.endMs - b.endMs);

    for (let index = 0; index < sorted.length; index += 1) {
        const current = sorted[index];
        if (current.endMs <= current.startMs) {
            current.endMs = current.startMs + 1000;
        }
        if (index < sorted.length - 1) {
            const next = sorted[index + 1];
            if (current.endMs > next.startMs) {
                if (next.startMs > current.startMs + 100) {
                    current.endMs = next.startMs;
                } else {
                    next.startMs = current.endMs;
                    if (next.endMs <= next.startMs) {
                        next.endMs = next.startMs + 1000;
                    }
                }
            }
        }
    }

    return sorted;
}

export function findActiveCues(cues: readonly SubtitleCue[], currentMs: number): SubtitleCue[] {
    return cues.filter((cue) => currentMs >= cue.startMs && currentMs <= cue.endMs);
}

export function replaceInCues(
    cues: readonly SubtitleCue[],
    search: string,
    replacement: string,
    caseSensitive = false,
): { cues: SubtitleCue[]; count: number } {
    if (!search) {
        return { cues: cues.map((c) => ({ ...c })), count: 0 };
    }
    const escaped = search.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const regex = new RegExp(escaped, caseSensitive ? "g" : "gi");
    let count = 0;

    const updated = cues.map((cue) => {
        const matches = cue.text.match(regex);
        if (!matches) {
            return cue;
        }
        count += matches.length;
        return {
            ...cue,
            text: cue.text.replace(regex, () => replacement),
        };
    });

    return { cues: updated, count };
}

export function getSubtitleFileName(baseName: string, format: SubtitleFormat): string {
    const stem = baseName.replace(/\.[^/.]+$/, "").trim();
    const safe = stem.replace(INVALID_FILE_NAME_CHARACTERS, "_").replace(/[. ]+$/g, "");
    return `${safe || "subtitles"}.${format}`;
}
