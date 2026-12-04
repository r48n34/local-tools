export type HashAlgorithm = "SHA-256" | "SHA-384" | "SHA-512" | "SHA-1" | "MD5" | "CRC32";

export type WebCryptoHashAlgorithm = "SHA-1" | "SHA-256" | "SHA-384" | "SHA-512";

export type HashDigestMap = Record<HashAlgorithm, string>;

export interface ChecksumVerification {
    status: "empty" | "match" | "mismatch";
    matchedAlgorithm: HashAlgorithm | null;
}

export interface FileHashEntry {
    id: string;
    name: string;
    size: number;
    status: "hashing" | "done" | "error";
    digests?: HashDigestMap;
    error?: string;
}
