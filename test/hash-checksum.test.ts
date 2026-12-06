import assert from "node:assert/strict";
import { describe, test } from "vitest";
import {
    computeCrc32,
    computeMd5,
    computeTextHashes,
    formatAllDigestsText,
    formatDigest,
    verifyExpectedChecksum,
} from "../src/utils/hashChecksum.ts";

describe("hashChecksum", () => {
    test("computeCrc32 matches standard IEEE 802.3 vectors", () => {
        const enc = new TextEncoder();
        assert.equal(computeCrc32(enc.encode("")), "00000000");
        assert.equal(computeCrc32(enc.encode("123456789")), "cbf43926");
        assert.equal(
            computeCrc32(enc.encode("The quick brown fox jumps over the lazy dog")),
            "414fa339",
        );
    });

    test("computeMd5 matches official RFC 1321 test vectors", () => {
        const enc = new TextEncoder();
        assert.equal(computeMd5(enc.encode("")), "d41d8cd98f00b204e9800998ecf8427e");
        assert.equal(computeMd5(enc.encode("a")), "0cc175b9c0f1b6a831c399e269772661");
        assert.equal(computeMd5(enc.encode("abc")), "900150983cd24fb0d6963f7d28e17f72");
        assert.equal(computeMd5(enc.encode("message digest")), "f96b697d7cb7938d525a2f31aaf161d0");
        assert.equal(
            computeMd5(enc.encode("abcdefghijklmnopqrstuvwxyz")),
            "c3fcd3d76192e4007dfb496cca67e13b",
        );
        assert.equal(
            computeMd5(enc.encode("The quick brown fox jumps over the lazy dog")),
            "9e107d9d372bb6826bd81d3542a419d6",
        );
        // Multi-block + 55/56/64-byte padding boundary + non-zero byteOffset subarray
        const longStr = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";
        assert.equal(computeMd5(enc.encode(longStr)), "d174ab98d277d9f5a5611c2c9f419d9f");
        const paddedBuf = enc.encode(`XXXX${longStr}YYYY`);
        const sub = paddedBuf.subarray(4, 4 + longStr.length);
        assert.equal(computeMd5(sub), "d174ab98d277d9f5a5611c2c9f419d9f");
    });

    test("computeTextHashes produces exact SHA, MD5, and CRC32 digests for 'abc'", async () => {
        const digests = await computeTextHashes("abc");

        assert.equal(
            digests["SHA-256"],
            "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad",
        );
        assert.equal(
            digests["SHA-384"],
            "cb00753f45a35e8bb5a03d699ac65007272c32ab0eded1631a8b605a43ff5bed8086072ba1e7cc2358baeca134c825a7",
        );
        assert.equal(
            digests["SHA-512"],
            "ddaf35a193617abacc417349ae20413112e6fa4e89a97ea20a9eeee64b55d39a2192992a274fc1a836ba3c23a3feebbd454d4423643ce80e2a9ac94fa54ca49f",
        );
        assert.equal(digests["SHA-1"], "a9993e364706816aba3e25717850c26c9cd0d89d");
        assert.equal(digests.MD5, "900150983cd24fb0d6963f7d28e17f72");
        assert.equal(digests.CRC32, "352441c2");
    });

    test("verifyExpectedChecksum matches case-insensitively and ignores whitespace", async () => {
        const digests = await computeTextHashes("abc");

        assert.deepEqual(verifyExpectedChecksum("   ", digests), {
            status: "empty",
            matchedAlgorithm: null,
        });
        assert.deepEqual(verifyExpectedChecksum("  900150983CD24FB0D6963F7D28E17F72 \n", digests), {
            status: "match",
            matchedAlgorithm: "MD5",
        });
        assert.deepEqual(verifyExpectedChecksum("352441C2", digests), {
            status: "match",
            matchedAlgorithm: "CRC32",
        });
        assert.deepEqual(verifyExpectedChecksum("deadbeef", digests), {
            status: "mismatch",
            matchedAlgorithm: null,
        });
        assert.deepEqual(verifyExpectedChecksum("deadbeef", null), {
            status: "empty",
            matchedAlgorithm: null,
        });
    });

    test("formatDigest and formatAllDigestsText honor uppercase toggle", async () => {
        const digests = await computeTextHashes("abc");
        assert.equal(formatDigest("abCD", true), "ABCD");
        assert.equal(formatDigest("abCD", false), "abcd");

        const allText = formatAllDigestsText(digests, true);
        assert.ok(allText.includes("SHA-256: BA7816BF"));
        assert.ok(allText.includes("CRC32: 352441C2"));
    });
});
