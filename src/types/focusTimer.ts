export type PomodoroPhase = "focus" | "shortBreak" | "longBreak";

export type PomodoroSettings = {
    focusMinutes: number;
    shortBreakMinutes: number;
    longBreakMinutes: number;
    roundsBeforeLongBreak: number;
    sound: boolean;
    autoStartNext: boolean;
};

export type FocusSessionEntry = {
    id: string;
    phase: PomodoroPhase;
    label: string;
    durationMinutes: number;
    completedAt: string;
};

export type SavedFocusTimerState = {
    version: 1;
    settings: PomodoroSettings;
    sessions: FocusSessionEntry[];
};

export type StopwatchLap = {
    id: string;
    lapNumber: number;
    splitMs: number;
    totalMs: number;
};

export type LapExtremes = {
    fastestId: string | null;
    slowestId: string | null;
};

export type TodayFocusSummary = {
    focusSessions: number;
    totalFocusMinutes: number;
};
