import assert from "node:assert/strict";
import { test, vi } from "vitest";
import {
    defaultZipName,
    downloadBlob,
    toDownloadFile,
    toDownloadFileZip,
} from "../src/utils/downloadFile.ts";

function captureClicks(): Array<{ href: string; download: string }> {
    const captured: Array<{ href: string; download: string }> = [];
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (
        this: HTMLAnchorElement,
    ) {
        captured.push({ href: this.href, download: this.download });
    });
    return captured;
}

test("defaultZipName builds a zero-padded timestamped name", () => {
    assert.equal(
        defaultZipName("local-tools-images", new Date(2026, 0, 5, 7, 3)),
        "local-tools-images-20260105-0703.zip",
    );
    assert.equal(
        defaultZipName("export", new Date(2026, 11, 31, 23, 59)),
        "export-20261231-2359.zip",
    );
    assert.equal(defaultZipName("photos", new Date(2026, 5, 9, 0, 0)), "photos-20260609-0000.zip");
});

test("toDownloadFile triggers a download with the requested file name", () => {
    const captured = captureClicks();

    toDownloadFile("https://example.com/image.png", "shade.png");

    assert.equal(captured.length, 1);
    assert.equal(captured[0].href, "https://example.com/image.png");
    assert.equal(captured[0].download, "shade.png");
    // The anchor must be cleaned up after the click.
    assert.equal(document.querySelectorAll("a[download]").length, 0);
});

test("downloadBlob downloads from a generated object URL", () => {
    const captured = captureClicks();
    const blob = new Blob(["hello"], { type: "text/plain" });

    downloadBlob(blob, "note.txt");

    assert.equal(captured.length, 1);
    assert.match(captured[0].href, /^blob:/);
    assert.equal(captured[0].download, "note.txt");
});

test("toDownloadFileZip ignores empty entries", async () => {
    const captured = captureClicks();

    await toDownloadFileZip([], "empty.zip");

    assert.equal(captured.length, 0);
});
