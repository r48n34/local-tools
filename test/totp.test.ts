import assert from "node:assert/strict";
import { describe, test } from "vitest";
import {
    buildOtpAuthUri,
    decodeBase32,
    encodeBase32,
    formatTotpCode,
    generateRandomSecret,
    generateTotp,
    generateTotpWindow,
    parseOtpAuthUri,
    verifyTotpCode,
} from "../src/utils/totp.ts";

describe("totp", () => {
    test("Base32 encode and decode handle padding, spaces, dashes, and lowercase", () => {
        const bytes = new TextEncoder().encode("12345678901234567890");
        const encoded = encodeBase32(bytes);
        assert.equal(encoded, "GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ");

        const decoded = decodeBase32("gezd-gnbv gy3t qojq gezd gnbv gy3t qojq====");
        assert.deepEqual([...decoded], [...bytes]);

        assert.throws(() => decodeBase32("INVALID!KEY"), /Invalid Base32 character/);
    });

    test("matches official RFC 6238 TOTP test vectors for SHA-1, SHA-256, and SHA-512", async () => {
        const enc = new TextEncoder();
        const secretSha1 = encodeBase32(enc.encode("12345678901234567890"));
        const secretSha256 = encodeBase32(enc.encode("12345678901234567890123456789012"));
        const secretSha512 = encodeBase32(
            enc.encode("1234567890123456789012345678901234567890123456789012345678901234"),
        );

        const vectors: Array<{
            unixSeconds: number;
            sha1: string;
            sha256: string;
            sha512: string;
        }> = [
            { unixSeconds: 59, sha1: "94287082", sha256: "46119246", sha512: "90693936" },
            { unixSeconds: 1111111109, sha1: "07081804", sha256: "68084774", sha512: "25091201" },
            { unixSeconds: 1234567890, sha1: "89005924", sha256: "91819424", sha512: "93441116" },
        ];

        for (const vector of vectors) {
            const ts = vector.unixSeconds * 1000;
            assert.equal(
                await generateTotp(secretSha1, ts, { algorithm: "SHA-1", digits: 8, period: 30 }),
                vector.sha1,
            );
            assert.equal(
                await generateTotp(secretSha256, ts, {
                    algorithm: "SHA-256",
                    digits: 8,
                    period: 30,
                }),
                vector.sha256,
            );
            assert.equal(
                await generateTotp(secretSha512, ts, {
                    algorithm: "SHA-512",
                    digits: 8,
                    period: 30,
                }),
                vector.sha512,
            );
        }
    });

    test("parseOtpAuthUri and buildOtpAuthUri round-trip TOTP URIs", () => {
        const uri =
            "otpauth://totp/Example%20App:alice%40example.com?secret=JBSWY3DPEHPK3PXP&issuer=Example%20App&algorithm=SHA256&digits=8&period=60";
        const parsed = parseOtpAuthUri(uri);

        assert.equal(parsed.secret, "JBSWY3DPEHPK3PXP");
        assert.equal(parsed.issuer, "Example App");
        assert.equal(parsed.account, "alice@example.com");
        assert.equal(parsed.algorithm, "SHA-256");
        assert.equal(parsed.digits, 8);
        assert.equal(parsed.period, 60);

        const rebuilt = buildOtpAuthUri(parsed);
        const reparsed = parseOtpAuthUri(rebuilt);
        assert.deepEqual(reparsed, parsed);

        assert.throws(
            () => parseOtpAuthUri("otpauth://hotp/Test?secret=JBSWY3DPEHPK3PXP"),
            /Only TOTP URIs are supported/,
        );

        // Issuer containing encoded colon (%3A) should round-trip without corrupting account
        const colonUri = buildOtpAuthUri({
            secret: "JBSWY3DPEHPK3PXP",
            issuer: "Acme:Prod",
            account: "alice@example.com",
            algorithm: "SHA-1",
            digits: 6,
            period: 30,
        });
        const parsedColon = parseOtpAuthUri(colonUri);
        assert.equal(parsedColon.issuer, "Acme:Prod");
        assert.equal(parsedColon.account, "alice@example.com");
    });

    test("generateTotpWindow and verifyTotpCode detect current and ±1 step matches", async () => {
        const secret = generateRandomSecret(20);
        assert.equal(secret.length, 32);

        // 1_700_000_010 is divisible by 30, so +10s gives 20s remaining in the step.
        const win = await generateTotpWindow(secret, 1_700_000_020_000, {
            algorithm: "SHA-1",
            digits: 6,
            period: 30,
        });
        assert.equal(win.current.length, 6);
        assert.equal(win.remainingSeconds, 20);
        assert.equal(formatTotpCode("123456"), "123 456");
        assert.equal(formatTotpCode("12345678"), "1234 5678");

        assert.deepEqual(
            verifyTotpCode(` ${win.current.slice(0, 3)} ${win.current.slice(3)} `, win),
            {
                status: "match",
                stepOffset: 0,
            },
        );
        assert.deepEqual(verifyTotpCode(win.previous, win), {
            status: "match",
            stepOffset: -1,
        });
        assert.deepEqual(verifyTotpCode(win.next, win), {
            status: "match",
            stepOffset: 1,
        });
        assert.deepEqual(verifyTotpCode("000000" === win.current ? "999999" : "000000", win), {
            status: "mismatch",
            stepOffset: null,
        });
    });
});
