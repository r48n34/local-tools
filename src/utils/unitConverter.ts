import type {
    ConvertedUnitRow,
    TransferSpeedUnit,
    TransferSpeedUnitId,
    TransferTimeEstimate,
    UnitCategoryDefinition,
    UnitCategoryId,
    UnitDefinition,
} from "../types/unitConverter";

export const UNIT_CATEGORIES: readonly UnitCategoryDefinition[] = [
    {
        id: "data",
        label: "Data Size",
        defaultFrom: "TB",
        defaultTo: "GiB",
        units: [
            { id: "bit", label: "Bit", symbol: "b", system: "base", factor: 0.125 },
            { id: "B", label: "Byte", symbol: "B", system: "base", factor: 1 },
            { id: "KB", label: "Kilobyte (10³)", symbol: "KB", system: "SI", factor: 1e3 },
            { id: "MB", label: "Megabyte (10⁶)", symbol: "MB", system: "SI", factor: 1e6 },
            { id: "GB", label: "Gigabyte (10⁹)", symbol: "GB", system: "SI", factor: 1e9 },
            { id: "TB", label: "Terabyte (10¹²)", symbol: "TB", system: "SI", factor: 1e12 },
            { id: "PB", label: "Petabyte (10¹⁵)", symbol: "PB", system: "SI", factor: 1e15 },
            { id: "KiB", label: "Kibibyte (2¹⁰)", symbol: "KiB", system: "IEC", factor: 1024 },
            {
                id: "MiB",
                label: "Mebibyte (2²⁰)",
                symbol: "MiB",
                system: "IEC",
                factor: 1024 ** 2,
            },
            {
                id: "GiB",
                label: "Gibibyte (2³⁰)",
                symbol: "GiB",
                system: "IEC",
                factor: 1024 ** 3,
            },
            {
                id: "TiB",
                label: "Tebibyte (2⁴⁰)",
                symbol: "TiB",
                system: "IEC",
                factor: 1024 ** 4,
            },
            {
                id: "PiB",
                label: "Pebibyte (2⁵⁰)",
                symbol: "PiB",
                system: "IEC",
                factor: 1024 ** 5,
            },
        ],
    },
    {
        id: "length",
        label: "Length",
        defaultFrom: "km",
        defaultTo: "mi",
        units: [
            { id: "mm", label: "Millimeter", symbol: "mm", factor: 0.001 },
            { id: "cm", label: "Centimeter", symbol: "cm", factor: 0.01 },
            { id: "m", label: "Meter", symbol: "m", factor: 1 },
            { id: "km", label: "Kilometer", symbol: "km", factor: 1000 },
            { id: "in", label: "Inch", symbol: "in", factor: 0.0254 },
            { id: "ft", label: "Foot", symbol: "ft", factor: 0.3048 },
            { id: "yd", label: "Yard", symbol: "yd", factor: 0.9144 },
            { id: "mi", label: "Mile", symbol: "mi", factor: 1609.344 },
            { id: "nmi", label: "Nautical Mile", symbol: "nmi", factor: 1852 },
        ],
    },
    {
        id: "weight",
        label: "Weight",
        defaultFrom: "kg",
        defaultTo: "lb",
        units: [
            { id: "mg", label: "Milligram", symbol: "mg", factor: 1e-6 },
            { id: "g", label: "Gram", symbol: "g", factor: 0.001 },
            { id: "kg", label: "Kilogram", symbol: "kg", factor: 1 },
            { id: "t", label: "Metric Ton", symbol: "t", factor: 1000 },
            { id: "oz", label: "Ounce", symbol: "oz", factor: 0.028349523125 },
            { id: "lb", label: "Pound", symbol: "lb", factor: 0.45359237 },
            { id: "st", label: "Stone", symbol: "st", factor: 6.35029318 },
        ],
    },
    {
        id: "temperature",
        label: "Temperature",
        defaultFrom: "C",
        defaultTo: "F",
        units: [
            {
                id: "C",
                label: "Celsius",
                symbol: "°C",
                toBase: (v) => v,
                fromBase: (v) => v,
            },
            {
                id: "F",
                label: "Fahrenheit",
                symbol: "°F",
                toBase: (v) => ((v - 32) * 5) / 9,
                fromBase: (v) => (v * 9) / 5 + 32,
            },
            {
                id: "K",
                label: "Kelvin",
                symbol: "K",
                toBase: (v) => v - 273.15,
                fromBase: (v) => v + 273.15,
            },
        ],
    },
    {
        id: "area",
        label: "Area",
        defaultFrom: "m2",
        defaultTo: "ft2",
        units: [
            { id: "mm2", label: "Square Millimeter", symbol: "mm²", factor: 1e-6 },
            { id: "cm2", label: "Square Centimeter", symbol: "cm²", factor: 1e-4 },
            { id: "m2", label: "Square Meter", symbol: "m²", factor: 1 },
            { id: "ha", label: "Hectare", symbol: "ha", factor: 10_000 },
            { id: "km2", label: "Square Kilometer", symbol: "km²", factor: 1e6 },
            { id: "in2", label: "Square Inch", symbol: "in²", factor: 0.00064516 },
            { id: "ft2", label: "Square Foot", symbol: "ft²", factor: 0.09290304 },
            { id: "yd2", label: "Square Yard", symbol: "yd²", factor: 0.83612736 },
            { id: "ac", label: "Acre", symbol: "ac", factor: 4046.8564224 },
            { id: "mi2", label: "Square Mile", symbol: "mi²", factor: 2_589_988.110336 },
        ],
    },
    {
        id: "volume",
        label: "Volume",
        defaultFrom: "L",
        defaultTo: "gal",
        units: [
            { id: "mL", label: "Milliliter", symbol: "mL", factor: 0.001 },
            { id: "L", label: "Liter", symbol: "L", factor: 1 },
            { id: "m3", label: "Cubic Meter", symbol: "m³", factor: 1000 },
            { id: "tsp", label: "US Teaspoon", symbol: "tsp", factor: 0.00492892159375 },
            { id: "tbsp", label: "US Tablespoon", symbol: "tbsp", factor: 0.01478676478125 },
            { id: "floz", label: "US Fluid Ounce", symbol: "fl oz", factor: 0.0295735295625 },
            { id: "cup", label: "US Cup", symbol: "cup", factor: 0.2365882365 },
            { id: "pt", label: "US Pint", symbol: "pt", factor: 0.473176473 },
            { id: "qt", label: "US Quart", symbol: "qt", factor: 0.946352946 },
            { id: "gal", label: "US Gallon", symbol: "gal", factor: 3.785411784 },
        ],
    },
    {
        id: "speed",
        label: "Speed",
        defaultFrom: "kmh",
        defaultTo: "mph",
        units: [
            { id: "mps", label: "Meters per second", symbol: "m/s", factor: 1 },
            { id: "kmh", label: "Kilometers per hour", symbol: "km/h", factor: 1 / 3.6 },
            { id: "mph", label: "Miles per hour", symbol: "mph", factor: 0.44704 },
            { id: "kn", label: "Knot", symbol: "kn", factor: 1852 / 3600 },
            { id: "fps", label: "Feet per second", symbol: "ft/s", factor: 0.3048 },
        ],
    },
    {
        id: "time",
        label: "Time",
        defaultFrom: "h",
        defaultTo: "min",
        units: [
            { id: "ms", label: "Millisecond", symbol: "ms", factor: 0.001 },
            { id: "s", label: "Second", symbol: "s", factor: 1 },
            { id: "min", label: "Minute", symbol: "min", factor: 60 },
            { id: "h", label: "Hour", symbol: "h", factor: 3600 },
            { id: "d", label: "Day", symbol: "d", factor: 86_400 },
            { id: "wk", label: "Week", symbol: "wk", factor: 604_800 },
            { id: "yr", label: "Year (365d)", symbol: "yr", factor: 31_536_000 },
        ],
    },
];

export const TRANSFER_SPEED_UNITS: readonly TransferSpeedUnit[] = [
    { id: "kbps", label: "Kilobits / sec (Kbps)", symbol: "Kbps", bytesPerSecond: 1e3 / 8 },
    { id: "mbps", label: "Megabits / sec (Mbps)", symbol: "Mbps", bytesPerSecond: 1e6 / 8 },
    { id: "gbps", label: "Gigabits / sec (Gbps)", symbol: "Gbps", bytesPerSecond: 1e9 / 8 },
    { id: "KBps", label: "Kilobytes / sec (KB/s)", symbol: "KB/s", bytesPerSecond: 1e3 },
    { id: "MBps", label: "Megabytes / sec (MB/s)", symbol: "MB/s", bytesPerSecond: 1e6 },
    { id: "GBps", label: "Gigabytes / sec (GB/s)", symbol: "GB/s", bytesPerSecond: 1e9 },
    { id: "MiBps", label: "Mebibytes / sec (MiB/s)", symbol: "MiB/s", bytesPerSecond: 1024 ** 2 },
];

export const TRANSFER_SPEED_PRESETS: ReadonlyArray<{
    label: string;
    speed: number;
    unit: TransferSpeedUnitId;
}> = [
    { label: "4G (25 Mbps)", speed: 25, unit: "mbps" },
    { label: "Fast Wi-Fi (100 Mbps)", speed: 100, unit: "mbps" },
    { label: "Gigabit Fiber (1 Gbps)", speed: 1, unit: "gbps" },
    { label: "USB 3.0 (5 Gbps)", speed: 5, unit: "gbps" },
    { label: "NVMe SSD (3 GB/s)", speed: 3, unit: "GBps" },
];

export function getUnitCategory(categoryId: UnitCategoryId): UnitCategoryDefinition {
    const category = UNIT_CATEGORIES.find((item) => item.id === categoryId);
    if (!category) {
        throw new Error(`Unknown unit category "${categoryId}".`);
    }
    return category;
}

function getUnitInCategory(category: UnitCategoryDefinition, unitId: string): UnitDefinition {
    const unit = category.units.find((item) => item.id === unitId);
    if (!unit) {
        throw new Error(`Unknown unit "${unitId}" in category "${category.id}".`);
    }
    return unit;
}

function toBaseValue(value: number, unit: UnitDefinition): number {
    if (unit.toBase) {
        return unit.toBase(value);
    }
    return value * (unit.factor ?? 1);
}

function fromBaseValue(baseValue: number, unit: UnitDefinition): number {
    if (unit.fromBase) {
        return unit.fromBase(baseValue);
    }
    return baseValue / (unit.factor ?? 1);
}

/** Converts a numeric value between two units in the same category. */
export function convertUnit(
    value: number,
    categoryId: UnitCategoryId,
    fromUnitId: string,
    toUnitId: string,
): number {
    if (!Number.isFinite(value)) {
        return Number.NaN;
    }
    const category = getUnitCategory(categoryId);
    const fromUnit = getUnitInCategory(category, fromUnitId);
    const toUnit = getUnitInCategory(category, toUnitId);

    if (fromUnit.id === toUnit.id) {
        return value;
    }

    const base = toBaseValue(value, fromUnit);
    return fromBaseValue(base, toUnit);
}

/** Formats converted numeric values cleanly while suppressing floating-point noise. */
export function formatUnitValue(value: number): string {
    if (!Number.isFinite(value)) {
        return "—";
    }
    if (value === 0) {
        return "0";
    }
    const abs = Math.abs(value);
    if (abs >= 1e12 || abs < 1e-6) {
        return Number(value.toPrecision(8)).toExponential();
    }
    const rounded = Number(value.toPrecision(10));
    return rounded.toString();
}

/** Converts a value from one unit to every unit in its category. */
export function convertToAllUnits(
    value: number,
    categoryId: UnitCategoryId,
    fromUnitId: string,
): ConvertedUnitRow[] {
    const category = getUnitCategory(categoryId);
    const fromUnit = getUnitInCategory(category, fromUnitId);
    const base = Number.isFinite(value) ? toBaseValue(value, fromUnit) : Number.NaN;

    return category.units.map((unit) => {
        const converted = Number.isFinite(base) ? fromBaseValue(base, unit) : Number.NaN;
        return {
            unit,
            value: converted,
            formatted: formatUnitValue(converted),
        };
    });
}

/** Formats a duration in seconds into a readable transfer time string. */
export function formatTransferDuration(seconds: number): string {
    if (!Number.isFinite(seconds) || seconds < 0) {
        return "—";
    }
    if (seconds === 0) {
        return "0s";
    }
    if (seconds < 0.001) {
        return "< 1 ms";
    }
    if (seconds < 1) {
        const ms = Math.round(seconds * 1000);
        if (ms < 1000) {
            return `${ms} ms`;
        }
    }
    if (seconds < 59.95) {
        return `${Number(seconds.toFixed(1))}s`;
    }

    const rounded = Math.round(seconds);
    const days = Math.floor(rounded / 86_400);
    const hours = Math.floor((rounded % 86_400) / 3600);
    const minutes = Math.floor((rounded % 3600) / 60);
    const secs = rounded % 60;

    const parts: string[] = [];
    if (days > 0) parts.push(`${days}d`);
    if (hours > 0) parts.push(`${hours}h`);
    if (minutes > 0) parts.push(`${minutes}m`);
    if (secs > 0 && days === 0) parts.push(`${secs}s`);
    return parts.join(" ");
}

/** Estimates ideal and realistic (~90% throughput) file transfer durations. */
export function estimateTransferTime(
    sizeValue: number,
    sizeUnitId: string,
    speedValue: number,
    speedUnitId: TransferSpeedUnitId,
): TransferTimeEstimate | null {
    if (
        !Number.isFinite(sizeValue) ||
        sizeValue < 0 ||
        !Number.isFinite(speedValue) ||
        speedValue <= 0
    ) {
        return null;
    }

    const totalBytes = convertUnit(sizeValue, "data", sizeUnitId, "B");
    const speedUnit = TRANSFER_SPEED_UNITS.find((u) => u.id === speedUnitId);
    if (!speedUnit || !Number.isFinite(totalBytes)) {
        return null;
    }

    const bytesPerSecond = speedValue * speedUnit.bytesPerSecond;
    const idealSeconds = totalBytes / bytesPerSecond;
    // Account for ~10% protocol/TCP/filesystem overhead for a practical estimate.
    const practicalSeconds = idealSeconds / 0.9;

    return {
        totalBytes,
        bytesPerSecond,
        idealSeconds,
        practicalSeconds,
        idealFormatted: formatTransferDuration(idealSeconds),
        practicalFormatted: formatTransferDuration(practicalSeconds),
    };
}
