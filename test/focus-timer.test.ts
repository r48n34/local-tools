import assert from "node:assert/strict";
import { describe, test } from "vitest";
import { playBreakCompleteChime, playFocusCompleteChime } from "../src/utils/focusTimerAudio.ts";
import {
    FOCUS_TIMER_STORAGE_KEY,
    loadFocusTimerState,
    saveFocusTimerState,
} from "../src/utils/focusTimerStorage.ts";
import {
    computeLapExtremes,
    DEFAULT_POMODORO_SETTINGS,
    formatCountdown,
    formatLapsText,
    formatStopwatch,
    getNextPomodoroStep,
    summarizeTodaySessions,
} from "../src/utils/focusTimerUtils.ts";

describe("focusTimer", () => {
    test("formatCountdown and formatStopwatch format durations accurately", () => {
        assert.equal(formatCountdown(0), "00:00");
        assert.equal(formatCountdown(61_000), "01:01");
        assert.equal(formatCountdown(3_661_000), "01:01:01");

        assert.equal(formatStopwatch(0), "00:00.00");
        assert.equal(formatStopwatch(12_345), "00:12.34");
        assert.equal(formatStopwatch(3_665_789), "01:01:05.78");
    });

    test("getNextPomodoroStep advances through focus, short break, and long break", () => {
        assert.deepEqual(getNextPomodoroStep("focus", 0, 4), {
            nextPhase: "shortBreak",
            nextCompletedFocusInCycle: 1,
        });
        assert.deepEqual(getNextPomodoroStep("shortBreak", 1, 4), {
            nextPhase: "focus",
            nextCompletedFocusInCycle: 1,
        });
        assert.deepEqual(getNextPomodoroStep("focus", 3, 4), {
            nextPhase: "longBreak",
            nextCompletedFocusInCycle: 4,
        });
        assert.deepEqual(getNextPomodoroStep("longBreak", 4, 4), {
            nextPhase: "focus",
            nextCompletedFocusInCycle: 0,
        });
    });

    test("computeLapExtremes identifies fastest and slowest laps", () => {
        assert.deepEqual(computeLapExtremes([]), { fastestId: null, slowestId: null });

        const laps = [
            { id: "1", lapNumber: 1, splitMs: 5000, totalMs: 5000 },
            { id: "2", lapNumber: 2, splitMs: 3200, totalMs: 8200 },
            { id: "3", lapNumber: 3, splitMs: 7400, totalMs: 15600 },
        ];
        assert.deepEqual(computeLapExtremes(laps), { fastestId: "2", slowestId: "3" });
        assert.ok(formatLapsText(laps).includes("Lap 02 | Split 00:03.20"));
    });

    test("summarizeTodaySessions counts only today's completed focus entries", () => {
        const now = new Date(2026, 5, 10, 14, 0, 0);
        const yesterday = new Date(2026, 5, 9, 14, 0, 0);
        const summary = summarizeTodaySessions(
            [
                {
                    id: "a",
                    phase: "focus",
                    label: "Write docs",
                    durationMinutes: 25,
                    completedAt: now.toISOString(),
                },
                {
                    id: "b",
                    phase: "shortBreak",
                    label: "Short Break",
                    durationMinutes: 5,
                    completedAt: now.toISOString(),
                },
                {
                    id: "c",
                    phase: "focus",
                    label: "Yesterday task",
                    durationMinutes: 25,
                    completedAt: yesterday.toISOString(),
                },
            ],
            now,
        );

        assert.deepEqual(summary, { focusSessions: 1, totalFocusMinutes: 25 });
    });

    test("loadFocusTimerState and saveFocusTimerState validate and persist safely", () => {
        const store = new Map<string, string>();
        const mockStorage = {
            getItem: (k: string) => store.get(k) ?? null,
            setItem: (k: string, v: string) => {
                store.set(k, v);
            },
        };

        const initial = loadFocusTimerState(mockStorage);
        assert.deepEqual(initial.settings, DEFAULT_POMODORO_SETTINGS);
        assert.deepEqual(initial.sessions, []);

        const updated = {
            version: 1 as const,
            settings: { ...DEFAULT_POMODORO_SETTINGS, focusMinutes: 30, autoStartNext: true },
            sessions: [
                {
                    id: "s1",
                    phase: "focus" as const,
                    label: "Deep work",
                    durationMinutes: 30,
                    completedAt: new Date().toISOString(),
                },
            ],
        };
        saveFocusTimerState(updated, mockStorage);
        const reloaded = loadFocusTimerState(mockStorage);
        assert.deepEqual(reloaded, updated);

        // Corrupt storage gracefully falls back to defaults.
        store.set(FOCUS_TIMER_STORAGE_KEY, "{not-valid-json");
        assert.deepEqual(loadFocusTimerState(mockStorage).settings, DEFAULT_POMODORO_SETTINGS);

        // Throwing storage getter does not crash load/save.
        const throwingStorage = {
            getItem: () => {
                throw new Error("SecurityError");
            },
            setItem: () => {
                throw new Error("SecurityError");
            },
        };
        assert.deepEqual(loadFocusTimerState(throwingStorage).settings, DEFAULT_POMODORO_SETTINGS);
        assert.doesNotThrow(() => saveFocusTimerState(updated, throwingStorage));
    });

    test("audio chimes are safe when AudioContext is unavailable", () => {
        assert.doesNotThrow(() => playFocusCompleteChime());
        assert.doesNotThrow(() => playBreakCompleteChime());
    });
});
