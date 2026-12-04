import type { MediaEngine, MediaEngineRunOptions } from "../types/media.ts";
import { sourceExtension } from "./mediaFiles.ts";

export const FFMPEG_CORE_URL = "/ffmpeg/ffmpeg-core.js";
export const FFMPEG_WASM_URL = "/ffmpeg/ffmpeg-core.wasm";

const INPUT_DIR = "/input";
const MAX_LOG_LINES = 300;

export interface MediaEngineOptions {
    files: File[];
    signal: AbortSignal;
    onLog?: (line: string) => void;
}

function abortError() {
    return new DOMException("The media operation was cancelled", "AbortError");
}

function clamp01(value: number) {
    if (!Number.isFinite(value)) {
        return 0;
    }
    return Math.min(1, Math.max(0, value));
}

/**
 * Boots one ffmpeg.wasm worker and mounts the given files read-only into
 * /input. The caller owns every output path and must dispose the engine.
 */
export async function createMediaEngine({
    files,
    signal,
    onLog,
}: MediaEngineOptions): Promise<MediaEngine> {
    const { FFmpeg: FFmpegConstructor, FFFSType } = await import("@ffmpeg/ffmpeg");
    const ffmpeg = new FFmpegConstructor();
    const logs: string[] = [];
    let mounted = false;
    let disposed = false;

    const handleAbort = () => ffmpeg.terminate();
    const handleLog = (event: { message: string }) => {
        logs.push(event.message);
        if (logs.length > MAX_LOG_LINES) {
            logs.shift();
        }
        onLog?.(event.message);
    };

    signal.addEventListener("abort", handleAbort, { once: true });

    let inputPaths: string[];
    try {
        await ffmpeg.load({ coreURL: FFMPEG_CORE_URL, wasmURL: FFMPEG_WASM_URL }, { signal });
        if (signal.aborted) {
            throw abortError();
        }

        ffmpeg.on("log", handleLog);
        await ffmpeg.createDir(INPUT_DIR);
        const mountedFiles = files.map((file, index) => {
            const name = `input-${index}${sourceExtension(file.name)}`;
            return new File([file], name, { type: file.type });
        });
        inputPaths = mountedFiles.map((file) => `${INPUT_DIR}/${file.name}`);
        await ffmpeg.mount(FFFSType.WORKERFS, { files: mountedFiles }, INPUT_DIR);
        mounted = true;
    } catch (error) {
        signal.removeEventListener("abort", handleAbort);
        ffmpeg.off("log", handleLog);
        if (!signal.aborted) {
            ffmpeg.terminate();
        }
        throw error;
    }

    async function readBytes(path: string): Promise<Uint8Array> {
        const data = await ffmpeg.readFile(path);
        if (typeof data === "string") {
            throw new Error("FFmpeg returned text instead of binary data");
        }
        return data;
    }

    return {
        ffmpeg,
        inputPaths,
        logs,
        clearLogs() {
            logs.length = 0;
        },
        async run(args: string[], options: MediaEngineRunOptions = {}) {
            const { duration, onProgress } = options;
            let handleProgress: ((event: { progress: number; time: number }) => void) | null = null;

            if (duration && duration > 0 && onProgress) {
                handleProgress = (event) => {
                    // ffmpeg.wasm reports the encoded time in microseconds.
                    const ratio =
                        event.time > 0 ? event.time / 1_000_000 / duration : event.progress;
                    onProgress(clamp01(ratio));
                };
                ffmpeg.on("progress", handleProgress);
            }

            try {
                return await ffmpeg.exec(args, -1, { signal });
            } catch {
                if (signal.aborted) {
                    throw abortError();
                }
                return 1;
            } finally {
                if (handleProgress) {
                    ffmpeg.off("progress", handleProgress);
                }
            }
        },
        readBytes,
        async deleteFile(path: string) {
            await ffmpeg.deleteFile(path).catch(() => undefined);
        },
        async listDir(path: string) {
            return ffmpeg.listDir(path);
        },
        async dispose() {
            if (disposed) {
                return;
            }
            disposed = true;
            signal.removeEventListener("abort", handleAbort);
            ffmpeg.off("log", handleLog);
            if (signal.aborted) {
                return;
            }
            if (mounted) {
                await ffmpeg.unmount(INPUT_DIR).catch(() => undefined);
            }
            ffmpeg.terminate();
        },
    };
}
