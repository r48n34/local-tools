export type EncryptedFileMeta = {
    name?: string;
    type?: string;
};

export type EncryptOptions = {
    iterations?: number;
};

export type EncryptedPayloadHeader = {
    version: number;
    iterations: number;
    meta: EncryptedFileMeta;
    saltByteLength: number;
    ivByteLength: number;
    ciphertextByteLength: number;
};

export type DecryptedBytesResult = {
    data: Uint8Array;
    meta: EncryptedFileMeta;
    iterations: number;
};

export type PassphraseStrength = {
    label: "Weak" | "Fair" | "Good" | "Strong";
    color: "red" | "orange" | "blue" | "teal";
    score: number;
};
