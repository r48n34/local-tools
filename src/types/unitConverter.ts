export type UnitCategoryId =
    | "data"
    | "length"
    | "weight"
    | "temperature"
    | "area"
    | "volume"
    | "speed"
    | "time";

export type UnitSystemBadge = "SI" | "IEC" | "base";

export type UnitDefinition = {
    id: string;
    label: string;
    symbol: string;
    system?: UnitSystemBadge;
    /** Factor to multiply by to convert to the category base unit (linear units). */
    factor?: number;
    /** Custom conversion to base unit (used for affine units like temperature). */
    toBase?: (value: number) => number;
    /** Custom conversion from base unit (used for affine units like temperature). */
    fromBase?: (baseValue: number) => number;
};

export type UnitCategoryDefinition = {
    id: UnitCategoryId;
    label: string;
    defaultFrom: string;
    defaultTo: string;
    units: readonly UnitDefinition[];
};

export type ConvertedUnitRow = {
    unit: UnitDefinition;
    value: number;
    formatted: string;
};

export type TransferSpeedUnitId = "kbps" | "mbps" | "gbps" | "KBps" | "MBps" | "GBps" | "MiBps";

export type TransferSpeedUnit = {
    id: TransferSpeedUnitId;
    label: string;
    symbol: string;
    bytesPerSecond: number;
};

export type TransferTimeEstimate = {
    totalBytes: number;
    bytesPerSecond: number;
    idealSeconds: number;
    practicalSeconds: number;
    idealFormatted: string;
    practicalFormatted: string;
};
