import type {
    FocusSessionEntry,
    LapExtremes,
    PomodoroPhase,
    PomodoroSettings,
    StopwatchLap,
    TodayFocusSummary,
} from "../types/focusTimer";

export const DEFAULT_POMODORO_SETTINGS: PomodoroSettings = {
    focusMinutes: 25,
    shortBreakMinutes: 5,
    longBreakMinutes: 15,
    roundsBeforeLongBreak: 4,
    sound: true,
    autoStartNext: false,
};

export const PHASE_LABELS: Record<PomodoroPhase, string> = {
    focus: "Focus",
    shortBreak: "Short Break",
    longBreak: "Long Break",
};

export const PHASE_COLORS: Record<PomodoroPhase, string> = {
    focus: "teal",
    shortBreak: "blue",
    longBreak: "grape",
};

export function getPhaseDurationMinutes(phase: PomodoroPhase, settings: PomodoroSettings): number {
    switch (phase) {
        case "focus":
            return settings.focusMinutes;
        case "shortBreak":
            return settings.shortBreakMinutes;
        case "longBreak":
            return settings.longBreakMinutes;
    }
}

export function getPhaseDurationMs(phase: PomodoroPhase, settings: PomodoroSettings): number {
    return getPhaseDurationMinutes(phase, settings) * 60 * 1000;
}

/** Computes the next Pomodoro phase and updated completed-focus count in the current cycle. */
export function getNextPomodoroStep(
    currentPhase: PomodoroPhase,
    completedFocusInCycle: number,
    roundsBeforeLongBreak: number,
): { nextPhase: PomodoroPhase; nextCompletedFocusInCycle: number } {
    const rounds = Math.max(1, Math.round(roundsBeforeLongBreak));

    if (currentPhase === "focus") {
        const nextCount = completedFocusInCycle + 1;
        if (nextCount >= rounds) {
            return { nextPhase: "longBreak", nextCompletedFocusInCycle: nextCount };
        }
        return { nextPhase: "shortBreak", nextCompletedFocusInCycle: nextCount };
    }

    if (currentPhase === "longBreak") {
        return { nextPhase: "focus", nextCompletedFocusInCycle: 0 };
    }

    return { nextPhase: "focus", nextCompletedFocusInCycle: completedFocusInCycle };
}

/** Formats countdown milliseconds as `MM:SS` (or `HH:MM:SS` for >= 1 hour). */
export function formatCountdown(ms: number): string {
    const safeMs = Math.max(0, ms);
    const totalSeconds = Math.ceil(safeMs / 1000);
    const hours = Math.floor(totalSeconds / 3600);
    const minutes = Math.floor((totalSeconds % 3600) / 60);
    const seconds = totalSeconds % 60;

    const mm = String(minutes).padStart(2, "0");
    const ss = String(seconds).padStart(2, "0");

    if (hours > 0) {
        return `${String(hours).padStart(2, "0")}:${mm}:${ss}`;
    }
    return `${mm}:${ss}`;
}

/** Formats stopwatch milliseconds as `MM:SS.cc` (or `HH:MM:SS.cc` for >= 1 hour). */
export function formatStopwatch(ms: number): string {
    const safeMs = Math.max(0, Math.floor(ms));
    const centiseconds = Math.floor((safeMs % 1000) / 10);
    const totalSeconds = Math.floor(safeMs / 1000);
    const hours = Math.floor(totalSeconds / 3600);
    const minutes = Math.floor((totalSeconds % 3600) / 60);
    const seconds = totalSeconds % 60;

    const mm = String(minutes).padStart(2, "0");
    const ss = String(seconds).padStart(2, "0");
    const cc = String(centiseconds).padStart(2, "0");

    if (hours > 0) {
        return `${String(hours).padStart(2, "0")}:${mm}:${ss}.${cc}`;
    }
    return `${mm}:${ss}.${cc}`;
}

/** Identifies fastest and slowest lap IDs when at least two laps exist. */
export function computeLapExtremes(laps: readonly StopwatchLap[]): LapExtremes {
    if (laps.length < 2) {
        return { fastestId: null, slowestId: null };
    }
    let fastest = laps[0];
    let slowest = laps[0];
    for (let i = 1; i < laps.length; i += 1) {
        if (laps[i].splitMs < fastest.splitMs) {
            fastest = laps[i];
        }
        if (laps[i].splitMs > slowest.splitMs) {
            slowest = laps[i];
        }
    }
    if (fastest.splitMs === slowest.splitMs) {
        return { fastestId: null, slowestId: null };
    }
    return { fastestId: fastest.id, slowestId: slowest.id };
}

function isSameLocalDay(a: Date, b: Date): boolean {
    return (
        a.getFullYear() === b.getFullYear() &&
        a.getMonth() === b.getMonth() &&
        a.getDate() === b.getDate()
    );
}

/** Aggregates today's completed focus sessions and total focused minutes. */
export function summarizeTodaySessions(
    sessions: readonly FocusSessionEntry[],
    now = new Date(),
): TodayFocusSummary {
    let focusSessions = 0;
    let totalFocusMinutes = 0;

    for (const entry of sessions) {
        if (entry.phase !== "focus") {
            continue;
        }
        const date = new Date(entry.completedAt);
        if (Number.isNaN(date.getTime()) || !isSameLocalDay(date, now)) {
            continue;
        }
        focusSessions += 1;
        totalFocusMinutes += entry.durationMinutes;
    }

    return { focusSessions, totalFocusMinutes };
}

/** Formats stopwatch laps as plain-text lines for clipboard export. */
export function formatLapsText(laps: readonly StopwatchLap[]): string {
    return laps
        .map(
            (lap) =>
                `Lap ${String(lap.lapNumber).padStart(2, "0")} | Split ${formatStopwatch(
                    lap.splitMs,
                )} | Total ${formatStopwatch(lap.totalMs)}`,
        )
        .join("\n");
}
