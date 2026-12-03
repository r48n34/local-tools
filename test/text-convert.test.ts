import assert from "node:assert/strict";
import { test, vi } from "vitest";
import {
    capitalizeFirstLetter,
    capitalizeFirstLetterSentences,
    chaosLetter,
    lowerFirstLetter,
    lowerFirstLetterSentences,
} from "../src/utils/textConvert.ts";

test("capitalizes only the first letter", () => {
    assert.equal(capitalizeFirstLetter("hello"), "Hello");
    assert.equal(capitalizeFirstLetter("HELLO"), "HELLO");
    assert.equal(capitalizeFirstLetter("éclair"), "Éclair");
    assert.equal(capitalizeFirstLetter(""), "");
});

test("capitalizes the first letter of each space-separated word", () => {
    assert.equal(capitalizeFirstLetterSentences("hello world"), "Hello World");
    assert.equal(capitalizeFirstLetterSentences("hELLO wORLD"), "HELLO WORLD");
    assert.equal(capitalizeFirstLetterSentences(""), "");
});

test("capitalizes sentences split across newlines", () => {
    assert.equal(capitalizeFirstLetterSentences("hello\nworld"), "Hello\nWorld");
});

test("lowercases only the first letter", () => {
    assert.equal(lowerFirstLetter("Hello"), "hello");
    assert.equal(lowerFirstLetter("hELLO"), "hELLO");
    assert.equal(lowerFirstLetter(""), "");
});

test("lowercases the first letter of each space-separated word", () => {
    assert.equal(lowerFirstLetterSentences("Hello World"), "hello world");
    assert.equal(lowerFirstLetterSentences("Hello\nWorld"), "hello\nworld");
});

test("chaosLetter randomizes the case of every letter", () => {
    const upper = vi.spyOn(Math, "random").mockReturnValue(0.99);
    assert.equal(chaosLetter("abc"), "ABC");
    upper.mockRestore();

    const lower = vi.spyOn(Math, "random").mockReturnValue(0.01);
    assert.equal(chaosLetter("ABC"), "abc");
    lower.mockRestore();
});

test("chaosLetter keeps non-letters and length intact", () => {
    const output = chaosLetter("a-b 1c!");
    assert.equal(output.length, "a-b 1c!".length);
    assert.equal(output.replace(/[a-zA-Z]/g, ""), "- 1!");
    assert.match(output, /^[aA]-[bB] 1[cC]!$/);
});
