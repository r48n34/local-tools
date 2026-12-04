import type {
    ImageMetadataReport,
    MetadataField,
    MetadataFormat,
    MetadataGroup,
} from "../types/imageMetadata";

const MAX_FIELDS = 48;
const MAX_IFD_ENTRIES = 128;
const MAX_VALUES = 64;
const MAX_TEXT_LENGTH = 300;

const ORIENTATION_LABELS: Record<number, string> = {
    1: "Normal",
    2: "Mirrored horizontally",
    3: "Rotated 180°",
    4: "Mirrored vertically",
    5: "Mirrored and rotated 90° clockwise",
    6: "Rotated 90° clockwise",
    7: "Mirrored and rotated 90° counter-clockwise",
    8: "Rotated 90° counter-clockwise",
};

const IFD0_TAGS: Record<number, { label: string; group: MetadataGroup }> = {
    0x010f: { label: "Camera make", group: "camera" },
    0x0110: { label: "Camera model", group: "camera" },
    0x0112: { label: "Orientation", group: "other" },
    0x0131: { label: "Software", group: "software" },
    0x0132: { label: "Modified date", group: "dates" },
    0x013b: { label: "Artist", group: "other" },
    0x8298: { label: "Copyright", group: "other" },
};

const EXIF_TAGS: Record<number, { label: string; group: MetadataGroup }> = {
    0x9003: { label: "Original date", group: "dates" },
    0x9004: { label: "Digitized date", group: "dates" },
    0xa002: { label: "Pixel width", group: "other" },
    0xa003: { label: "Pixel height", group: "other" },
    0x829a: { label: "Exposure time", group: "camera" },
    0x829d: { label: "Aperture", group: "camera" },
    0x8827: { label: "ISO", group: "camera" },
    0x920a: { label: "Focal length", group: "camera" },
    0xa434: { label: "Lens model", group: "camera" },
};

const TIFF_TYPE_SIZE: Record<number, number> = {
    1: 1,
    2: 1,
    3: 2,
    4: 4,
    5: 8,
    7: 1,
    9: 4,
    10: 8,
    11: 4,
    12: 8,
};

const textDecoder = new TextDecoder("utf-8", { fatal: false });

interface ParseState {
    format: MetadataFormat;
    width: number | null;
    height: number | null;
    fields: MetadataField[];
    hasExif: boolean;
    hasXmp: boolean;
    hasGps: boolean;
    hasIcc: boolean;
    hasText: boolean;
    hasComment: boolean;
    hasIptc: boolean;
    animated: boolean;
    truncated: boolean;
}

function createState(): ParseState {
    return {
        format: "unknown",
        width: null,
        height: null,
        fields: [],
        hasExif: false,
        hasXmp: false,
        hasGps: false,
        hasIcc: false,
        hasText: false,
        hasComment: false,
        hasIptc: false,
        animated: false,
        truncated: false,
    };
}

function readUint16(bytes: Uint8Array, offset: number, little: boolean): number | null {
    if (offset < 0 || offset + 2 > bytes.length) {
        return null;
    }
    return little
        ? bytes[offset] | (bytes[offset + 1] << 8)
        : (bytes[offset] << 8) | bytes[offset + 1];
}

function readUint32(bytes: Uint8Array, offset: number, little: boolean): number | null {
    if (offset < 0 || offset + 4 > bytes.length) {
        return null;
    }
    if (little) {
        return (
            (bytes[offset] |
                (bytes[offset + 1] << 8) |
                (bytes[offset + 2] << 16) |
                (bytes[offset + 3] << 24)) >>>
            0
        );
    }
    return (
        ((bytes[offset] << 24) |
            (bytes[offset + 1] << 16) |
            (bytes[offset + 2] << 8) |
            bytes[offset + 3]) >>>
        0
    );
}

function readInt32(bytes: Uint8Array, offset: number, little: boolean): number | null {
    const value = readUint32(bytes, offset, little);
    if (value === null) {
        return null;
    }
    return value > 0x7fffffff ? value - 0x1_0000_0000 : value;
}

function readFloat(bytes: Uint8Array, offset: number, little: boolean, size: 4 | 8): number | null {
    if (offset < 0 || offset + size > bytes.length) {
        return null;
    }

    const view = new DataView(bytes.buffer, bytes.byteOffset + offset, size);
    return size === 4 ? view.getFloat32(0, little) : view.getFloat64(0, little);
}

function decodeAscii(bytes: Uint8Array, start: number, end: number): string {
    let result = "";
    const limit = Math.min(end, bytes.length);
    for (let index = start; index < limit; index++) {
        result += String.fromCharCode(bytes[index]);
    }
    return result.replace(/\0/g, "").trim();
}

function decodeUtf8(bytes: Uint8Array, start: number, end: number): string {
    return textDecoder.decode(bytes.subarray(start, Math.min(end, bytes.length))).trim();
}

function matches(bytes: Uint8Array, offset: number, text: string): boolean {
    if (offset < 0 || offset + text.length > bytes.length) {
        return false;
    }
    for (let index = 0; index < text.length; index++) {
        if (bytes[offset + index] !== text.charCodeAt(index)) {
            return false;
        }
    }
    return true;
}

function addField(
    state: ParseState,
    group: MetadataGroup,
    label: string,
    rawValue: string | null | undefined,
): void {
    if (state.fields.length >= MAX_FIELDS) {
        return;
    }

    const value = rawValue?.replace(/\0/g, "").trim();
    if (!value) {
        return;
    }

    const clipped =
        value.length > MAX_TEXT_LENGTH ? `${value.slice(0, MAX_TEXT_LENGTH - 1)}…` : value;
    if (state.fields.some((field) => field.label === label && field.value === clipped)) {
        return;
    }

    state.fields.push({ group, label, value: clipped });
}

function formatNumber(value: number): string {
    if (!Number.isFinite(value)) {
        return "";
    }
    return Number.isInteger(value) ? String(value) : String(Number(value.toFixed(4)));
}

function formatTagValue(
    tag: number,
    numbers: number[] | undefined,
    text: string | undefined,
): string {
    if (tag === 0x0112) {
        return ORIENTATION_LABELS[Math.round(numbers?.[0] ?? 0)] ?? "";
    }
    if (tag === 0x829a) {
        const seconds = numbers?.[0];
        if (!seconds || seconds <= 0) {
            return "";
        }
        return seconds < 1 ? `1/${Math.round(1 / seconds)} s` : `${formatNumber(seconds)} s`;
    }
    if (tag === 0x829d) {
        return numbers?.[0] ? `f/${formatNumber(numbers[0])}` : "";
    }
    if (tag === 0x8827) {
        return numbers?.[0] ? `ISO ${formatNumber(numbers[0])}` : "";
    }
    if (tag === 0x920a) {
        return numbers?.[0] ? `${formatNumber(numbers[0])} mm` : "";
    }
    if (tag === 0xa002 || tag === 0xa003) {
        return numbers?.[0] ? `${formatNumber(numbers[0])} px` : "";
    }
    if (text !== undefined) {
        return text;
    }
    return numbers?.map(formatNumber).join(", ") ?? "";
}

function readTiffValues(
    bytes: Uint8Array,
    offset: number,
    count: number,
    type: number,
    little: boolean,
    end: number,
): number[] | null {
    const size = TIFF_TYPE_SIZE[type];
    if (!size || count < 1 || count > MAX_VALUES || offset + count * size > end) {
        return null;
    }

    const values: number[] = [];
    for (let index = 0; index < count; index++) {
        const at = offset + index * size;
        if (type === 1 || type === 7) {
            values.push(bytes[at]);
        } else if (type === 3) {
            values.push(readUint16(bytes, at, little) ?? 0);
        } else if (type === 4) {
            values.push(readUint32(bytes, at, little) ?? 0);
        } else if (type === 9) {
            values.push(readInt32(bytes, at, little) ?? 0);
        } else if (type === 11 || type === 12) {
            values.push(readFloat(bytes, at, little, type === 11 ? 4 : 8) ?? 0);
        } else if (type === 5 || type === 10) {
            const numerator =
                type === 5 ? readUint32(bytes, at, little) : readInt32(bytes, at, little);
            const denominator =
                type === 5 ? readUint32(bytes, at + 4, little) : readInt32(bytes, at + 4, little);
            values.push(
                numerator === null || denominator === null || denominator === 0
                    ? 0
                    : numerator / denominator,
            );
        } else {
            return null;
        }
    }

    return values;
}

function decimalDegrees(value: number[] | undefined): number | null {
    if (!value || value.length === 0) {
        return null;
    }
    if (!value.every(Number.isFinite)) {
        return null;
    }

    // Cameras usually store degrees/minutes/seconds, but some writers (Pillow)
    // store the final decimal degrees as a single rational.
    if (value.length === 1) {
        return value[0];
    }
    if (value.length === 2) {
        return value[0] + value[1] / 60;
    }

    const [degrees, minutes, seconds] = value;
    return degrees + minutes / 60 + seconds / 3600;
}

function parseTiff(bytes: Uint8Array, start: number, end: number, state: ParseState): void {
    if (start + 8 > end) {
        state.truncated = true;
        return;
    }

    const little = bytes[start] === 0x49 && bytes[start + 1] === 0x49;
    const big = bytes[start] === 0x4d && bytes[start + 1] === 0x4d;
    if (!little && !big) {
        state.truncated = true;
        return;
    }

    const magic = readUint16(bytes, start + 2, little);
    const ifd0Offset = readUint32(bytes, start + 4, little);
    if (magic !== 42 || ifd0Offset === null || ifd0Offset < 8) {
        state.truncated = true;
        return;
    }

    const visited = new Set<number>();
    const pointers: { exif?: number; gps?: number } = {};
    const gpsValues = new Map<number, string | number[]>();
    state.hasExif = true;

    function readIfd(offset: number, kind: "ifd0" | "exif" | "gps", depth: number): void {
        if (depth > 2 || visited.has(offset) || offset < 8) {
            return;
        }
        visited.add(offset);

        const absolute = start + offset;
        if (absolute + 2 > end) {
            state.truncated = true;
            return;
        }

        const declared = readUint16(bytes, absolute, little);
        if (declared === null) {
            state.truncated = true;
            return;
        }
        if (declared > MAX_IFD_ENTRIES) {
            state.truncated = true;
        }

        const count = Math.min(declared, MAX_IFD_ENTRIES);
        for (let index = 0; index < count; index++) {
            const entry = absolute + 2 + index * 12;
            if (entry + 12 > end) {
                state.truncated = true;
                return;
            }

            const tag = readUint16(bytes, entry, little);
            const type = readUint16(bytes, entry + 2, little);
            const valueCount = readUint32(bytes, entry + 4, little);
            if (tag === null || type === null || valueCount === null) {
                continue;
            }

            const size = TIFF_TYPE_SIZE[type];
            if (!size || valueCount < 1 || valueCount > MAX_VALUES) {
                continue;
            }

            const total = valueCount * size;
            if (total > end - start) {
                continue;
            }

            let valueAt: number;
            if (total <= 4) {
                valueAt = entry + 8;
            } else {
                const relative = readUint32(bytes, entry + 8, little);
                if (relative === null) {
                    state.truncated = true;
                    continue;
                }
                valueAt = start + relative;
            }

            if (valueAt + total > end) {
                state.truncated = true;
                continue;
            }

            if (type === 2) {
                const text = decodeAscii(bytes, valueAt, valueAt + total);
                if (kind === "gps") {
                    gpsValues.set(tag, text);
                } else if (kind === "ifd0") {
                    const definition = IFD0_TAGS[tag];
                    if (definition) {
                        addField(state, definition.group, definition.label, text);
                    }
                } else {
                    const definition = EXIF_TAGS[tag];
                    if (definition) {
                        addField(state, definition.group, definition.label, text);
                    }
                }
                continue;
            }

            const numbers = readTiffValues(bytes, valueAt, valueCount, type, little, end);
            if (!numbers) {
                continue;
            }

            if (kind === "ifd0") {
                if (tag === 0x8769) {
                    pointers.exif = numbers[0];
                } else if (tag === 0x8825) {
                    pointers.gps = numbers[0];
                } else {
                    const definition = IFD0_TAGS[tag];
                    if (definition) {
                        addField(
                            state,
                            definition.group,
                            definition.label,
                            formatTagValue(tag, numbers, undefined),
                        );
                    }
                }
            } else if (kind === "exif") {
                const definition = EXIF_TAGS[tag];
                if (definition) {
                    addField(
                        state,
                        definition.group,
                        definition.label,
                        formatTagValue(tag, numbers, undefined),
                    );
                }
            } else {
                gpsValues.set(tag, numbers);
            }
        }
    }

    readIfd(ifd0Offset, "ifd0", 0);
    if (pointers.exif !== undefined) {
        readIfd(pointers.exif, "exif", 1);
    }
    if (pointers.gps !== undefined) {
        readIfd(pointers.gps, "gps", 1);
    }

    const latitude = decimalDegrees(gpsValues.get(0x0002) as number[] | undefined);
    const longitude = decimalDegrees(gpsValues.get(0x0004) as number[] | undefined);
    const latitudeRef = typeof gpsValues.get(0x0001) === "string" ? gpsValues.get(0x0001) : "";
    const longitudeRef = typeof gpsValues.get(0x0003) === "string" ? gpsValues.get(0x0003) : "";

    if (latitude !== null && longitude !== null) {
        const signedLatitude = latitudeRef === "S" ? -latitude : latitude;
        const signedLongitude = longitudeRef === "W" ? -longitude : longitude;
        addField(
            state,
            "location",
            "GPS coordinates",
            `${signedLatitude.toFixed(6)}, ${signedLongitude.toFixed(6)}`,
        );
        state.hasGps = true;
    }

    const altitude = gpsValues.get(0x0006) as number[] | undefined;
    if (altitude?.[0]) {
        const altitudeRef = gpsValues.get(0x0005);
        const belowSea = Array.isArray(altitudeRef) && altitudeRef[0] === 1;
        addField(
            state,
            "location",
            "GPS altitude",
            `${formatNumber(altitude[0])} m${belowSea ? " below sea level" : ""}`,
        );
        state.hasGps = true;
    }

    const gpsDate = gpsValues.get(0x001d);
    if (typeof gpsDate === "string" && gpsDate) {
        addField(state, "dates", "GPS date", gpsDate);
        state.hasGps = true;
    }

    const gpsTime = gpsValues.get(0x0007) as number[] | undefined;
    if (gpsTime && gpsTime.length >= 3) {
        addField(
            state,
            "dates",
            "GPS time",
            `${formatNumber(gpsTime[0]).padStart(2, "0")}:${formatNumber(gpsTime[1]).padStart(2, "0")}:${formatNumber(gpsTime[2]).padStart(2, "0")} UTC`,
        );
        state.hasGps = true;
    }
}

function parseJpeg(bytes: Uint8Array, state: ParseState): void {
    state.format = "jpeg";
    let offset = 2;

    while (offset + 1 < bytes.length) {
        if (bytes[offset] !== 0xff) {
            offset += 1;
            continue;
        }

        let marker = bytes[offset + 1];
        offset += 2;
        while (marker === 0xff && offset < bytes.length) {
            marker = bytes[offset];
            offset += 1;
        }

        // Standalone markers carry no payload.
        if (marker === 0xd8 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
            continue;
        }
        // Start of scan: metadata blocks follow the compressed pixels.
        if (marker === 0xda || marker === 0xd9) {
            break;
        }

        const length = readUint16(bytes, offset, false);
        if (length === null || length < 2) {
            state.truncated = true;
            break;
        }

        const payloadStart = offset + 2;
        const payloadEnd = offset + length;
        if (payloadEnd > bytes.length) {
            state.truncated = true;
            break;
        }

        if (
            (marker >= 0xc0 && marker <= 0xc3) ||
            (marker >= 0xc5 && marker <= 0xc7) ||
            (marker >= 0xc9 && marker <= 0xcb) ||
            (marker >= 0xcd && marker <= 0xcf)
        ) {
            if (payloadStart + 5 <= payloadEnd) {
                state.height = readUint16(bytes, payloadStart + 1, false);
                state.width = readUint16(bytes, payloadStart + 3, false);
            }
        } else if (marker === 0xe1 && matches(bytes, payloadStart, "Exif\0\0")) {
            parseTiff(bytes, payloadStart + 6, payloadEnd, state);
        } else if (
            marker === 0xe1 &&
            matches(bytes, payloadStart, "http://ns.adobe.com/xap/1.0/\0")
        ) {
            state.hasXmp = true;
            addField(state, "other", "XMP packet", "present");
        } else if (marker === 0xe2 && matches(bytes, payloadStart, "ICC_PROFILE\0")) {
            state.hasIcc = true;
            addField(state, "other", "ICC color profile", "present");
        } else if (marker === 0xed && matches(bytes, payloadStart, "Photoshop 3.0\0")) {
            state.hasIptc = true;
            addField(state, "other", "Photoshop / IPTC block", "present");
        } else if (marker === 0xfe) {
            state.hasComment = true;
            addField(state, "other", "Comment", decodeAscii(bytes, payloadStart, payloadEnd));
        }

        offset = payloadEnd;
    }
}

function readPngText(
    bytes: Uint8Array,
    start: number,
    end: number,
): { keyword: string; text: string; next: number } {
    let at = start;
    while (at < end && bytes[at] !== 0) {
        at += 1;
    }
    const keyword = decodeAscii(bytes, start, at);
    const next = Math.min(at + 1, end);
    return { keyword, text: decodeUtf8(bytes, next, end), next };
}

function parsePng(bytes: Uint8Array, state: ParseState): void {
    state.format = "png";
    let offset = 8;

    while (offset + 8 <= bytes.length) {
        const length = readUint32(bytes, offset, false);
        const type = decodeAscii(bytes, offset + 4, offset + 8);
        if (length === null) {
            state.truncated = true;
            break;
        }

        const dataStart = offset + 8;
        const dataEnd = dataStart + length;
        if (dataEnd + 4 > bytes.length) {
            state.truncated = true;
            break;
        }

        if (type === "IHDR" && dataStart + 8 <= dataEnd) {
            state.width = readUint32(bytes, dataStart, false);
            state.height = readUint32(bytes, dataStart + 4, false);
        } else if (type === "tEXt") {
            const { keyword, text } = readPngText(bytes, dataStart, dataEnd);
            state.hasText = true;
            addField(state, "text", `PNG text: ${keyword}`, text);
        } else if (type === "iTXt") {
            let at = dataStart;
            while (at < dataEnd && bytes[at] !== 0) {
                at += 1;
            }
            const keyword = decodeAscii(bytes, dataStart, at);
            // keyword\0 compressionFlag compressionMethod language\0 translated\0 text
            at = Math.min(at + 3, dataEnd);
            while (at < dataEnd && bytes[at] !== 0) {
                at += 1;
            }
            at = Math.min(at + 1, dataEnd);
            while (at < dataEnd && bytes[at] !== 0) {
                at += 1;
            }
            at = Math.min(at + 1, dataEnd);
            state.hasText = true;
            addField(state, "text", `PNG text: ${keyword}`, decodeUtf8(bytes, at, dataEnd));
        } else if (type === "zTXt") {
            let at = dataStart;
            while (at < dataEnd && bytes[at] !== 0) {
                at += 1;
            }
            state.hasText = true;
            addField(
                state,
                "text",
                `PNG text: ${decodeAscii(bytes, dataStart, at)}`,
                "compressed text block",
            );
        } else if (type === "eXIf") {
            parseTiff(bytes, dataStart, dataEnd, state);
        } else if (type === "iCCP") {
            let at = dataStart;
            while (at < dataEnd && bytes[at] !== 0) {
                at += 1;
            }
            state.hasIcc = true;
            addField(
                state,
                "other",
                "ICC color profile",
                decodeAscii(bytes, dataStart, at) || "present",
            );
        } else if (type === "acTL") {
            state.animated = true;
        } else if (type === "tIME" && dataStart + 7 <= dataEnd) {
            const year = readUint16(bytes, dataStart, false) ?? 0;
            const month = bytes[dataStart + 2];
            const day = bytes[dataStart + 3];
            const hour = bytes[dataStart + 4];
            const minute = bytes[dataStart + 5];
            const second = bytes[dataStart + 6];
            addField(
                state,
                "dates",
                "Last modified",
                `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")} ${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}:${String(second).padStart(2, "0")}`,
            );
        }

        if (type === "IEND") {
            break;
        }

        offset = dataEnd + 4;
    }
}

function parseWebp(bytes: Uint8Array, state: ParseState): void {
    state.format = "webp";
    let offset = 12;

    while (offset + 8 <= bytes.length) {
        const fourCC = decodeAscii(bytes, offset, offset + 4);
        const size = readUint32(bytes, offset + 4, true);
        if (size === null) {
            state.truncated = true;
            break;
        }

        const dataStart = offset + 8;
        const dataEnd = dataStart + size;
        if (dataEnd > bytes.length) {
            state.truncated = true;
            break;
        }

        if (fourCC === "VP8X" && dataStart + 10 <= dataEnd) {
            const flags = bytes[dataStart];
            if (flags & 0x02) {
                state.animated = true;
            }
            if (flags & 0x04) {
                state.hasXmp = true;
            }
            if (flags & 0x08) {
                state.hasExif = true;
            }
            if (flags & 0x20) {
                state.hasIcc = true;
            }

            // 24 bit little-endian dimensions, stored as value - 1.
            state.width =
                1 +
                (bytes[dataStart + 4] | (bytes[dataStart + 5] << 8) | (bytes[dataStart + 6] << 16));
            state.height =
                1 +
                (bytes[dataStart + 7] | (bytes[dataStart + 8] << 8) | (bytes[dataStart + 9] << 16));
        } else if (fourCC === "EXIF") {
            state.hasExif = true;
            const tiffStart = matches(bytes, dataStart, "Exif\0\0") ? dataStart + 6 : dataStart;
            parseTiff(bytes, tiffStart, dataEnd, state);
        } else if (fourCC === "XMP ") {
            state.hasXmp = true;
            addField(state, "other", "XMP packet", "present");
        } else if (fourCC === "ICCP") {
            state.hasIcc = true;
            addField(state, "other", "ICC color profile", "present");
        } else if (fourCC === "ANIM") {
            state.animated = true;
        } else if (fourCC === "VP8 " && dataStart + 10 <= dataEnd) {
            if (bytes[dataStart + 3] === 0x9d && bytes[dataStart + 4] === 0x01) {
                const width = readUint16(bytes, dataStart + 6, true);
                const height = readUint16(bytes, dataStart + 8, true);
                if (width && height) {
                    state.width ??= width & 0x3fff;
                    state.height ??= height & 0x3fff;
                }
            }
        } else if (fourCC === "VP8L" && dataStart + 5 <= dataEnd) {
            const bits =
                bytes[dataStart + 1] |
                (bytes[dataStart + 2] << 8) |
                (bytes[dataStart + 3] << 16) |
                (bytes[dataStart + 4] << 24);
            state.width ??= (bits & 0x3fff) + 1;
            state.height ??= ((bits >>> 14) & 0x3fff) + 1;
        }

        offset = dataEnd + (size % 2);
    }
}

function parseGif(bytes: Uint8Array, state: ParseState): void {
    state.format = "gif";
    state.animated = true;
    state.width = readUint16(bytes, 6, true);
    state.height = readUint16(bytes, 8, true);
}

/** Parses metadata from the leading bytes of a JPEG, PNG, WebP, or GIF file. */
export function parseImageMetadata(bytes: Uint8Array): ImageMetadataReport {
    const state = createState();

    if (matches(bytes, 0, "GIF87a") || matches(bytes, 0, "GIF89a")) {
        parseGif(bytes, state);
    } else if (bytes[0] === 0xff && bytes[1] === 0xd8) {
        parseJpeg(bytes, state);
    } else if (bytes[0] === 0x89 && matches(bytes, 1, "PNG\r\n\u001a\n")) {
        parsePng(bytes, state);
    } else if (matches(bytes, 0, "RIFF") && matches(bytes, 8, "WEBP")) {
        parseWebp(bytes, state);
    }

    return {
        format: state.format,
        width: state.width,
        height: state.height,
        fields: state.fields,
        hasExif: state.hasExif,
        hasXmp: state.hasXmp,
        hasGps: state.hasGps,
        hasIcc: state.hasIcc,
        hasText: state.hasText,
        hasComment: state.hasComment,
        hasIptc: state.hasIptc,
        animated: state.animated,
        truncated: state.truncated,
        byteLength: bytes.length,
    };
}
