import assert from "node:assert/strict";
import { describe, test } from "vitest";
import {
    buildRecordingFileName,
    clampTrimRange,
    encodePcmToWav,
    extractWaveformPeaks,
    formatRecordingClock,
    normalizeMediaDevices,
    pickSupportedRecordingMimeType,
    recordingExtensionFromMime,
    sliceAudioBufferData,
} from "../src/utils/voiceRecorderUtils.ts";

describe("voiceRecorderUtils", () => {
    test("pickSupportedRecordingMimeType picks the highest-priority supported MIME", () => {
        const mime = pickSupportedRecordingMimeType(
            (candidate) => candidate === "audio/mp4" || candidate === "audio/ogg",
        );
        assert.equal(mime, "audio/mp4");
        assert.equal(
            pickSupportedRecordingMimeType(() => false),
            "",
        );
        assert.equal(pickSupportedRecordingMimeType(undefined), "");
    });

    test("recordingExtensionFromMime maps common audio container MIME types", () => {
        assert.equal(recordingExtensionFromMime("audio/webm;codecs=opus"), "webm");
        assert.equal(recordingExtensionFromMime("audio/ogg;codecs=opus"), "ogg");
        assert.equal(recordingExtensionFromMime("audio/mp4"), "m4a");
        assert.equal(recordingExtensionFromMime("audio/wav"), "wav");
    });

    test("clampTrimRange enforces bounds and minimum 0.1s duration", () => {
        assert.deepEqual(clampTrimRange(-2, 100, 10), { start: 0, end: 10 });
        assert.deepEqual(clampTrimRange(2, 5, 10), { start: 2, end: 5 });

        const narrow = clampTrimRange(5, 5.01, 10);
        assert.ok(narrow.end - narrow.start >= 0.0999);
        assert.deepEqual(clampTrimRange(0, 1, 0), { start: 0, end: 0 });
    });

    test("sliceAudioBufferData slices multi-channel PCM by seconds", () => {
        const left = new Float32Array([0, 0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9]);
        const right = new Float32Array([1, 0.9, 0.8, 0.7, 0.6, 0.5, 0.4, 0.3, 0.2, 0.1]);

        const sliced = sliceAudioBufferData([left, right], 10, 0.2, 0.6);
        assert.equal(sliced.length, 2);
        assert.equal(sliced[0].length, 4);
        assert.ok(Math.abs(sliced[0][0] - 0.2) < 1e-6);
        assert.ok(Math.abs(sliced[1][0] - 0.8) < 1e-6);
    });

    test("encodePcmToWav produces a valid 44-byte RIFF/WAVE header and 16-bit PCM payload", () => {
        const mono = new Float32Array([0, 0.5, -0.5, 1, -1]);
        const wav = encodePcmToWav([mono], 16000);
        const view = new DataView(wav.buffer, wav.byteOffset, wav.byteLength);

        assert.equal(wav.byteLength, 44 + mono.length * 2);
        assert.equal(String.fromCharCode(...wav.slice(0, 4)), "RIFF");
        assert.equal(String.fromCharCode(...wav.slice(8, 12)), "WAVE");
        assert.equal(String.fromCharCode(...wav.slice(12, 16)), "fmt ");
        assert.equal(String.fromCharCode(...wav.slice(36, 40)), "data");
        assert.equal(view.getUint16(20, true), 1); // PCM
        assert.equal(view.getUint16(22, true), 1); // mono
        assert.equal(view.getUint32(24, true), 16000);
        assert.equal(view.getUint16(34, true), 16); // 16-bit
        assert.equal(view.getUint32(40, true), mono.length * 2);
        assert.equal(view.getInt16(44, true), 0);
        assert.equal(view.getInt16(50, true), 32767);
        assert.equal(view.getInt16(52, true), -32768);
    });

    test("extractWaveformPeaks normalizes peaks to [0, 1]", () => {
        const samples = new Float32Array([0.1, -0.2, 0.5, -0.4, 0.25, 0.1]);
        const peaks = extractWaveformPeaks(samples, 3);
        assert.equal(peaks.length, 3);
        assert.ok(Math.abs(peaks[0] - 0.4) < 1e-5);
        assert.ok(Math.abs(peaks[1] - 1) < 1e-5);
        assert.ok(Math.abs(peaks[2] - 0.5) < 1e-5);
    });

    test("formatRecordingClock and buildRecordingFileName format values cleanly", () => {
        assert.equal(formatRecordingClock(0), "00:00.0");
        assert.equal(formatRecordingClock(65.43), "01:05.4");
        assert.equal(formatRecordingClock(3661.2), "01:01:01.2");

        const date = new Date(2026, 11, 5, 8, 9, 7);
        assert.equal(buildRecordingFileName("mp3", date), "voice-20261205-080907.mp3");
        assert.equal(buildRecordingFileName(".wav", date), "voice-20261205-080907.wav");
    });

    test("normalizeMediaDevices skips empty or duplicate deviceIds and fills fallback labels", () => {
        const raw = [
            { kind: "audioinput", deviceId: "", label: "" },
            { kind: "audioinput", deviceId: "   ", label: "Blank ID" },
            { kind: "audioinput", deviceId: "mic-1", label: "USB Mic" },
            { kind: "audioinput", deviceId: "mic-1", label: "USB Mic duplicate" },
            { kind: "audioinput", deviceId: "mic-2", label: "   " },
            { kind: "audiooutput", deviceId: "spk-1", label: "Speaker" },
            { kind: "videoinput", deviceId: "", label: "" },
            { kind: "videoinput", deviceId: "cam-1", label: "Webcam HD" },
            { kind: "videoinput", deviceId: "cam-1", label: "Webcam HD dup" },
        ] as MediaDeviceInfo[];

        assert.deepEqual(normalizeMediaDevices(raw, "audioinput", "Microphone"), [
            { deviceId: "mic-1", label: "USB Mic" },
            { deviceId: "mic-2", label: "Microphone 2" },
        ]);
        assert.deepEqual(normalizeMediaDevices(raw, "videoinput", "Camera"), [
            { deviceId: "cam-1", label: "Webcam HD" },
        ]);
    });
});
