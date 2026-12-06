import type {
    FocusSessionEntry,
    PomodoroPhase,
    PomodoroSettings,
    SavedFocusTimerState,
} from "../types/focusTimer";
import { DEFAULT_POMODORO_SETTINGS } from "./focusTimerUtils";

export const FOCUS_TIMER_STORAGE_KEY = "local-tools:focus-timer:v1";
const MAX_SAVED_SESSIONS = 100;

function isRecord(value: unknown): value is Record<string, unknown> {
    return Boolean(value) && typeof value === "object";
}

function isValidPhase(value: unknown): value is PomodoroPhase {
    return value === "focus" || value === "shortBreak" || value === "longBreak";
}

function isValidPositiveMinutes(value: unknown, min: number, max: number): value is number {
    return typeof value === "number" && Number.isFinite(value) && value >= min && value <= max;
}

function isPomodoroSettings(value: unknown): value is PomodoroSettings {
    if (!isRecord(value)) {
        return false;
    }
    return (
        isValidPositiveMinutes(value.focusMinutes, 1, 180) &&
        isValidPositiveMinutes(value.shortBreakMinutes, 1, 60) &&
        isValidPositiveMinutes(value.longBreakMinutes, 1, 120) &&
        typeof value.roundsBeforeLongBreak === "number" &&
        Number.isInteger(value.roundsBeforeLongBreak) &&
        value.roundsBeforeLongBreak >= 1 &&
        value.roundsBeforeLongBreak <= 12 &&
        typeof value.sound === "boolean" &&
        typeof value.autoStartNext === "boolean"
    );
}

function isFocusSessionEntry(value: unknown): value is FocusSessionEntry {
    if (!isRecord(value)) {
        return false;
    }
    return (
        typeof value.id === "string" &&
        isValidPhase(value.phase) &&
        typeof value.label === "string" &&
        typeof value.durationMinutes === "number" &&
        Number.isFinite(value.durationMinutes) &&
        value.durationMinutes > 0 &&
        typeof value.completedAt === "string"
    );
}

function isSavedState(value: unknown): value is SavedFocusTimerState {
    if (!isRecord(value)) {
        return false;
    }
    return (
        value.version === 1 &&
        isPomodoroSettings(value.settings) &&
        Array.isArray(value.sessions) &&
        value.sessions.every(isFocusSessionEntry)
    );
}

export function loadFocusTimerState(storage?: Pick<Storage, "getItem">): SavedFocusTimerState {
    try {
        const target = storage ?? globalThis.localStorage;
        if (!target) {
            return {
                version: 1,
                settings: DEFAULT_POMODORO_SETTINGS,
                sessions: [],
            };
        }
        const raw = target.getItem(FOCUS_TIMER_STORAGE_KEY);
        if (!raw) {
            return {
                version: 1,
                settings: DEFAULT_POMODORO_SETTINGS,
                sessions: [],
            };
        }
        const parsed: unknown = JSON.parse(raw);
        if (!isSavedState(parsed)) {
            return {
                version: 1,
                settings: DEFAULT_POMODORO_SETTINGS,
                sessions: [],
            };
        }
        return {
            version: 1,
            settings: parsed.settings,
            sessions: parsed.sessions.slice(0, MAX_SAVED_SESSIONS),
        };
    } catch {
        return {
            version: 1,
            settings: DEFAULT_POMODORO_SETTINGS,
            sessions: [],
        };
    }
}

export function saveFocusTimerState(
    state: SavedFocusTimerState,
    storage?: Pick<Storage, "setItem">,
): void {
    try {
        const target = storage ?? globalThis.localStorage;
        if (!target) {
            return;
        }
        const trimmed: SavedFocusTimerState = {
            version: 1,
            settings: state.settings,
            sessions: state.sessions.slice(0, MAX_SAVED_SESSIONS),
        };
        target.setItem(FOCUS_TIMER_STORAGE_KEY, JSON.stringify(trimmed));
    } catch {
        // Blocked or full storage should not break in-memory timer usage.
    }
}
