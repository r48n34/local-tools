import jsQR from "jsqr";

import type { QrScanReply, QrScanRequest } from "../types/qrScan";

/**
 * QR decoding runs in this worker so a large photo never blocks the UI thread.
 * jsQR lives in this chunk only, keeping it out of the page bundle.
 */
self.onmessage = (event: MessageEvent<QrScanRequest>) => {
    const { id, width, height, buffer, inversionAttempts } = event.data;
    const startedAt = performance.now();

    try {
        const code = jsQR(new Uint8ClampedArray(buffer), width, height, { inversionAttempts });
        const reply: QrScanReply = {
            id,
            data: code ? code.data : "",
            durationMs: performance.now() - startedAt,
        };
        self.postMessage(reply);
    } catch (error) {
        const reply: QrScanReply = {
            id,
            data: "",
            durationMs: performance.now() - startedAt,
            error: error instanceof Error ? error.message : "QR decoding failed",
        };
        self.postMessage(reply);
    }
};
