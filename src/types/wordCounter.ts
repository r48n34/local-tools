export type TextStats = {
    words: number;
    characters: number;
    charactersNoSpaces: number;
    sentences: number;
    paragraphs: number;
    lines: number;
    nonEmptyLines: number;
    utf8Bytes: number;
    averageWordLength: number;
    readingTimeSeconds: number;
    speakingTimeSeconds: number;
};

export type KeywordEntry = {
    word: string;
    count: number;
    percentage: number;
};

export type KeywordOptions = {
    excludeStopWords?: boolean;
    minLength?: number;
    limit?: number;
};

export type TextCleanAction =
    | "trimLines"
    | "collapseSpaces"
    | "removeBlankLines"
    | "deduplicateLines"
    | "deduplicateLinesIgnoreCase"
    | "sortLinesAsc"
    | "sortLinesDesc"
    | "stripListPrefixes";

export type TextCleanResult = {
    text: string;
    changed: boolean;
    summary: string;
};
