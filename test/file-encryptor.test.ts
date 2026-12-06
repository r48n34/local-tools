import assert from "node:assert/strict";
import { describe, test } from "vitest";
import {
    ARMOR_FOOTER,
    ARMOR_HEADER,
    decryptBytes,
    decryptText,
    encryptBytes,
    encryptText,
    evaluatePassphraseStrength,
    generateRandomPassphrase,
    inspectEnvelope,
    MIN_PBKDF2_ITERATIONS,
    resolveDecryptedFileName,
} from "../src/utils/fileEncryptor.ts";

const FAST_OPTS = { iterations: MIN_PBKDF2_ITERATIONS };

describe("fileEncryptor", () => {
    test("encryptText and decryptText round-trip UTF-8 text with armor", async () => {
        const secret = "Confidential note — 你好世界 🔐\nLine 2!";
        const armored = await encryptText(secret, "correct-horse-battery", FAST_OPTS);

        assert.ok(armored.startsWith(ARMOR_HEADER));
        assert.ok(armored.endsWith(ARMOR_FOOTER));

        const decrypted = await decryptText(armored, "correct-horse-battery");
        assert.equal(decrypted, secret);
    });

    test("encryptBytes and decryptBytes preserve binary data and authenticated metadata", async () => {
        const original = new Uint8Array([0, 1, 2, 127, 128, 254, 255]);
        const envelope = await encryptBytes(
            original,
            "s3cr3t-pass!",
            { name: "report.pdf", type: "application/pdf" },
            FAST_OPTS,
        );

        const header = inspectEnvelope(envelope);
        assert.equal(header.version, 1);
        assert.equal(header.iterations, MIN_PBKDF2_ITERATIONS);
        assert.equal(header.meta.name, "report.pdf");
        assert.equal(header.meta.type, "application/pdf");

        const result = await decryptBytes(envelope, "s3cr3t-pass!");
        assert.deepEqual(result.data, original);
        assert.equal(result.meta.name, "report.pdf");
        assert.equal(result.meta.type, "application/pdf");
    });

    test("decryptBytes rejects wrong passphrases and tampered headers or ciphertext", async () => {
        const payload = new TextEncoder().encode("top secret");
        const envelope = await encryptBytes(
            payload,
            "right-pass",
            { name: "secret.txt", type: "text/plain" },
            FAST_OPTS,
        );

        await assert.rejects(() => decryptBytes(envelope, "wrong-pass"), /Decryption failed/);

        // Flip a byte inside the ciphertext
        const tamperedCipher = new Uint8Array(envelope);
        tamperedCipher[tamperedCipher.length - 1] ^= 0xff;
        await assert.rejects(() => decryptBytes(tamperedCipher, "right-pass"), /Decryption failed/);

        // Flip a character inside the authenticated JSON metadata (change "secret.txt" -> "tecret.txt")
        const tamperedMeta = new Uint8Array(envelope);
        const sIndex = tamperedMeta.indexOf("s".charCodeAt(0), 39);
        assert.ok(sIndex >= 39);
        tamperedMeta[sIndex] = "t".charCodeAt(0);
        await assert.rejects(() => decryptBytes(tamperedMeta, "right-pass"), /Decryption failed/);
    });

    test("rejects unrecognized headers and empty passphrases", async () => {
        await assert.rejects(
            () => encryptText("hello", "", FAST_OPTS),
            /Please enter a passphrase/,
        );
        assert.throws(() => inspectEnvelope(new Uint8Array(80)), /Unrecognized encrypted format/);
    });

    test("resolveDecryptedFileName prefers metadata name then strips .enc", () => {
        assert.equal(resolveDecryptedFileName("archive.enc", { name: "notes.md" }), "notes.md");
        assert.equal(resolveDecryptedFileName("photo.jpg.enc", {}), "photo.jpg");
        assert.equal(resolveDecryptedFileName("blob", {}), "blob.decrypted");
    });

    test("generateRandomPassphrase and evaluatePassphraseStrength behave as expected", () => {
        const pass = generateRandomPassphrase(24);
        assert.equal(pass.length, 24);
        assert.equal(evaluatePassphraseStrength("").score, 0);
        assert.equal(evaluatePassphraseStrength("abc").label, "Weak");
        assert.equal(evaluatePassphraseStrength("Tr0ub4dor&3!ExtraLong99").label, "Strong");
    });
});
