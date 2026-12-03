/** How jsQR should treat inverted (light-on-dark) codes. */
export type QrScanInversion = "dontInvert" | "onlyInvert" | "attemptBoth" | "invertFirst";

/** Message posted from the page to the decoding worker. */
export type QrScanRequest = {
    id: number;
    width: number;
    height: number;
    /** RGBA pixels, transferred so the worker can decode without copying. */
    buffer: ArrayBuffer;
    inversionAttempts: QrScanInversion;
};

/** Message posted back by the decoding worker. */
export type QrScanReply = {
    id: number;
    data: string;
    durationMs: number;
    error?: string;
};

/** One decode pass at a given image size. */
export type QrScanPass = {
    width: number;
    height: number;
    durationMs: number;
    inversionAttempts: QrScanInversion;
};

export type QrScanResult = {
    /** Decoded payload, empty when nothing was found. */
    data: string;
    found: boolean;
    /** Wall clock time for the whole pipeline, including the image decode. */
    durationMs: number;
    passes: QrScanPass[];
    /** Size of the image that produced the result (or the first pass on failure). */
    width: number;
    height: number;
    sourceWidth: number;
    sourceHeight: number;
};

export type QrScanOptions = {
    /** Largest side of the first (fast) pass. */
    maxDimension?: number;
    /** Largest side of the fallback pass used when the fast pass finds nothing. */
    fallbackDimension?: number;
};
