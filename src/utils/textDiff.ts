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

const MAX_MYERS_EDIT_DISTANCE = 2000;
const MAX_INLINE_TOKENS = 1200;

/**
 * Myers O((N+M)*D) shortest-edit-script diff over normalized sequences, with common
 * prefix/suffix trimming, O(D^2) active-diagonal trace storage, and a safe edit cap.
 */
function myersDiff(a: readonly string[], b: readonly string[]): RawEdit[] {
    const nTotal = a.length;
    const mTotal = b.length;
    if (nTotal === 0 && mTotal === 0) {
        return [];
    }

    let prefix = 0;
    while (prefix < nTotal && prefix < mTotal && a[prefix] === b[prefix]) {
        prefix += 1;
    }

    let suffix = 0;
    while (
        suffix < nTotal - prefix &&
        suffix < mTotal - prefix &&
        a[nTotal - 1 - suffix] === b[mTotal - 1 - suffix]
    ) {
        suffix += 1;
    }

    const prefixEdits: RawEdit[] = [];
    for (let i = 0; i < prefix; i += 1) {
        prefixEdits.push({ type: "equal", oldIndex: i, newIndex: i });
    }

    const n = nTotal - prefix - suffix;
    const m = mTotal - prefix - suffix;
    const midEdits: RawEdit[] = [];

    if (n === 0) {
        for (let j = 0; j < m; j += 1) {
            midEdits.push({ type: "insert", newIndex: prefix + j });
        }
    } else if (m === 0) {
        for (let i = 0; i < n; i += 1) {
            midEdits.push({ type: "delete", oldIndex: prefix + i });
        }
    } else {
        const max = Math.min(n + m, MAX_MYERS_EDIT_DISTANCE);
        const offset = max;
        const v = new Int32Array(2 * max + 1);
        const trace: Int32Array[] = [];

        let finalD = -1;
        outer: for (let d = 0; d <= max; d += 1) {
            if (d === 0) {
                trace.push(new Int32Array(0));
            } else {
                const span = d - 1;
                trace.push(v.slice(offset - span, offset + span + 1));
            }

            const prevSnapshot = d === 0 ? v : trace[d];
            const prevOffset = d === 0 ? offset : d - 1;

            for (let k = -d; k <= d; k += 2) {
                let x: number;
                if (d === 0) {
                    x = 0;
                } else if (
                    k === -d ||
                    (k !== d && prevSnapshot[k - 1 + prevOffset] < prevSnapshot[k + 1 + prevOffset])
                ) {
                    x = prevSnapshot[k + 1 + prevOffset];
                } else {
                    x = prevSnapshot[k - 1 + prevOffset] + 1;
                }
                let y = x - k;

                while (x < n && y < m && a[prefix + x] === b[prefix + y]) {
                    x += 1;
                    y += 1;
                }

                v[k + offset] = x;

                if (x >= n && y >= m) {
                    finalD = d;
                    break outer;
                }
            }
        }

        if (finalD === -1) {
            // Edit distance exceeded safe cap: fall back to clean block replace for the middle slice.
            for (let i = 0; i < n; i += 1) {
                midEdits.push({ type: "delete", oldIndex: prefix + i });
            }
            for (let j = 0; j < m; j += 1) {
                midEdits.push({ type: "insert", newIndex: prefix + j });
            }
        } else {
            let x = n;
            let y = m;

            for (let d = finalD; d > 0; d -= 1) {
                const prevV = trace[d];
                const prevOffset = d - 1;
                const k = x - y;
                let prevK: number;
                if (
                    k === -d ||
                    (k !== d && prevV[k - 1 + prevOffset] < prevV[k + 1 + prevOffset])
                ) {
                    prevK = k + 1;
                } else {
                    prevK = k - 1;
                }
                const prevX = prevV[prevK + prevOffset];
                const prevY = prevX - prevK;

                while (x > prevX && y > prevY) {
                    x -= 1;
                    y -= 1;
                    midEdits.push({
                        type: "equal",
                        oldIndex: prefix + x,
                        newIndex: prefix + y,
                    });
                }

                if (x === prevX) {
                    y -= 1;
                    midEdits.push({ type: "insert", newIndex: prefix + y });
                } else {
                    x -= 1;
                    midEdits.push({ type: "delete", oldIndex: prefix + x });
                }
            }

            while (x > 0 && y > 0) {
                x -= 1;
                y -= 1;
                midEdits.push({
                    type: "equal",
                    oldIndex: prefix + x,
                    newIndex: prefix + y,
                });
            }

            midEdits.reverse();
        }
    }

    const suffixEdits: RawEdit[] = [];
    for (let i = 0; i < suffix; i += 1) {
        suffixEdits.push({
            type: "equal",
            oldIndex: nTotal - suffix + i,
            newIndex: mTotal - suffix + i,
        });
    }

    return [...prefixEdits, ...midEdits, ...suffixEdits];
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
                oldValue: oldLines[oi],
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

    if (oldTokens.length + newTokens.length > MAX_INLINE_TOKENS) {
        return {
            left: oldLine ? [{ type: "delete", value: oldLine }] : [],
            right: newLine ? [{ type: "insert", value: newLine }] : [],
        };
    }

    let oldStart = 0;
    let newStart = 0;
    let oldEnd = oldTokens.length;
    let newEnd = newTokens.length;

    const left: InlineSegment[] = [];
    const right: InlineSegment[] = [];

    if (resolved.ignoreWhitespace) {
        while (oldStart < oldEnd && /^\s+$/.test(oldTokens[oldStart])) {
            left.push({ type: "equal", value: oldTokens[oldStart] });
            oldStart += 1;
        }
        while (newStart < newEnd && /^\s+$/.test(newTokens[newStart])) {
            right.push({ type: "equal", value: newTokens[newStart] });
            newStart += 1;
        }
    }

    const trailingLeft: InlineSegment[] = [];
    const trailingRight: InlineSegment[] = [];
    if (resolved.trimTrailingSpaces || resolved.ignoreWhitespace) {
        while (oldEnd > oldStart && /^\s+$/.test(oldTokens[oldEnd - 1])) {
            trailingLeft.unshift({ type: "equal", value: oldTokens[oldEnd - 1] });
            oldEnd -= 1;
        }
        while (newEnd > newStart && /^\s+$/.test(newTokens[newEnd - 1])) {
            trailingRight.unshift({ type: "equal", value: newTokens[newEnd - 1] });
            newEnd -= 1;
        }
    }

    const oldCore = oldTokens.slice(oldStart, oldEnd);
    const newCore = newTokens.slice(newStart, newEnd);
    const normalizeToken = (tok: string): string => {
        let key = tok;
        if (resolved.ignoreWhitespace && /^\s+$/.test(key)) {
            key = " ";
        }
        if (resolved.ignoreCase) {
            key = key.toLowerCase();
        }
        return key;
    };

    const oldKeys = oldCore.map(normalizeToken);
    const newKeys = newCore.map(normalizeToken);

    const edits = myersDiff(oldKeys, newKeys);

    for (const edit of edits) {
        if (edit.type === "equal") {
            left.push({ type: "equal", value: oldCore[edit.oldIndex!] });
            right.push({ type: "equal", value: newCore[edit.newIndex!] });
        } else if (edit.type === "delete") {
            left.push({ type: "delete", value: oldCore[edit.oldIndex!] });
        } else {
            right.push({ type: "insert", value: newCore[edit.newIndex!] });
        }
    }

    left.push(...trailingLeft);
    right.push(...trailingRight);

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
                left: {
                    type: "equal",
                    lineNumber: line.oldLineNumber,
                    value: line.oldValue ?? line.value,
                },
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
