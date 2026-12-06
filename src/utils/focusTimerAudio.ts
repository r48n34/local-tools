function playTone(
    context: AudioContext,
    frequency: number,
    start: number,
    duration: number,
    volume: number,
) {
    const oscillator = context.createOscillator();
    const gain = context.createGain();
    oscillator.frequency.value = frequency;
    oscillator.type = "sine";
    gain.gain.setValueAtTime(0.0001, start);
    gain.gain.exponentialRampToValueAtTime(volume, start + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + duration);
    oscillator.connect(gain).connect(context.destination);
    oscillator.start(start);
    oscillator.stop(start + duration + 0.02);
}

function playSequence(notes: Array<[number, number, number, number]>) {
    try {
        const AudioCtx =
            typeof window !== "undefined"
                ? window.AudioContext ||
                  (window as unknown as { webkitAudioContext?: typeof AudioContext })
                      .webkitAudioContext
                : undefined;
        if (!AudioCtx) {
            return;
        }
        const context = new AudioCtx();
        const now = context.currentTime;
        notes.forEach(([frequency, delay, duration, volume]) =>
            playTone(context, frequency, now + delay, duration, volume),
        );
        window.setTimeout(() => {
            void context.close().catch(() => undefined);
        }, 1500);
    } catch {
        // Sound is optional; timer progression continues even if Web Audio is blocked.
    }
}

/** Warm ascending triad chime when a focus block finishes. */
export function playFocusCompleteChime() {
    playSequence([
        [523.25, 0, 0.35, 0.12],
        [659.25, 0.18, 0.38, 0.12],
        [783.99, 0.36, 0.5, 0.14],
    ]);
}

/** Gentle two-note chime when a break finishes. */
export function playBreakCompleteChime() {
    playSequence([
        [587.33, 0, 0.25, 0.1],
        [880.0, 0.16, 0.4, 0.12],
    ]);
}
