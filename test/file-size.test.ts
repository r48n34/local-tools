import assert from "node:assert/strict";
import { test } from "vitest";
import { formatFileSize } from "../src/utils/fileSize.ts";

test("formats byte counts below one kilobyte", () => {
    assert.equal(formatFileSize(0), "0 B");
    assert.equal(formatFileSize(1), "1 B");
    assert.equal(formatFileSize(1023), "1023 B");
});

test("formats kilobyte counts with whole numbers", () => {
    assert.equal(formatFileSize(1024), "1 KB");
    assert.equal(formatFileSize(1536), "2 KB");
    assert.equal(formatFileSize(1024 ** 2 - 1), "1024 KB");
});

test("formats megabyte counts with one decimal", () => {
    assert.equal(formatFileSize(1024 ** 2), "1.0 MB");
    assert.equal(formatFileSize(1.5 * 1024 ** 2), "1.5 MB");
    assert.equal(formatFileSize(10 * 1024 ** 2), "10.0 MB");
});
