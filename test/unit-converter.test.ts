import assert from "node:assert/strict";
import { describe, test } from "vitest";
import {
    convertToAllUnits,
    convertUnit,
    estimateTransferTime,
    formatTransferDuration,
    formatUnitValue,
} from "../src/utils/unitConverter.ts";

describe("unitConverter", () => {
    test("converts SI and IEC data sizes accurately", () => {
        // 1 TB (10^12 bytes) in GiB (2^30 bytes) ≈ 931.3225746
        const gib = convertUnit(1, "data", "TB", "GiB");
        assert.ok(Math.abs(gib - 931.3225746154785) < 1e-6);

        assert.equal(convertUnit(1, "data", "KiB", "B"), 1024);
        assert.equal(convertUnit(1, "data", "KB", "B"), 1000);
        assert.equal(convertUnit(1, "data", "B", "bit"), 8);
    });

    test("converts affine temperature scales accurately", () => {
        assert.equal(convertUnit(0, "temperature", "C", "F"), 32);
        assert.equal(convertUnit(100, "temperature", "C", "F"), 212);
        assert.equal(convertUnit(-40, "temperature", "C", "F"), -40);
        assert.equal(convertUnit(0, "temperature", "C", "K"), 273.15);
        assert.ok(Math.abs(convertUnit(32, "temperature", "F", "K") - 273.15) < 1e-9);
    });

    test("converts length, weight, area, volume, speed, and time units", () => {
        assert.ok(Math.abs(convertUnit(1, "length", "mi", "km") - 1.609344) < 1e-9);
        assert.ok(Math.abs(convertUnit(1, "weight", "lb", "kg") - 0.45359237) < 1e-9);
        assert.equal(convertUnit(1, "area", "ha", "m2"), 10_000);
        assert.ok(Math.abs(convertUnit(1, "volume", "gal", "L") - 3.785411784) < 1e-9);
        assert.ok(Math.abs(convertUnit(36, "speed", "kmh", "mps") - 10) < 1e-9);
        assert.equal(convertUnit(2, "time", "h", "min"), 120);
    });

    test("convertToAllUnits covers every unit in a category and formats cleanly", () => {
        const rows = convertToAllUnits(100, "temperature", "C");
        assert.equal(rows.length, 3);
        assert.equal(rows.find((r) => r.unit.id === "F")?.formatted, "212");
        assert.equal(rows.find((r) => r.unit.id === "K")?.formatted, "373.15");

        assert.equal(formatUnitValue(-0), "0");
        assert.equal(formatUnitValue(Number.NaN), "—");
        // Small non-zero values like 1 B -> PiB (~8.88e-16) must not collapse to "0"
        const byteToPib = convertUnit(1, "data", "B", "PiB");
        assert.notEqual(formatUnitValue(byteToPib), "0");
        assert.ok(formatUnitValue(byteToPib).includes("e-16"));
    });

    test("estimateTransferTime computes ideal and realistic durations", () => {
        // 1 GB (10^9 bytes = 8*10^9 bits) at 100 Mbps (10^8 bits/sec) = 80s ideal
        const estimate = estimateTransferTime(1, "GB", 100, "mbps");
        assert.ok(estimate);
        assert.equal(estimate.idealSeconds, 80);
        assert.equal(estimate.idealFormatted, "1m 20s");
        assert.ok(estimate.practicalSeconds > estimate.idealSeconds);

        assert.equal(estimateTransferTime(1, "GB", 0, "mbps"), null);
        assert.equal(formatTransferDuration(0.00008), "< 1 ms");
        assert.equal(formatTransferDuration(0.25), "250 ms");
        assert.equal(formatTransferDuration(0.9996), "1s");
        assert.equal(formatTransferDuration(59.96), "1m");
        assert.equal(formatTransferDuration(3665), "1h 1m 5s");
    });
});
