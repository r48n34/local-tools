import assert from "node:assert/strict";
import { describe, test } from "vitest";
import {
    analyzeText,
    applyTextCleanAction,
    computeKeywordFrequency,
    formatDurationLabel,
} from "../src/utils/wordCounter.ts";

describe("wordCounter", () => {
    test("analyzeText computes counts for English and mixed CJK text", () => {
        const empty = analyzeText("");
        assert.equal(empty.words, 0);
        assert.equal(empty.characters, 0);
        assert.equal(empty.readingTimeSeconds, 0);

        const sample = "Hello world! It's a sunny day.\n\nSecond paragraph here.";
        const stats = analyzeText(sample);
        assert.equal(stats.words, 9);
        assert.equal(stats.sentences, 3);
        assert.equal(stats.paragraphs, 2);
        assert.equal(stats.lines, 3);
        assert.equal(stats.nonEmptyLines, 2);
        assert.ok(stats.readingTimeSeconds > 0);
        assert.ok(stats.speakingTimeSeconds >= stats.readingTimeSeconds);

        const cjk = analyzeText("你好世界 test");
        assert.equal(cjk.words, 5); // 4 Han chars + 1 English word

        // Mixed ASCII/digits + CJK without spaces should split cleanly
        assert.equal(analyzeText("2026年12月6日").words, 6);
        assert.equal(analyzeText("AI技术很好用").words, 6);

        // CJK sentences without spaces after fullwidth punctuation
        assert.equal(analyzeText("今天天气很好。我们去公园吧！你觉得呢？").sentences, 3);
    });

    test("formatDurationLabel formats seconds, minutes, and hours cleanly", () => {
        assert.equal(formatDurationLabel(0), "0 sec");
        assert.equal(formatDurationLabel(45), "45 sec");
        assert.equal(formatDurationLabel(125), "2 min 5 sec");
        assert.equal(formatDurationLabel(3660), "1 hr 1 min");
    });

    test("computeKeywordFrequency ranks words and respects stop-word filter", () => {
        const text = "The quick brown fox jumps over the quick lazy dog. Quick fox!";
        const filtered = computeKeywordFrequency(text, { excludeStopWords: true, minLength: 2 });
        assert.equal(filtered[0].word, "quick");
        assert.equal(filtered[0].count, 3);
        assert.equal(filtered[1].word, "fox");
        assert.equal(filtered[1].count, 2);
        assert.ok(!filtered.some((entry) => entry.word === "the"));

        const unfiltered = computeKeywordFrequency(text, { excludeStopWords: false, minLength: 2 });
        assert.ok(unfiltered.some((entry) => entry.word === "the" && entry.count === 2));
    });

    test("applyTextCleanAction handles all line cleanup transformations", () => {
        assert.equal(applyTextCleanAction("  alpha  \n\tbeta\t", "trimLines").text, "alpha\nbeta");
        assert.equal(
            applyTextCleanAction("hello    world\t\tfoo", "collapseSpaces").text,
            "hello world foo",
        );
        assert.equal(applyTextCleanAction("a\n\n   \nb", "removeBlankLines").text, "a\nb");
        assert.equal(
            applyTextCleanAction("Apple\napple\nApple\nBanana", "deduplicateLines").text,
            "Apple\napple\nBanana",
        );
        assert.equal(
            applyTextCleanAction("Apple\napple\nBanana", "deduplicateLinesIgnoreCase").text,
            "Apple\nBanana",
        );
        assert.equal(
            applyTextCleanAction("item 10\nitem 2\nitem 1", "sortLinesAsc").text,
            "item 1\nitem 2\nitem 10",
        );
        assert.equal(applyTextCleanAction("a\nb\nc", "sortLinesDesc").text, "c\nb\na");
        assert.equal(
            applyTextCleanAction("- First\n2. Second\n• Third", "stripListPrefixes").text,
            "First\nSecond\nThird",
        );
    });
});
