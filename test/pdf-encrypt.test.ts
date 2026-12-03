import assert from "node:assert/strict";
import test from "node:test";
import { PDFDocument, StandardFonts } from "pdf-lib";
import * as PDFJS from "pdfjs-dist/legacy/build/pdf.mjs";
import {
    isEncryptedPdfError,
    MAX_PDF_PASSWORD_BYTES,
    pdfPasswordByteLength,
    protectPdf,
    protectedPdfFileName,
    validatePdfPasswords,
} from "../src/utils/pdfEncrypt.ts";

async function samplePdf(texts: string[]): Promise<Uint8Array> {
    const document = await PDFDocument.create();
    const font = await document.embedFont(StandardFonts.Helvetica);
    texts.forEach((text, index) => {
        const page = document.addPage([400, 300]);
        page.drawText(text, { x: 40, y: 240 - index * 30, size: 18, font });
    });
    return document.save();
}

type PdfJsResult = {
    pageCount: number;
    text: string;
};

async function readWithPdfJs(bytes: Uint8Array, password?: string): Promise<PdfJsResult> {
    const task = PDFJS.getDocument({
        data: bytes.slice(),
        password,
        isEvalSupported: false,
        verbosity: 0,
    });
    const pdf = await task.promise;

    try {
        let text = "";
        for (let pageNumber = 1; pageNumber <= pdf.numPages; pageNumber += 1) {
            const page = await pdf.getPage(pageNumber);
            const content = await page.getTextContent();
            text += content.items.map((item) => ("str" in item ? item.str : "")).join("");
        }
        return { pageCount: pdf.numPages, text };
    } finally {
        await pdf.destroy();
    }
}

function decodeLatin1(bytes: Uint8Array): string {
    return new TextDecoder("latin1").decode(bytes);
}

/**
 * Builds a minimal PDF whose indirect objects use non-contiguous numbers, so
 * the encryption writer has to emit multiple cross-reference subsections.
 */
function pdfWithNumberGaps(text: string): Uint8Array {
    const content = `BT /F1 18 Tf 30 180 Td (${text}) Tj ET`;
    const objects = [
        { number: 1, body: "<< /Type /Catalog /Pages 2 0 R >>" },
        { number: 2, body: "<< /Type /Pages /Kids [7 0 R] /Count 1 >>" },
        {
            number: 7,
            body: "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 320 240] /Resources << /Font << /F1 9 0 R >> >> /Contents 10 0 R >>",
        },
        { number: 9, body: "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>" },
        { number: 10, body: `<< /Length ${content.length} >>\nstream\n${content}\nendstream` },
    ];

    let pdf = "%PDF-1.4\n";
    const offsets = new Map<number, number>();
    for (const object of objects) {
        offsets.set(object.number, pdf.length);
        pdf += `${object.number} 0 obj\n${object.body}\nendobj\n`;
    }

    const entry = (number: number) =>
        `${String(offsets.get(number) ?? 0).padStart(10, "0")} 00000 n \n`;
    const xrefOffset = pdf.length;
    pdf += "xref\n0 3\n0000000000 65535 f \n";
    pdf += entry(1) + entry(2);
    pdf += "7 1\n" + entry(7);
    pdf += "9 2\n" + entry(9) + entry(10);
    pdf += `trailer\n<< /Size 11 /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`;

    return new TextEncoder().encode(pdf);
}

test("protects a PDF with an AES-256 password that readers must supply", async () => {
    const source = await samplePdf(["Top secret alpha", "Top secret beta"]);
    const password = "correct horse 密码";
    const encrypted = await protectPdf(source, { userPassword: password });

    assert.notDeepEqual(encrypted, source);
    assert.match(decodeLatin1(encrypted.subarray(0, 8)), /^%PDF-1\.7/);
    assert.ok(decodeLatin1(encrypted.subarray(-6)).includes("%%EOF"));
    assert.ok(decodeLatin1(encrypted).includes("/Encrypt"));
    assert.ok(decodeLatin1(encrypted).includes("/AESV3"));
    assert.ok(decodeLatin1(encrypted).includes("/V 5"));
    assert.ok(decodeLatin1(encrypted).includes("/R 6"));

    await assert.rejects(
        () => readWithPdfJs(encrypted),
        (error: unknown) => {
            return error instanceof Error && error.name === "PasswordException";
        },
    );

    await assert.rejects(
        () => readWithPdfJs(encrypted, "wrong password"),
        (error: unknown) => {
            return error instanceof Error && error.name === "PasswordException";
        },
    );

    const opened = await readWithPdfJs(encrypted, password);
    assert.equal(opened.pageCount, 2);
    assert.match(opened.text, /Top secret alpha/);
    assert.match(opened.text, /Top secret beta/);
});

test("handles PDFs that already use object streams and image streams", async () => {
    const source = await PDFDocument.create();
    const font = await source.embedFont(StandardFonts.Helvetica);
    const page = source.addPage([320, 240]);
    page.drawText("Compressed object document", { x: 20, y: 200, size: 14, font });
    const compressed = await source.save({ useObjectStreams: true });

    const encrypted = await protectPdf(compressed, { userPassword: "streams" });
    const opened = await readWithPdfJs(encrypted, "streams");

    assert.equal(opened.pageCount, 1);
    assert.match(opened.text, /Compressed object document/);
});

test("keeps document metadata readable after decryption", async () => {
    const document = await PDFDocument.create();
    document.setTitle("Report (final) \\ 2026 — café");
    document.setAuthor("财务团队");
    document.setSubject("");
    document.addPage([300, 200]);
    const source = await document.save();

    const encrypted = await protectPdf(source, { userPassword: "metadata" });
    const task = PDFJS.getDocument({
        data: encrypted.slice(),
        password: "metadata",
        isEvalSupported: false,
        verbosity: 0,
    });
    const pdf = await task.promise;

    try {
        const metadata = await pdf.getMetadata();
        assert.equal(metadata.info.Title, "Report (final) \\ 2026 — café");
        assert.equal(metadata.info.Author, "财务团队");
    } finally {
        await pdf.destroy();
    }
});

test("writes valid cross-reference subsections when object numbers have gaps", async () => {
    const source = pdfWithNumberGaps("Gapped object numbers");
    const encrypted = await protectPdf(source, { userPassword: "gaps" });

    assert.match(decodeLatin1(encrypted), /\nxref\n0 3\n/);

    const opened = await readWithPdfJs(encrypted, "gaps");
    assert.equal(opened.pageCount, 1);
    assert.match(opened.text, /Gapped object numbers/);
});

test("rejects weak input before doing any work", async () => {
    const source = await samplePdf(["Hello"]);

    await assert.rejects(() => protectPdf(source, { userPassword: "" }), /Enter a password/);
    await assert.rejects(
        () => protectPdf(source, { userPassword: "x".repeat(MAX_PDF_PASSWORD_BYTES + 1) }),
        /at most 127 bytes/,
    );

    const encrypted = await protectPdf(source, { userPassword: "again" });
    await assert.rejects(
        () => protectPdf(encrypted, { userPassword: "another" }),
        (error: unknown) => isEncryptedPdfError(error),
    );
});

test("supports the maximum password length and an owner password", async () => {
    const source = await samplePdf(["Maximum length"]);
    const password = "p".repeat(MAX_PDF_PASSWORD_BYTES);
    const encrypted = await protectPdf(source, {
        userPassword: password,
        ownerPassword: "owner password",
    });

    const opened = await readWithPdfJs(encrypted, password);
    assert.match(opened.text, /Maximum length/);

    const ownerOpened = await readWithPdfJs(encrypted, "owner password");
    assert.match(ownerOpened.text, /Maximum length/);
});

test("validates passwords and suggests a download name", () => {
    assert.equal(validatePdfPasswords("", ""), "Choose a password to open the PDF.");
    assert.equal(validatePdfPasswords("secret", "secret"), null);
    assert.equal(validatePdfPasswords("secret", "secret2"), "The passwords do not match.");
    assert.equal(
        validatePdfPasswords(
            "x".repeat(MAX_PDF_PASSWORD_BYTES + 1),
            "x".repeat(MAX_PDF_PASSWORD_BYTES + 1),
        ),
        "Use a password shorter than 127 bytes.",
    );

    assert.equal(pdfPasswordByteLength("abc"), 3);
    assert.equal(pdfPasswordByteLength("密碼"), 6);

    assert.equal(protectedPdfFileName("report.pdf"), "report-protected.pdf");
    assert.equal(protectedPdfFileName("My Report.PDF"), "My Report-protected.pdf");
    assert.equal(protectedPdfFileName(""), "document-protected.pdf");
});
