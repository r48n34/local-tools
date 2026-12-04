export type DiffLineType = "equal" | "insert" | "delete";

export type DiffViewMode = "split" | "unified";

export interface DiffOptions {
    ignoreCase: boolean;
    ignoreWhitespace: boolean;
    trimTrailingSpaces: boolean;
}

export interface InlineSegment {
    type: DiffLineType;
    value: string;
}

export interface DiffLine {
    type: DiffLineType;
    value: string;
    oldLineNumber: number | null;
    newLineNumber: number | null;
}

export interface SideBySideCell {
    type: DiffLineType | "empty";
    lineNumber: number | null;
    value: string;
    segments?: InlineSegment[];
}

export interface SideBySideRow {
    left: SideBySideCell;
    right: SideBySideCell;
}

export interface DiffStats {
    added: number;
    removed: number;
    unchanged: number;
    changes: number;
}
