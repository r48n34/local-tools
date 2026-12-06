import type {
    ChecksumVerification,
    HashAlgorithm,
    HashDigestMap,
    WebCryptoHashAlgorithm,
} from "../types/hashChecksum";

export const HASH_ALGORITHMS: readonly HashAlgorithm[] = [
    "SHA-256",
    "SHA-512",
    "SHA-384",
    "SHA-1",
    "MD5",
    "CRC32",
] as const;

const HEX_CHARS = "0123456789abcdef";

function bytesToHex(bytes: Uint8Array): string {
    let hex = "";
    for (let index = 0; index < bytes.length; index += 1) {
        const value = bytes[index];
        hex += HEX_CHARS[(value >>> 4) & 0x0f] + HEX_CHARS[value & 0x0f];
    }
    return hex;
}

function uint32ToLittleEndianHex(value: number): string {
    const b0 = value & 0xff;
    const b1 = (value >>> 8) & 0xff;
    const b2 = (value >>> 16) & 0xff;
    const b3 = (value >>> 24) & 0xff;
    return bytesToHex(new Uint8Array([b0, b1, b2, b3]));
}

// Precompute IEEE 802.3 CRC32 lookup table.
const CRC32_TABLE = (() => {
    const table = new Uint32Array(256);
    for (let i = 0; i < 256; i += 1) {
        let c = i;
        for (let bit = 0; bit < 8; bit += 1) {
            c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
        }
        table[i] = c >>> 0;
    }
    return table;
})();

/** Computes standard IEEE 802.3 CRC32 checksum as an 8-char lowercase hex string. */
export function computeCrc32(bytes: Uint8Array): string {
    let crc = 0xffffffff;
    for (let index = 0; index < bytes.length; index += 1) {
        crc = CRC32_TABLE[(crc ^ bytes[index]) & 0xff] ^ (crc >>> 8);
    }
    return ((crc ^ 0xffffffff) >>> 0).toString(16).padStart(8, "0");
}

// RFC 1321 MD5 constants
const MD5_SHIFTS = [
    7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22, 5, 9, 14, 20, 5, 9, 14, 20, 5, 9,
    14, 20, 5, 9, 14, 20, 4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23, 6, 10, 15, 21,
    6, 10, 15, 21, 6, 10, 15, 21, 6, 10, 15, 21,
] as const;

const MD5_K = Uint32Array.from({ length: 64 }, (_, i) =>
    Math.floor(Math.abs(Math.sin(i + 1)) * 0x100000000),
);

function rotateLeft32(value: number, shift: number): number {
    return (value << shift) | (value >>> (32 - shift));
}

/** Computes an RFC 1321 MD5 digest as a 32-char lowercase hex string without copying the input buffer. */
export function computeMd5(bytes: Uint8Array): string {
    const originalByteLen = bytes.length;
    const fullBytes = Math.floor(originalByteLen / 64) * 64;
    const rem = originalByteLen - fullBytes;
    const tailLength = rem <= 55 ? 64 : 128;

    const tail = new Uint8Array(tailLength);
    if (rem > 0) {
        tail.set(bytes.subarray(fullBytes), 0);
    }
    tail[rem] = 0x80;

    // 64-bit little-endian bit length
    const bitLenLow = (originalByteLen * 8) >>> 0;
    const bitLenHigh = Math.floor((originalByteLen * 8) / 0x100000000) >>> 0;
    const tailView = new DataView(tail.buffer);
    tailView.setUint32(tailLength - 8, bitLenLow, true);
    tailView.setUint32(tailLength - 4, bitLenHigh, true);

    let a0 = 0x67452301;
    let b0 = 0xefcdab89;
    let c0 = 0x98badcfe;
    let d0 = 0x10325476;

    const words = new Uint32Array(16);

    const processBlock = (view: DataView, offset: number) => {
        for (let i = 0; i < 16; i += 1) {
            words[i] = view.getUint32(offset + i * 4, true);
        }

        let a = a0;
        let b = b0;
        let c = c0;
        let d = d0;

        for (let i = 0; i < 64; i += 1) {
            let f: number;
            let g: number;

            if (i < 16) {
                f = (b & c) | (~b & d);
                g = i;
            } else if (i < 32) {
                f = (d & b) | (~d & c);
                g = (5 * i + 1) % 16;
            } else if (i < 48) {
                f = b ^ c ^ d;
                g = (3 * i + 5) % 16;
            } else {
                f = c ^ (b | ~d);
                g = (7 * i) % 16;
            }

            const nextD = d;
            d = c;
            c = b;
            const sum = (a + f + MD5_K[i] + words[g]) >>> 0;
            b = (b + rotateLeft32(sum, MD5_SHIFTS[i])) >>> 0;
            a = nextD;
        }

        a0 = (a0 + a) >>> 0;
        b0 = (b0 + b) >>> 0;
        c0 = (c0 + c) >>> 0;
        d0 = (d0 + d) >>> 0;
    };

    if (fullBytes > 0) {
        const inputView = new DataView(bytes.buffer, bytes.byteOffset, fullBytes);
        for (let offset = 0; offset < fullBytes; offset += 64) {
            processBlock(inputView, offset);
        }
    }

    for (let offset = 0; offset < tailLength; offset += 64) {
        processBlock(tailView, offset);
    }

    return (
        uint32ToLittleEndianHex(a0) +
        uint32ToLittleEndianHex(b0) +
        uint32ToLittleEndianHex(c0) +
        uint32ToLittleEndianHex(d0)
    );
}

/** Computes a Web Crypto SHA digest as a lowercase hex string. */
export async function computeWebCryptoHash(
    algorithm: WebCryptoHashAlgorithm,
    bytes: Uint8Array,
): Promise<string> {
    if (typeof globalThis.crypto === "undefined" || !globalThis.crypto.subtle) {
        throw new Error("Web Crypto API is unavailable in this environment");
    }
    const source: Uint8Array<ArrayBuffer> =
        bytes.buffer instanceof ArrayBuffer
            ? new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength)
            : new Uint8Array(bytes);
    const digest = await globalThis.crypto.subtle.digest(algorithm, source);
    return bytesToHex(new Uint8Array(digest));
}

/** Computes all 6 supported hashes for a byte array. */
export async function computeAllHashes(bytes: Uint8Array): Promise<HashDigestMap> {
    const [sha256, sha384, sha512, sha1] = await Promise.all([
        computeWebCryptoHash("SHA-256", bytes),
        computeWebCryptoHash("SHA-384", bytes),
        computeWebCryptoHash("SHA-512", bytes),
        computeWebCryptoHash("SHA-1", bytes),
    ]);

    return {
        "SHA-256": sha256,
        "SHA-512": sha512,
        "SHA-384": sha384,
        "SHA-1": sha1,
        MD5: computeMd5(bytes),
        CRC32: computeCrc32(bytes),
    };
}

/** Encodes text as UTF-8 and computes all supported hashes. */
export async function computeTextHashes(text: string): Promise<HashDigestMap> {
    const encoder = new TextEncoder();
    return computeAllHashes(encoder.encode(text));
}

/** Normalizes hex formatting according to the uppercase flag. */
export function formatDigest(hex: string, uppercase: boolean): string {
    return uppercase ? hex.toUpperCase() : hex.toLowerCase();
}

/** Compares an expected checksum string against a computed digest map. */
export function verifyExpectedChecksum(
    expected: string,
    digests: HashDigestMap | null | undefined,
): ChecksumVerification {
    const normalized = expected.trim().replace(/\s+/g, "").toLowerCase();
    if (!normalized || !digests) {
        return { status: "empty", matchedAlgorithm: null };
    }

    for (const algorithm of HASH_ALGORITHMS) {
        if (digests[algorithm].toLowerCase() === normalized) {
            return { status: "match", matchedAlgorithm: algorithm };
        }
    }

    return { status: "mismatch", matchedAlgorithm: null };
}

/** Formats all digests as newline-separated `ALGORITHM: digest` text for copying. */
export function formatAllDigestsText(digests: HashDigestMap, uppercase: boolean): string {
    return HASH_ALGORITHMS.map(
        (algorithm) => `${algorithm}: ${formatDigest(digests[algorithm], uppercase)}`,
    ).join("\n");
}
