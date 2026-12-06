import assert from "node:assert/strict";
import { describe, test } from "vitest";
import {
    buildSideBySideRows,
    computeDiffStats,
    computeInlineDiff,
    computeLineDiff,
    formatUnifiedPatch,
} from "../src/utils/textDiff.ts";

describe("textDiff", () => {
    test("returns empty array for two empty inputs", () => {
        assert.deepEqual(computeLineDiff("", ""), []);
    });

    test("identifies equal, deleted, and inserted lines with line numbers", () => {
        const original = "alpha\nbeta\ngamma";
        const modified = "alpha\nBETA\ngamma\ndelta";
        const diff = computeLineDiff(original, modified);

        assert.deepEqual(
            diff.map((line) => ({
                type: line.type,
                value: line.value,
                old: line.oldLineNumber,
                new: line.newLineNumber,
            })),
            [
                { type: "equal", value: "alpha", old: 1, new: 1 },
                { type: "delete", value: "beta", old: 2, new: null },
                { type: "insert", value: "BETA", old: null, new: 2 },
                { type: "equal", value: "gamma", old: 3, new: 3 },
                { type: "insert", value: "delta", old: null, new: 4 },
            ],
        );

        const stats = computeDiffStats(diff);
        assert.deepEqual(stats, { added: 2, removed: 1, unchanged: 2, changes: 2 });
    });

    test("supports ignoreCase, ignoreWhitespace, and trimTrailingSpaces options", () => {
        const diffCase = computeLineDiff("Hello World", "hello world", { ignoreCase: true });
        assert.equal(diffCase.length, 1);
        assert.equal(diffCase[0].type, "equal");
        const sideBySideCase = buildSideBySideRows(diffCase, { ignoreCase: true });
        assert.equal(sideBySideCase[0].left.value, "Hello World");
        assert.equal(sideBySideCase[0].right.value, "hello world");

        const diffSpace = computeLineDiff("  foo   bar  ", "foo bar", { ignoreWhitespace: true });
        assert.equal(diffSpace.length, 1);
        assert.equal(diffSpace[0].type, "equal");

        const diffTrailing = computeLineDiff("line one   \nline two", "line one\nline two", {
            trimTrailingSpaces: true,
        });
        assert.ok(diffTrailing.every((line) => line.type === "equal"));

        // Inline diff respects ignoreWhitespace and trimTrailingSpaces
        const inlineSpace = computeInlineDiff("const   a = 1;  ", "const a = 2;", {
            ignoreWhitespace: true,
        });
        assert.deepEqual(
            inlineSpace.left.filter((s) => s.type !== "equal"),
            [{ type: "delete", value: "1" }],
        );
        assert.deepEqual(
            inlineSpace.right.filter((s) => s.type !== "equal"),
            [{ type: "insert", value: "2" }],
        );

        // Very long minified lines safely fall back without crashing
        const hugeLeft = Array.from({ length: 1500 }, (_, i) => `k${i}:${i}`).join(",");
        const hugeRight = Array.from({ length: 1500 }, (_, i) => `k${i}:${i + 1}`).join(",");
        const hugeInline = computeInlineDiff(hugeLeft, hugeRight);
        assert.equal(hugeInline.left[0].type, "delete");
        assert.equal(hugeInline.right[0].type, "insert");
    });

    test("computeInlineDiff highlights only changed tokens", () => {
        const inline = computeInlineDiff("const port = 3000;", "const port = 8080;");
        assert.deepEqual(inline.left, [
            { type: "equal", value: "const port = " },
            { type: "delete", value: "3000" },
            { type: "equal", value: ";" },
        ]);
        assert.deepEqual(inline.right, [
            { type: "equal", value: "const port = " },
            { type: "insert", value: "8080" },
            { type: "equal", value: ";" },
        ]);
    });

    test("buildSideBySideRows pairs modified lines and pads unbalanced blocks", () => {
        const diff = computeLineDiff("a\nold1\nc", "a\nnew1\nnew2\nc");
        const rows = buildSideBySideRows(diff);

        assert.equal(rows.length, 4);
        assert.equal(rows[1].left.type, "delete");
        assert.equal(rows[1].right.type, "insert");
        assert.ok(rows[1].left.segments && rows[1].right.segments);
        assert.equal(rows[2].left.type, "empty");
        assert.equal(rows[2].right.type, "insert");
    });

    test("formatUnifiedPatch emits standard unified diff headers and hunks", () => {
        const diff = computeLineDiff("one\ntwo\nthree", "one\nTWO\nthree");
        const patch = formatUnifiedPatch(diff, "old.txt", "new.txt");

        assert.ok(patch.includes("--- a/old.txt"));
        assert.ok(patch.includes("+++ b/new.txt"));
        assert.ok(patch.includes("@@ -1,3 +1,3 @@"));
        assert.ok(patch.includes("-two"));
        assert.ok(patch.includes("+TWO"));

        const noDiff = computeLineDiff("same", "same");
        assert.equal(formatUnifiedPatch(noDiff), "");
    });
});
