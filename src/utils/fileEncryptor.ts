import type {
    DecryptedBytesResult,
    EncryptedFileMeta,
    EncryptedPayloadHeader,
    EncryptOptions,
    PassphraseStrength,
} from "../types/fileEncryptor";

// Binary envelope layout (LENC v1):
// [0..3]   ASCII magic "LENC"
// [4]      Version byte (1)
// [5..8]   PBKDF2 iterations (uint32 big-endian)
// [9..24]  Salt (16 bytes)
// [25..36] AES-GCM IV (12 bytes)
// [37..38] Metadata JSON byte length (uint16 big-endian)
// [39..39+metaLen) UTF-8 JSON metadata ({ name?, type? })
// [39+metaLen..]   AES-256-GCM ciphertext + 16-byte auth tag
// The entire header + metadata slice is authenticated via AES-GCM additionalData.

const MAGIC = new Uint8Array([0x4c, 0x45, 0x4e, 0x43]); // "LENC"
const ENVELOPE_VERSION = 1;
const SALT_BYTES = 16;
const IV_BYTES = 12;
const FIXED_HEADER_BYTES = 4 + 1 + 4 + SALT_BYTES + IV_BYTES + 2; // 39 bytes
const GCM_TAG_BYTES = 16;

export const DEFAULT_PBKDF2_ITERATIONS = 310_000;
export const MIN_PBKDF2_ITERATIONS = 10_000;
export const MAX_PBKDF2_ITERATIONS = 5_000_000;

export const ARMOR_HEADER = "-----BEGIN LOCAL-TOOLS ENCRYPTED MESSAGE-----";
export const ARMOR_FOOTER = "-----END LOCAL-TOOLS ENCRYPTED MESSAGE-----";

const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder("utf-8", { fatal: true });

function requireSubtleCrypto(): SubtleCrypto {
    if (typeof globalThis.crypto === "undefined" || !globalThis.crypto.subtle) {
        throw new Error("Web Crypto API is unavailable in this environment.");
    }
    return globalThis.crypto.subtle;
}

function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
    const copy = new Uint8Array(bytes.byteLength);
    copy.set(bytes);
    return copy.buffer;
}

async function deriveAesKey(
    passphrase: string,
    salt: Uint8Array,
    iterations: number,
    usage: KeyUsage[],
): Promise<CryptoKey> {
    const subtle = requireSubtleCrypto();
    const keyMaterial = await subtle.importKey(
        "raw",
        toArrayBuffer(textEncoder.encode(passphrase)),
        "PBKDF2",
        false,
        ["deriveKey"],
    );

    return subtle.deriveKey(
        {
            name: "PBKDF2",
            hash: "SHA-256",
            salt: toArrayBuffer(salt),
            iterations,
        },
        keyMaterial,
        {
            name: "AES-GCM",
            length: 256,
        },
        false,
        usage,
    );
}

function encodeMetadata(meta?: EncryptedFileMeta): Uint8Array {
    if (!meta) {
        return new Uint8Array(0);
    }
    const cleaned: EncryptedFileMeta = {};
    if (meta.name && meta.name.trim()) {
        cleaned.name = meta.name.trim();
    }
    if (meta.type && meta.type.trim()) {
        cleaned.type = meta.type.trim();
    }
    if (!cleaned.name && !cleaned.type) {
        return new Uint8Array(0);
    }
    const encoded = textEncoder.encode(JSON.stringify(cleaned));
    if (encoded.byteLength > 0xffff) {
        throw new Error("File metadata is too large to encode.");
    }
    return encoded;
}

function parseMetadata(metaBytes: Uint8Array): EncryptedFileMeta {
    if (metaBytes.byteLength === 0) {
        return {};
    }
    try {
        const parsed: unknown = JSON.parse(textDecoder.decode(metaBytes));
        if (!parsed || typeof parsed !== "object") {
            return {};
        }
        const record = parsed as Record<string, unknown>;
        return {
            ...(typeof record.name === "string" ? { name: record.name } : {}),
            ...(typeof record.type === "string" ? { type: record.type } : {}),
        };
    } catch {
        throw new Error("Encrypted header metadata is corrupted.");
    }
}

function parseHeaderParts(envelope: Uint8Array): {
    version: number;
    iterations: number;
    salt: Uint8Array;
    iv: Uint8Array;
    meta: EncryptedFileMeta;
    aad: Uint8Array;
    ciphertext: Uint8Array;
} {
    if (envelope.byteLength < FIXED_HEADER_BYTES + GCM_TAG_BYTES) {
        throw new Error("Invalid encrypted payload: data is too short.");
    }

    for (let i = 0; i < MAGIC.length; i += 1) {
        if (envelope[i] !== MAGIC[i]) {
            throw new Error(
                "Unrecognized encrypted format. Only Local Tools (LENC) payloads are supported.",
            );
        }
    }

    const version = envelope[4];
    if (version !== ENVELOPE_VERSION) {
        throw new Error(`Unsupported encrypted format version (${version}).`);
    }

    const view = new DataView(envelope.buffer, envelope.byteOffset, envelope.byteLength);
    const iterations = view.getUint32(5, false);
    if (iterations < MIN_PBKDF2_ITERATIONS || iterations > MAX_PBKDF2_ITERATIONS) {
        throw new Error("Encrypted payload has an invalid PBKDF2 iteration count.");
    }

    const saltStart = 9;
    const ivStart = saltStart + SALT_BYTES;
    const metaLenOffset = ivStart + IV_BYTES;
    const metaLength = view.getUint16(metaLenOffset, false);
    const ciphertextStart = FIXED_HEADER_BYTES + metaLength;

    if (envelope.byteLength < ciphertextStart + GCM_TAG_BYTES) {
        throw new Error("Invalid encrypted payload: truncated metadata or ciphertext.");
    }

    const salt = envelope.subarray(saltStart, ivStart);
    const iv = envelope.subarray(ivStart, metaLenOffset);
    const metaBytes = envelope.subarray(FIXED_HEADER_BYTES, ciphertextStart);
    const meta = parseMetadata(metaBytes);
    const aad = envelope.subarray(0, ciphertextStart);
    const ciphertext = envelope.subarray(ciphertextStart);

    return {
        version,
        iterations,
        salt,
        iv,
        meta,
        aad,
        ciphertext,
    };
}

/** Inspects non-secret header fields of a LENC encrypted binary payload. */
export function inspectEnvelope(envelope: Uint8Array): EncryptedPayloadHeader {
    const parts = parseHeaderParts(envelope);
    return {
        version: parts.version,
        iterations: parts.iterations,
        meta: parts.meta,
        saltByteLength: parts.salt.byteLength,
        ivByteLength: parts.iv.byteLength,
        ciphertextByteLength: parts.ciphertext.byteLength,
    };
}

/** Encrypts raw bytes into a self-describing authenticated LENC v1 binary envelope. */
export async function encryptBytes(
    plaintext: Uint8Array,
    passphrase: string,
    meta?: EncryptedFileMeta,
    options?: EncryptOptions,
): Promise<Uint8Array> {
    if (!passphrase) {
        throw new Error("Please enter a passphrase.");
    }

    const subtle = requireSubtleCrypto();
    const iterations = options?.iterations ?? DEFAULT_PBKDF2_ITERATIONS;
    if (
        !Number.isInteger(iterations) ||
        iterations < MIN_PBKDF2_ITERATIONS ||
        iterations > MAX_PBKDF2_ITERATIONS
    ) {
        throw new Error(
            `PBKDF2 iterations must be between ${MIN_PBKDF2_ITERATIONS} and ${MAX_PBKDF2_ITERATIONS}.`,
        );
    }

    const salt = globalThis.crypto.getRandomValues(new Uint8Array(SALT_BYTES));
    const iv = globalThis.crypto.getRandomValues(new Uint8Array(IV_BYTES));
    const metaBytes = encodeMetadata(meta);

    const headerLength = FIXED_HEADER_BYTES + metaBytes.byteLength;
    const header = new Uint8Array(headerLength);
    header.set(MAGIC, 0);
    header[4] = ENVELOPE_VERSION;
    const headerView = new DataView(header.buffer);
    headerView.setUint32(5, iterations, false);
    header.set(salt, 9);
    header.set(iv, 9 + SALT_BYTES);
    headerView.setUint16(9 + SALT_BYTES + IV_BYTES, metaBytes.byteLength, false);
    header.set(metaBytes, FIXED_HEADER_BYTES);

    const key = await deriveAesKey(passphrase, salt, iterations, ["encrypt"]);
    const encryptedBuffer = await subtle.encrypt(
        {
            name: "AES-GCM",
            iv: toArrayBuffer(iv),
            additionalData: toArrayBuffer(header),
        },
        key,
        toArrayBuffer(plaintext),
    );

    const ciphertext = new Uint8Array(encryptedBuffer);
    const result = new Uint8Array(header.byteLength + ciphertext.byteLength);
    result.set(header, 0);
    result.set(ciphertext, header.byteLength);
    return result;
}

/** Decrypts and verifies a LENC v1 binary envelope. */
export async function decryptBytes(
    envelope: Uint8Array,
    passphrase: string,
): Promise<DecryptedBytesResult> {
    if (!passphrase) {
        throw new Error("Please enter a passphrase.");
    }

    const subtle = requireSubtleCrypto();
    const parts = parseHeaderParts(envelope);
    const key = await deriveAesKey(passphrase, parts.salt, parts.iterations, ["decrypt"]);

    try {
        const plainBuffer = await subtle.decrypt(
            {
                name: "AES-GCM",
                iv: toArrayBuffer(parts.iv),
                additionalData: toArrayBuffer(parts.aad),
            },
            key,
            toArrayBuffer(parts.ciphertext),
        );

        return {
            data: new Uint8Array(plainBuffer),
            meta: parts.meta,
            iterations: parts.iterations,
        };
    } catch {
        throw new Error(
            "Decryption failed. Check that your passphrase is correct and the data was not modified.",
        );
    }
}

export function bytesToBase64(bytes: Uint8Array): string {
    const chunkSize = 0x8000;
    const parts: string[] = [];
    for (let i = 0; i < bytes.length; i += chunkSize) {
        const slice = bytes.subarray(i, i + chunkSize);
        parts.push(String.fromCharCode(...slice));
    }
    return btoa(parts.join(""));
}

export function base64ToBytes(base64: string): Uint8Array {
    const normalized = base64.replace(/\s+/g, "");
    if (!normalized) {
        throw new Error("Encrypted text is empty.");
    }
    try {
        const binary = atob(normalized);
        const bytes = new Uint8Array(binary.length);
        for (let i = 0; i < binary.length; i += 1) {
            bytes[i] = binary.charCodeAt(i);
        }
        return bytes;
    } catch {
        throw new Error("Invalid Base64 encoding in encrypted text.");
    }
}

export function formatArmoredMessage(envelope: Uint8Array): string {
    const base64 = bytesToBase64(envelope);
    const lines = base64.match(/.{1,64}/g) ?? [];
    return [ARMOR_HEADER, ...lines, ARMOR_FOOTER].join("\n");
}

export function parseArmoredMessage(input: string): Uint8Array {
    const trimmed = input.trim();
    if (!trimmed) {
        throw new Error("Please paste an encrypted message.");
    }

    const headerIndex = trimmed.indexOf(ARMOR_HEADER);
    const footerIndex = trimmed.indexOf(ARMOR_FOOTER);

    if (headerIndex !== -1 || footerIndex !== -1) {
        if (headerIndex === -1 || footerIndex === -1 || footerIndex <= headerIndex) {
            throw new Error("Encrypted message armor header or footer is incomplete.");
        }
        const body = trimmed.slice(headerIndex + ARMOR_HEADER.length, footerIndex);
        return base64ToBytes(body);
    }

    return base64ToBytes(trimmed);
}

/** Encrypts UTF-8 text into a PEM-style armored Local Tools encrypted message. */
export async function encryptText(
    text: string,
    passphrase: string,
    options?: EncryptOptions,
): Promise<string> {
    const envelope = await encryptBytes(textEncoder.encode(text), passphrase, undefined, options);
    return formatArmoredMessage(envelope);
}

/** Decrypts an armored (or raw Base64) Local Tools encrypted message back to UTF-8 text. */
export async function decryptText(armoredOrBase64: string, passphrase: string): Promise<string> {
    const envelope = parseArmoredMessage(armoredOrBase64);
    const { data } = await decryptBytes(envelope, passphrase);
    try {
        return textDecoder.decode(data);
    } catch {
        throw new Error("Decrypted payload is binary data, not valid UTF-8 text.");
    }
}

/** Generates a strong random passphrase using Web Crypto random values. */
export function generateRandomPassphrase(length = 24): string {
    const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789!@#$%^&*-_";
    const limit = 256 - (256 % alphabet.length);
    let result = "";
    while (result.length < length) {
        const buffer = globalThis.crypto.getRandomValues(new Uint8Array(length * 2));
        for (let i = 0; i < buffer.length && result.length < length; i += 1) {
            if (buffer[i] < limit) {
                result += alphabet[buffer[i] % alphabet.length];
            }
        }
    }
    return result;
}

/** Lightweight local passphrase strength heuristic for visual feedback. */
export function evaluatePassphraseStrength(passphrase: string): PassphraseStrength {
    if (!passphrase) {
        return { label: "Weak", color: "red", score: 0 };
    }
    let score = 0;
    if (passphrase.length >= 8) score += 20;
    if (passphrase.length >= 12) score += 20;
    if (passphrase.length >= 16) score += 15;
    if (/[a-z]/.test(passphrase)) score += 10;
    if (/[A-Z]/.test(passphrase)) score += 10;
    if (/\d/.test(passphrase)) score += 10;
    if (/[^A-Za-z0-9]/.test(passphrase)) score += 15;

    if (score >= 80) return { label: "Strong", color: "teal", score: 100 };
    if (score >= 60) return { label: "Good", color: "blue", score: 75 };
    if (score >= 40) return { label: "Fair", color: "orange", score: 50 };
    return { label: "Weak", color: "red", score: Math.max(15, score) };
}

/** Suggests an output filename when decrypting an uploaded `.enc` file. */
export function resolveDecryptedFileName(
    uploadedFileName: string,
    meta: EncryptedFileMeta,
): string {
    if (meta.name && meta.name.trim()) {
        return meta.name.trim();
    }
    if (uploadedFileName.toLowerCase().endsWith(".enc") && uploadedFileName.length > 4) {
        return uploadedFileName.slice(0, -4);
    }
    return `${uploadedFileName}.decrypted`;
}
