import assert from "node:assert/strict";
import { test } from "vitest";
import { specialCharactersStr } from "../src/utils/specialCharacters.ts";

test("escapes the JSON special characters with a backslash prefix", () => {
    assert.equal(specialCharactersStr('a"b'), 'a\\"b');
    assert.equal(specialCharactersStr("a\\b"), "a\\\\b");
    assert.equal(specialCharactersStr("a/b"), "a\\/b");
    assert.equal(specialCharactersStr("a\bb"), "a\\\bb");
    assert.equal(specialCharactersStr("a\fb"), "a\\\fb");
    assert.equal(specialCharactersStr("a\nb"), "a\\\nb");
    assert.equal(specialCharactersStr("a\rb"), "a\\\rb");
    assert.equal(specialCharactersStr("a\tb"), "a\\\tb");
});

test("leaves regular characters untouched", () => {
    assert.equal(specialCharactersStr("hello World 123"), "hello World 123");
    assert.equal(specialCharactersStr(""), "");
    assert.equal(specialCharactersStr("café — 你好"), "café — 你好");
});

test("escapes every occurrence in mixed input", () => {
    const input = 'quote " slash / tab \t backslash \\';
    assert.equal(specialCharactersStr(input), 'quote \\" slash \\/ tab \\\t backslash \\\\');
});
