import type {
    DiffLine,
    DiffOptions,
    DiffStats,
    InlineSegment,
    SideBySideRow,
} from "../types/textDiff";

export const DEFAULT_DIFF_OPTIONS: DiffOptions = {
    ignoreCase: false,
    ignoreWhitespace: false,
    trimTrailingSpaces: false,
};

function normalizeForCompare(line: string, options: DiffOptions): string {
    let result = line;
    if (options.trimTrailingSpaces) {
        result = result.replace(/[ \t]+$/g, "");
    }
    if (options.ignoreWhitespace) {
        result = result.replace(/\s+/g, " ").trim();
    }
    if (options.ignoreCase) {
        result = result.toLowerCase();
    }
    return result;
}

export function splitLines(text: string): string[] {
    if (text.length === 0) {
        return [];
    }
    return text.replace(/\r\n/g, "\n").replace(/\r/g, "\n").split("\n");
}

interface RawEdit {
    type: "equal" | "insert" | "delete";
    oldIndex?: number;
    newIndex?: number;
}

/**
 * Myers O((N+M)*D) shortest-edit-script diff over normalized sequences.
 */
function myersDiff(a: readonly string[], b: readonly string[]): RawEdit[] {
    const n = a.length;
    const m = b.length;
    if (n === 0 && m === 0) {
        return [];
    }
    if (n === 0) {
        return b.map((_, newIndex) => ({ type: "insert", newIndex }));
    }
    if (m === 0) {
        return a.map((_, oldIndex) => ({ type: "delete", oldIndex }));
    }

    const max = n + m;
    const offset = max;
    let v = new Int32Array(2 * max + 1);
    const trace: Int32Array[] = [];

    let finalD = 0;
    outer: for (let d = 0; d <= max; d += 1) {
        trace.push(v.slice());
        const nextV = v.slice();

        for (let k = -d; k <= d; k += 2) {
            const kIndex = k + offset;
            let x: number;
            if (k === -d || (k !== d && v[kIndex - 1] < v[kIndex + 1])) {
                x = v[kIndex + 1];
            } else {
                x = v[kIndex - 1] + 1;
            }
            let y = x - k;

            while (x < n && y < m && a[x] === b[y]) {
                x += 1;
                y += 1;
            }

            nextV[kIndex] = x;

            if (x >= n && y >= m) {
                v = nextV;
                finalD = d;
                break outer;
            }
        }
        v = nextV;
    }

    const edits: RawEdit[] = [];
    let x = n;
    let y = m;

    for (let d = finalD; d > 0; d -= 1) {
        const prevV = trace[d];
        const k = x - y;
        const kIndex = k + offset;
        let prevK: number;
        if (k === -d || (k !== d && prevV[kIndex - 1] < prevV[kIndex + 1])) {
            prevK = k + 1;
        } else {
            prevK = k - 1;
        }
        const prevX = prevV[prevK + offset];
        const prevY = prevX - prevK;

        while (x > prevX && y > prevY) {
            x -= 1;
            y -= 1;
            edits.push({ type: "equal", oldIndex: x, newIndex: y });
        }

        if (x === prevX) {
            y -= 1;
            edits.push({ type: "insert", newIndex: y });
        } else {
            x -= 1;
            edits.push({ type: "delete", oldIndex: x });
        }
    }

    while (x > 0 && y > 0) {
        x -= 1;
        y -= 1;
        edits.push({ type: "equal", oldIndex: x, newIndex: y });
    }

    edits.reverse();
    return edits;
}

/** Computes a line-by-line diff between original and modified text. */
export function computeLineDiff(
    original: string,
    modified: string,
    options: Partial<DiffOptions> = {},
): DiffLine[] {
    const resolved: DiffOptions = { ...DEFAULT_DIFF_OPTIONS, ...options };
    const oldLines = splitLines(original);
    const newLines = splitLines(modified);

    const oldKeys = oldLines.map((line) => normalizeForCompare(line, resolved));
    const newKeys = newLines.map((line) => normalizeForCompare(line, resolved));

    const edits = myersDiff(oldKeys, newKeys);

    return edits.map((edit) => {
        if (edit.type === "equal") {
            const oi = edit.oldIndex!;
            const ni = edit.newIndex!;
            return {
                type: "equal",
                value: newLines[ni],
                oldLineNumber: oi + 1,
                newLineNumber: ni + 1,
            };
        }
        if (edit.type === "delete") {
            const oi = edit.oldIndex!;
            return {
                type: "delete",
                value: oldLines[oi],
                oldLineNumber: oi + 1,
                newLineNumber: null,
            };
        }
        const ni = edit.newIndex!;
        return {
            type: "insert",
            value: newLines[ni],
            oldLineNumber: null,
            newLineNumber: ni + 1,
        };
    });
}

function tokenizeWords(line: string): string[] {
    return line.match(/(\s+|[A-Za-z0-9_]+|[^\sA-Za-z0-9_])/g) ?? [];
}

function mergeSegments(segments: InlineSegment[]): InlineSegment[] {
    const merged: InlineSegment[] = [];
    for (const seg of segments) {
        if (seg.value.length === 0) {
            continue;
        }
        const prev = merged[merged.length - 1];
        if (prev && prev.type === seg.type) {
            prev.value += seg.value;
        } else {
            merged.push({ ...seg });
        }
    }
    return merged;
}

/**
 * Computes word-level intraline highlights for a paired deleted/inserted line.
 */
export function computeInlineDiff(
    oldLine: string,
    newLine: string,
    options: Partial<DiffOptions> = {},
): { left: InlineSegment[]; right: InlineSegment[] } {
    const resolved: DiffOptions = { ...DEFAULT_DIFF_OPTIONS, ...options };
    const oldTokens = tokenizeWords(oldLine);
    const newTokens = tokenizeWords(newLine);

    const oldKeys = oldTokens.map((tok) => (resolved.ignoreCase ? tok.toLowerCase() : tok));
    const newKeys = newTokens.map((tok) => (resolved.ignoreCase ? tok.toLowerCase() : tok));

    const edits = myersDiff(oldKeys, newKeys);
    const left: InlineSegment[] = [];
    const right: InlineSegment[] = [];

    for (const edit of edits) {
        if (edit.type === "equal") {
            left.push({ type: "equal", value: oldTokens[edit.oldIndex!] });
            right.push({ type: "equal", value: newTokens[edit.newIndex!] });
        } else if (edit.type === "delete") {
            left.push({ type: "delete", value: oldTokens[edit.oldIndex!] });
        } else {
            right.push({ type: "insert", value: newTokens[edit.newIndex!] });
        }
    }

    return {
        left: mergeSegments(left),
        right: mergeSegments(right),
    };
}

/**
 * Pairs adjacent delete/insert blocks into aligned side-by-side rows with word highlights.
 */
export function buildSideBySideRows(
    lines: readonly DiffLine[],
    options: Partial<DiffOptions> = {},
): SideBySideRow[] {
    const rows: SideBySideRow[] = [];
    let index = 0;

    while (index < lines.length) {
        const line = lines[index];
        if (line.type === "equal") {
            rows.push({
                left: { type: "equal", lineNumber: line.oldLineNumber, value: line.value },
                right: { type: "equal", lineNumber: line.newLineNumber, value: line.value },
            });
            index += 1;
            continue;
        }

        const deletes: DiffLine[] = [];
        const inserts: DiffLine[] = [];
        while (index < lines.length && lines[index].type !== "equal") {
            if (lines[index].type === "delete") {
                deletes.push(lines[index]);
            } else {
                inserts.push(lines[index]);
            }
            index += 1;
        }

        const pairCount = Math.max(deletes.length, inserts.length);
        for (let offset = 0; offset < pairCount; offset += 1) {
            const del = deletes[offset];
            const ins = inserts[offset];

            if (del && ins) {
                const inline = computeInlineDiff(del.value, ins.value, options);
                rows.push({
                    left: {
                        type: "delete",
                        lineNumber: del.oldLineNumber,
                        value: del.value,
                        segments: inline.left,
                    },
                    right: {
                        type: "insert",
                        lineNumber: ins.newLineNumber,
                        value: ins.value,
                        segments: inline.right,
                    },
                });
            } else if (del) {
                rows.push({
                    left: { type: "delete", lineNumber: del.oldLineNumber, value: del.value },
                    right: { type: "empty", lineNumber: null, value: "" },
                });
            } else if (ins) {
                rows.push({
                    left: { type: "empty", lineNumber: null, value: "" },
                    right: { type: "insert", lineNumber: ins.newLineNumber, value: ins.value },
                });
            }
        }
    }

    return rows;
}

export function computeDiffStats(lines: readonly DiffLine[]): DiffStats {
    let added = 0;
    let removed = 0;
    let unchanged = 0;
    let changes = 0;
    let inChangeBlock = false;

    for (const line of lines) {
        if (line.type === "insert") {
            added += 1;
            if (!inChangeBlock) {
                changes += 1;
                inChangeBlock = true;
            }
        } else if (line.type === "delete") {
            removed += 1;
            if (!inChangeBlock) {
                changes += 1;
                inChangeBlock = true;
            }
        } else {
            unchanged += 1;
            inChangeBlock = false;
        }
    }

    return { added, removed, unchanged, changes };
}

/**
 * Formats diff lines as a standard unified diff patch (`--- / +++ / @@`).
 */
export function formatUnifiedPatch(
    lines: readonly DiffLine[],
    originalLabel = "original",
    modifiedLabel = "modified",
    contextLines = 3,
): string {
    const changedIndices: number[] = [];
    lines.forEach((line, index) => {
        if (line.type !== "equal") {
            changedIndices.push(index);
        }
    });

    if (changedIndices.length === 0) {
        return "";
    }

    const hunks: Array<{ start: number; end: number }> = [];
    for (const idx of changedIndices) {
        const start = Math.max(0, idx - contextLines);
        const end = Math.min(lines.length - 1, idx + contextLines);
        const last = hunks[hunks.length - 1];
        if (last && start <= last.end + 1) {
            last.end = Math.max(last.end, end);
        } else {
            hunks.push({ start, end });
        }
    }

    const output: string[] = [`--- a/${originalLabel}`, `+++ b/${modifiedLabel}`];

    for (const hunk of hunks) {
        const slice = lines.slice(hunk.start, hunk.end + 1);
        const oldLinesCount = slice.filter((l) => l.type !== "insert").length;
        const newLinesCount = slice.filter((l) => l.type !== "delete").length;
        const firstOld = slice.find((l) => l.oldLineNumber !== null)?.oldLineNumber ?? 0;
        const firstNew = slice.find((l) => l.newLineNumber !== null)?.newLineNumber ?? 0;

        output.push(`@@ -${firstOld},${oldLinesCount} +${firstNew},${newLinesCount} @@`);

        for (const line of slice) {
            const prefix = line.type === "insert" ? "+" : line.type === "delete" ? "-" : " ";
            output.push(`${prefix}${line.value}`);
        }
    }

    return output.join("\n");
}
