import type {
    KeywordEntry,
    KeywordOptions,
    TextCleanAction,
    TextCleanResult,
    TextStats,
} from "../types/wordCounter";

// Reading speed ~200 WPM, speaking speed ~130 WPM.
const READING_WPM = 200;
const SPEAKING_WPM = 130;

// Matches either an individual CJK Unified Ideograph / Hiragana / Katakana / Hangul char
// or a non-CJK Latin/Unicode word (allowing internal apostrophes/hyphens like "don't" or "well-known").
const WORD_TOKEN_REGEX =
    /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]|(?:(?![\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}])[\p{L}\p{N}])+(?:['’-](?:(?![\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}])[\p{L}\p{N}])+)*/gu;

const ENGLISH_STOP_WORDS = new Set([
    "a",
    "an",
    "and",
    "are",
    "as",
    "at",
    "be",
    "but",
    "by",
    "for",
    "from",
    "had",
    "has",
    "have",
    "he",
    "her",
    "his",
    "i",
    "if",
    "in",
    "into",
    "is",
    "it",
    "its",
    "me",
    "my",
    "no",
    "not",
    "of",
    "on",
    "or",
    "our",
    "she",
    "so",
    "that",
    "the",
    "their",
    "them",
    "then",
    "there",
    "these",
    "they",
    "this",
    "to",
    "up",
    "us",
    "was",
    "we",
    "were",
    "what",
    "when",
    "which",
    "who",
    "will",
    "with",
    "you",
    "your",
]);

const textEncoder = new TextEncoder();

export function extractWords(text: string): string[] {
    if (!text) {
        return [];
    }
    return text.match(WORD_TOKEN_REGEX) ?? [];
}

/** Computes comprehensive local text metrics including Unicode/CJK words and reading time. */
export function analyzeText(text: string): TextStats {
    if (!text) {
        return {
            words: 0,
            characters: 0,
            charactersNoSpaces: 0,
            sentences: 0,
            paragraphs: 0,
            lines: 0,
            nonEmptyLines: 0,
            utf8Bytes: 0,
            averageWordLength: 0,
            readingTimeSeconds: 0,
            speakingTimeSeconds: 0,
        };
    }

    const tokens = extractWords(text);
    const words = tokens.length;
    const characters = [...text].length;
    const charactersNoSpaces = [...text.replace(/\s+/g, "")].length;
    const utf8Bytes = textEncoder.encode(text).length;

    const normalizedLines = text.replace(/\r\n/g, "\n").split("\n");
    const lines = normalizedLines.length;
    const nonEmptyLines = normalizedLines.filter((line) => line.trim().length > 0).length;

    const paragraphs = text
        .trim()
        .split(/\n\s*\n+/)
        .filter((part) => part.trim().length > 0).length;

    const sentenceParts = text
        .trim()
        .split(/(?:[.!?]+(?:\s+|$)|[。！？]+)/)
        .filter((part) => part.trim().length > 0);
    const sentences = sentenceParts.length;

    const totalWordChars = tokens.reduce((sum, token) => sum + [...token].length, 0);
    const averageWordLength = words > 0 ? Number((totalWordChars / words).toFixed(1)) : 0;

    const readingTimeSeconds = words > 0 ? Math.ceil((words / READING_WPM) * 60) : 0;
    const speakingTimeSeconds = words > 0 ? Math.ceil((words / SPEAKING_WPM) * 60) : 0;

    return {
        words,
        characters,
        charactersNoSpaces,
        sentences,
        paragraphs,
        lines,
        nonEmptyLines,
        utf8Bytes,
        averageWordLength,
        readingTimeSeconds,
        speakingTimeSeconds,
    };
}

/** Formats reading or speaking duration seconds into a concise label. */
export function formatDurationLabel(seconds: number): string {
    if (!Number.isFinite(seconds) || seconds <= 0) {
        return "0 sec";
    }
    if (seconds < 60) {
        return `${seconds} sec`;
    }
    const mins = Math.floor(seconds / 60);
    const remSecs = seconds % 60;
    if (mins >= 60) {
        const hours = Math.floor(mins / 60);
        const remMins = mins % 60;
        return remMins > 0 ? `${hours} hr ${remMins} min` : `${hours} hr`;
    }
    return remSecs > 0 ? `${mins} min ${remSecs} sec` : `${mins} min`;
}

/** Calculates top keyword frequencies with optional stop-word filtering. */
export function computeKeywordFrequency(text: string, options?: KeywordOptions): KeywordEntry[] {
    const excludeStopWords = options?.excludeStopWords ?? true;
    const minLength = options?.minLength ?? 2;
    const limit = options?.limit ?? 15;

    const tokens = extractWords(text);
    if (tokens.length === 0) {
        return [];
    }

    const counts = new Map<string, number>();
    let totalMatched = 0;

    for (const raw of tokens) {
        const word = raw.toLowerCase();
        const isCjk =
            /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u.test(word);
        if (!isCjk && [...word].length < minLength) {
            continue;
        }
        if (excludeStopWords && ENGLISH_STOP_WORDS.has(word)) {
            continue;
        }
        counts.set(word, (counts.get(word) ?? 0) + 1);
        totalMatched += 1;
    }

    if (totalMatched === 0) {
        return [];
    }

    return [...counts.entries()]
        .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
        .slice(0, limit)
        .map(([word, count]) => ({
            word,
            count,
            percentage: Number(((count / totalMatched) * 100).toFixed(1)),
        }));
}

const naturalCollator = new Intl.Collator(undefined, {
    numeric: true,
    sensitivity: "base",
});

/** Applies a deterministic text cleanup transformation and returns a human-readable summary. */
export function applyTextCleanAction(text: string, action: TextCleanAction): TextCleanResult {
    const normalized = text.replace(/\r\n/g, "\n");
    const lines = normalized.split("\n");

    let nextText = normalized;
    let summary = "No changes needed";

    switch (action) {
        case "trimLines": {
            const trimmed = lines.map((line) => line.trim());
            nextText = trimmed.join("\n");
            const diffCount = lines.filter((line, i) => line !== trimmed[i]).length;
            summary =
                diffCount > 0 ? `Trimmed whitespace on ${diffCount} line(s)` : "No changes needed";
            break;
        }
        case "collapseSpaces": {
            const collapsed = lines.map((line) => line.replace(/[ \t]+/g, " ").trim());
            nextText = collapsed.join("\n");
            const diffCount = lines.filter((line, i) => line !== collapsed[i]).length;
            summary =
                diffCount > 0 ? `Normalized spacing on ${diffCount} line(s)` : "No changes needed";
            break;
        }
        case "removeBlankLines": {
            const kept = lines.filter((line) => line.trim().length > 0);
            nextText = kept.join("\n");
            const removed = lines.length - kept.length;
            summary = removed > 0 ? `Removed ${removed} blank line(s)` : "No blank lines found";
            break;
        }
        case "deduplicateLines":
        case "deduplicateLinesIgnoreCase": {
            const ignoreCase = action === "deduplicateLinesIgnoreCase";
            const seen = new Set<string>();
            const unique: string[] = [];
            for (const line of lines) {
                const key = ignoreCase ? line.toLowerCase() : line;
                if (!seen.has(key)) {
                    seen.add(key);
                    unique.push(line);
                }
            }
            nextText = unique.join("\n");
            const removed = lines.length - unique.length;
            summary =
                removed > 0 ? `Removed ${removed} duplicate line(s)` : "No duplicate lines found";
            break;
        }
        case "sortLinesAsc": {
            const sorted = [...lines].sort((a, b) => naturalCollator.compare(a, b));
            nextText = sorted.join("\n");
            summary = nextText !== normalized ? "Sorted lines A → Z" : "Lines already sorted A → Z";
            break;
        }
        case "sortLinesDesc": {
            const sorted = [...lines].sort((a, b) => naturalCollator.compare(b, a));
            nextText = sorted.join("\n");
            summary = nextText !== normalized ? "Sorted lines Z → A" : "Lines already sorted Z → A";
            break;
        }
        case "stripListPrefixes": {
            const stripped = lines.map((line) => line.replace(/^\s*(?:[-*•–—]|\d+[.)])\s+/, ""));
            nextText = stripped.join("\n");
            const diffCount = lines.filter((line, i) => line !== stripped[i]).length;
            summary =
                diffCount > 0
                    ? `Removed list prefixes from ${diffCount} line(s)`
                    : "No list prefixes found";
            break;
        }
    }

    return {
        text: nextText,
        changed: nextText !== normalized,
        summary,
    };
}
