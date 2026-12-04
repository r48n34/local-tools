import assert from "node:assert/strict";
import { afterEach, test, vi } from "vitest";
import { playSpinSound, playWinnerSound } from "../src/utils/luckyDrawAudio.ts";

interface FakeOscillator {
    frequency: { value: number };
    type: string;
    connect: ReturnType<typeof vi.fn>;
    start: ReturnType<typeof vi.fn>;
    stop: ReturnType<typeof vi.fn>;
}

interface FakeGain {
    gain: {
        setValueAtTime: ReturnType<typeof vi.fn>;
        exponentialRampToValueAtTime: ReturnType<typeof vi.fn>;
    };
    connect: ReturnType<typeof vi.fn>;
}

function installAudioContext(currentTime = 10) {
    const oscillators: FakeOscillator[] = [];
    const gains: FakeGain[] = [];
    const destinationNode = { kind: "destination" };
    const closeMock = vi.fn();
    let contextCount = 0;

    class FakeAudioContext {
        readonly destination = destinationNode;
        readonly currentTime = currentTime;
        readonly close = closeMock;

        constructor() {
            contextCount += 1;
        }

        createOscillator(): FakeOscillator {
            const oscillator: FakeOscillator = {
                frequency: { value: 0 },
                type: "sine",
                connect: vi.fn((node: unknown) => node),
                start: vi.fn(),
                stop: vi.fn(),
            };
            oscillators.push(oscillator);
            return oscillator;
        }

        createGain(): FakeGain {
            const gain: FakeGain = {
                gain: {
                    setValueAtTime: vi.fn(),
                    exponentialRampToValueAtTime: vi.fn(),
                },
                connect: vi.fn((node: unknown) => node),
            };
            gains.push(gain);
            return gain;
        }
    }

    vi.stubGlobal("AudioContext", FakeAudioContext);
    return {
        oscillators,
        gains,
        destination: destinationNode,
        close: closeMock,
        contextCount: () => contextCount,
    };
}

/** Captures window.setTimeout callbacks so tests can flush the scheduled close. */
function captureWindowTimeout() {
    const scheduled: Array<{ handler: () => void; delay: number }> = [];
    vi.spyOn(window, "setTimeout").mockImplementation(((handler: TimerHandler, delay?: number) => {
        if (typeof handler !== "function") {
            throw new Error("expected a timer callback");
        }
        scheduled.push({ handler: handler as () => void, delay: delay ?? 0 });
        return scheduled.length;
    }) as typeof window.setTimeout);
    return scheduled;
}

function assertTone(
    oscillator: FakeOscillator,
    gain: FakeGain,
    destination: object,
    note: { frequency: number; delay: number; duration: number; volume: number },
    now: number,
) {
    const start = now + note.delay;
    assert.equal(oscillator.frequency.value, note.frequency);
    assert.equal(oscillator.type, "sine");
    assert.deepEqual(oscillator.connect.mock.calls, [[gain]]);
    assert.deepEqual(oscillator.start.mock.calls, [[start]]);
    assert.deepEqual(oscillator.stop.mock.calls, [[start + note.duration + 0.02]]);
    assert.deepEqual(gain.gain.setValueAtTime.mock.calls, [[0.0001, start]]);
    assert.deepEqual(gain.gain.exponentialRampToValueAtTime.mock.calls, [
        [note.volume, start + 0.02],
        [0.0001, start + note.duration],
    ]);
    assert.deepEqual(gain.connect.mock.calls, [[destination]]);
}

afterEach(() => {
    vi.unstubAllGlobals();
});

test("playSpinSound schedules two short ascending blips on a single context", () => {
    const audio = installAudioContext(5);

    playSpinSound();

    assert.equal(audio.contextCount(), 1);
    assert.equal(audio.oscillators.length, 2);
    assert.equal(audio.gains.length, 2);
    assert.equal(audio.close.mock.calls.length, 0, "close is deferred, not immediate");

    const notes = [
        { frequency: 330, delay: 0, duration: 0.12, volume: 0.08 },
        { frequency: 440, delay: 0.1, duration: 0.12, volume: 0.08 },
    ];
    notes.forEach((note, index) => {
        assertTone(audio.oscillators[index], audio.gains[index], audio.destination, note, 5);
    });
});

test("playWinnerSound schedules the three note fanfare", () => {
    const audio = installAudioContext(0);

    playWinnerSound();

    assert.equal(audio.contextCount(), 1);
    assert.equal(audio.oscillators.length, 3);
    const notes = [
        { frequency: 523.25, delay: 0, duration: 0.35, volume: 0.12 },
        { frequency: 659.25, delay: 0.18, duration: 0.4, volume: 0.12 },
        { frequency: 783.99, delay: 0.38, duration: 0.55, volume: 0.14 },
    ];
    notes.forEach((note, index) => {
        assertTone(audio.oscillators[index], audio.gains[index], audio.destination, note, 0);
    });
});

test("each sound closes its audio context once the sequence timer fires", () => {
    const scheduled = captureWindowTimeout();

    const spinAudio = installAudioContext(0);
    playSpinSound();
    const winnerAudio = installAudioContext(0);
    playWinnerSound();

    assert.equal(scheduled.length, 2);
    assert.equal(scheduled[0].delay, 1400);
    assert.equal(scheduled[1].delay, 1400);

    scheduled[0].handler();
    assert.equal(spinAudio.close.mock.calls.length, 1);
    assert.equal(winnerAudio.close.mock.calls.length, 0);

    scheduled[1].handler();
    assert.equal(winnerAudio.close.mock.calls.length, 1);
});

test("audio is best effort when AudioContext cannot be constructed", () => {
    vi.stubGlobal(
        "AudioContext",
        class {
            constructor() {
                throw new Error("AudioContext is unavailable");
            }
        },
    );

    assert.doesNotThrow(() => playSpinSound());
    assert.doesNotThrow(() => playWinnerSound());
});

test("audio is best effort when the tone graph cannot be created", () => {
    vi.stubGlobal(
        "AudioContext",
        class {
            readonly destination = {};
            readonly currentTime = 0;

            createOscillator() {
                throw new Error("oscillator unavailable");
            }

            createGain() {
                return {
                    gain: {
                        setValueAtTime: () => {},
                        exponentialRampToValueAtTime: () => {},
                    },
                    connect: () => ({}),
                };
            }

            close() {}
        },
    );

    assert.doesNotThrow(() => playSpinSound());
    assert.doesNotThrow(() => playWinnerSound());
});
