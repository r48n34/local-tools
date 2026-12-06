import type {
    ParsedOtpAuthUri,
    TotpAlgorithm,
    TotpDigits,
    TotpOptions,
    TotpVerificationResult,
    TotpWindowCodes,
} from "../types/totp";

const BASE32_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";

const BASE32_LOOKUP: Record<string, number> = (() => {
    const map: Record<string, number> = {};
    for (let i = 0; i < BASE32_ALPHABET.length; i += 1) {
        map[BASE32_ALPHABET[i]] = i;
    }
    return map;
})();

export const DEFAULT_TOTP_ALGORITHM: TotpAlgorithm = "SHA-1";
export const DEFAULT_TOTP_DIGITS: TotpDigits = 6;
export const DEFAULT_TOTP_PERIOD = 30;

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

/** Normalizes and decodes an RFC 4648 Base32 secret string into raw bytes. */
export function decodeBase32(input: string): Uint8Array {
    const cleaned = input
        .trim()
        .toUpperCase()
        .replace(/[\s-]+/g, "")
        .replace(/=+$/g, "");
    if (!cleaned) {
        throw new Error("Secret key is empty.");
    }

    let bits = 0;
    let value = 0;
    const output: number[] = [];

    for (let i = 0; i < cleaned.length; i += 1) {
        const char = cleaned[i];
        const idx = BASE32_LOOKUP[char];
        if (idx === undefined) {
            throw new Error(`Invalid Base32 character "${char}" in secret key.`);
        }
        value = (value << 5) | idx;
        bits += 5;

        if (bits >= 8) {
            output.push((value >>> (bits - 8)) & 0xff);
            bits -= 8;
        }
    }

    if (output.length === 0) {
        throw new Error("Secret key is too short to decode.");
    }

    return new Uint8Array(output);
}

/** Encodes raw bytes as an unpadded RFC 4648 Base32 string. */
export function encodeBase32(bytes: Uint8Array): string {
    if (bytes.length === 0) {
        return "";
    }
    let bits = 0;
    let value = 0;
    let output = "";

    for (let i = 0; i < bytes.length; i += 1) {
        value = (value << 8) | bytes[i];
        bits += 8;

        while (bits >= 5) {
            output += BASE32_ALPHABET[(value >>> (bits - 5)) & 0x1f];
            bits -= 5;
        }
    }

    if (bits > 0) {
        output += BASE32_ALPHABET[(value << (5 - bits)) & 0x1f];
    }

    return output;
}

/** Generates a random RFC 4648 Base32 secret (default 160 bits / 32 chars). */
export function generateRandomSecret(byteLength = 20): string {
    const bytes = globalThis.crypto.getRandomValues(new Uint8Array(byteLength));
    return encodeBase32(bytes);
}

export function normalizeTotpAlgorithm(value?: string | null): TotpAlgorithm {
    const upper = (value ?? "").trim().toUpperCase().replace(/_/g, "-");
    if (upper === "SHA256" || upper === "SHA-256") {
        return "SHA-256";
    }
    if (upper === "SHA512" || upper === "SHA-512") {
        return "SHA-512";
    }
    return "SHA-1";
}

function algorithmToUriParam(algorithm: TotpAlgorithm): string {
    return algorithm.replace(/-/g, "");
}

/** Parses an `otpauth://totp/...` URI into normalized TOTP parameters. */
export function parseOtpAuthUri(rawUri: string): ParsedOtpAuthUri {
    const trimmed = rawUri.trim();
    if (!trimmed.toLowerCase().startsWith("otpauth://")) {
        throw new Error("URI must start with otpauth://");
    }

    let url: URL;
    try {
        url = new URL(trimmed);
    } catch {
        throw new Error("Invalid otpauth:// URI format.");
    }

    const type = url.hostname.toLowerCase();
    if (type !== "totp") {
        throw new Error(`Unsupported OTP type "${type}". Only TOTP URIs are supported.`);
    }

    const secret = url.searchParams.get("secret")?.trim() ?? "";
    if (!secret) {
        throw new Error("otpauth:// URI is missing the required secret parameter.");
    }
    // Validate Base32 secret immediately.
    decodeBase32(secret);

    const rawPath = url.pathname.replace(/^\/+/, "");
    const decodeSegment = (segment: string): string => {
        try {
            return decodeURIComponent(segment);
        } catch {
            throw new Error("Invalid percent-encoding in otpauth:// URI label.");
        }
    };

    let labelIssuer = "";
    let account = "";
    const literalColon = rawPath.indexOf(":");
    if (literalColon !== -1) {
        labelIssuer = decodeSegment(rawPath.slice(0, literalColon)).trim();
        account = decodeSegment(rawPath.slice(literalColon + 1)).trim();
    } else {
        const decodedLabel = decodeSegment(rawPath);
        const colonIndex = decodedLabel.indexOf(":");
        labelIssuer = colonIndex !== -1 ? decodedLabel.slice(0, colonIndex).trim() : "";
        account = (colonIndex !== -1 ? decodedLabel.slice(colonIndex + 1) : decodedLabel).trim();
    }
    const issuer = (url.searchParams.get("issuer") ?? labelIssuer).trim();

    const algorithm = normalizeTotpAlgorithm(url.searchParams.get("algorithm"));
    const digitsRaw = Number(url.searchParams.get("digits") ?? DEFAULT_TOTP_DIGITS);
    const digits: TotpDigits = digitsRaw === 8 ? 8 : 6;
    const periodRaw = Number(url.searchParams.get("period") ?? DEFAULT_TOTP_PERIOD);
    const period =
        Number.isFinite(periodRaw) && periodRaw >= 5 && periodRaw <= 300
            ? Math.round(periodRaw)
            : DEFAULT_TOTP_PERIOD;

    return {
        secret: secret.toUpperCase().replace(/[\s-]+/g, ""),
        issuer,
        account,
        algorithm,
        digits,
        period,
    };
}

/** Builds a standard `otpauth://totp/...` URI from TOTP parameters. */
export function buildOtpAuthUri(params: {
    secret: string;
    issuer?: string;
    account?: string;
    algorithm?: TotpAlgorithm;
    digits?: TotpDigits;
    period?: number;
}): string {
    const cleanSecret = params.secret
        .trim()
        .toUpperCase()
        .replace(/[\s-]+/g, "");
    const issuer = (params.issuer ?? "").trim();
    const account = (params.account ?? "account").trim() || "account";
    const algorithm = params.algorithm ?? DEFAULT_TOTP_ALGORITHM;
    const digits = params.digits ?? DEFAULT_TOTP_DIGITS;
    const period = params.period ?? DEFAULT_TOTP_PERIOD;

    const label = issuer
        ? `${encodeURIComponent(issuer)}:${encodeURIComponent(account)}`
        : encodeURIComponent(account);

    const query = new URLSearchParams();
    query.set("secret", cleanSecret);
    if (issuer) {
        query.set("issuer", issuer);
    }
    query.set("algorithm", algorithmToUriParam(algorithm));
    query.set("digits", String(digits));
    query.set("period", String(period));

    return `otpauth://totp/${label}?${query.toString()}`;
}

function counterToBytes(counter: number): Uint8Array {
    const buffer = new Uint8Array(8);
    let remaining = Math.floor(counter);
    for (let i = 7; i >= 0; i -= 1) {
        buffer[i] = remaining & 0xff;
        remaining = Math.floor(remaining / 256);
    }
    return buffer;
}

/** Computes an RFC 4226 HOTP code for the given secret bytes and 64-bit counter. */
export async function generateHotp(
    secretBytes: Uint8Array,
    counter: number,
    options?: Pick<TotpOptions, "algorithm" | "digits">,
): Promise<string> {
    if (!Number.isInteger(counter) || counter < 0) {
        throw new Error("Counter must be a non-negative integer.");
    }

    const subtle = requireSubtleCrypto();
    const algorithm = options?.algorithm ?? DEFAULT_TOTP_ALGORITHM;
    const digits = options?.digits ?? DEFAULT_TOTP_DIGITS;

    const key = await subtle.importKey(
        "raw",
        toArrayBuffer(secretBytes),
        {
            name: "HMAC",
            hash: { name: algorithm },
        },
        false,
        ["sign"],
    );

    const hmacBuffer = await subtle.sign("HMAC", key, toArrayBuffer(counterToBytes(counter)));
    const hmac = new Uint8Array(hmacBuffer);
    const offset = hmac[hmac.length - 1] & 0x0f;

    const binaryCode =
        ((hmac[offset] & 0x7f) << 24) |
        ((hmac[offset + 1] & 0xff) << 16) |
        ((hmac[offset + 2] & 0xff) << 8) |
        (hmac[offset + 3] & 0xff);

    const modulo = 10 ** digits;
    return String(binaryCode % modulo).padStart(digits, "0");
}

/** Computes an RFC 6238 TOTP code for a Base32 secret at the given Unix timestamp (ms). */
export async function generateTotp(
    secretBase32: string,
    timestampMs = Date.now(),
    options?: TotpOptions,
): Promise<string> {
    const period = options?.period ?? DEFAULT_TOTP_PERIOD;
    if (!Number.isFinite(period) || period <= 0) {
        throw new Error("Period must be a positive number of seconds.");
    }

    const secretBytes = decodeBase32(secretBase32);
    const counter = Math.floor(timestampMs / 1000 / period);
    return generateHotp(secretBytes, counter, options);
}

/** Generates previous, current, and next TOTP codes along with remaining countdown seconds. */
export async function generateTotpWindow(
    secretBase32: string,
    timestampMs = Date.now(),
    options?: TotpOptions,
): Promise<TotpWindowCodes> {
    const period = options?.period ?? DEFAULT_TOTP_PERIOD;
    if (!Number.isFinite(period) || period <= 0) {
        throw new Error("Period must be a positive number of seconds.");
    }

    const secretBytes = decodeBase32(secretBase32);
    const unixSeconds = Math.floor(timestampMs / 1000);
    const counter = Math.floor(unixSeconds / period);
    const elapsedInStep = unixSeconds % period;
    const remainingSeconds = period - elapsedInStep;

    const [previous, current, next] = await Promise.all([
        counter > 0
            ? generateHotp(secretBytes, counter - 1, options)
            : Promise.resolve("-".repeat(options?.digits ?? DEFAULT_TOTP_DIGITS)),
        generateHotp(secretBytes, counter, options),
        generateHotp(secretBytes, counter + 1, options),
    ]);

    return {
        previous,
        current,
        next,
        counter,
        period,
        remainingSeconds,
    };
}

/** Checks a user-entered code against the current and ±1 adjacent TOTP steps. */
export function verifyTotpCode(
    candidate: string,
    windowCodes: TotpWindowCodes | null | undefined,
): TotpVerificationResult {
    const normalized = candidate.replace(/[\s-]+/g, "");
    if (!normalized) {
        return { status: "empty", stepOffset: null };
    }
    if (!windowCodes) {
        return { status: "mismatch", stepOffset: null };
    }
    if (normalized === windowCodes.current) {
        return { status: "match", stepOffset: 0 };
    }
    if (normalized === windowCodes.previous) {
        return { status: "match", stepOffset: -1 };
    }
    if (normalized === windowCodes.next) {
        return { status: "match", stepOffset: 1 };
    }
    return { status: "mismatch", stepOffset: null };
}

/** Inserts a readable middle space in 6-digit (`123 456`) or 8-digit (`1234 5678`) codes. */
export function formatTotpCode(code: string): string {
    const half = Math.floor(code.length / 2);
    if (half <= 0) {
        return code;
    }
    return `${code.slice(0, half)} ${code.slice(half)}`;
}
