import {
    EncryptedPDFError,
    PDFArray,
    PDFBool,
    PDFDict,
    PDFDocument,
    PDFHexString,
    PDFInvalidObject,
    PDFName,
    PDFNull,
    PDFNumber,
    PDFRef,
    PDFStream,
    PDFString,
} from "pdf-lib";
import type { PDFObject } from "pdf-lib";

/**
 * Client-side PDF encryption.
 *
 * pdf-lib can read and write PDF documents, but it has no support for the
 * encryption section of the format. This module adds it by serializing the
 * pdf-lib object graph itself and applying the Standard security handler with
 * AES-256 (V5 / R6, ISO 32000-2) to every string and stream.
 *
 * References:
 *  - ISO 32000-2, 7.6.4.3 (Algorithm 2.B) and 7.6.4.4 (file encryption key)
 *  - ISO 32000-1, 7.6.3 (AES-128 is deliberately not used here)
 */

export const MAX_PDF_PASSWORD_BYTES = 127;

const FILE_KEY_BYTES = 32;
const SALT_BYTES = 8;
const AES_BLOCK_BYTES = 16;

/** All permissions allowed; bits 1-2 are reserved and stay 0. */
const DEFAULT_PERMISSIONS = -4;

const PDF_HEADER = new Uint8Array([
    0x25,
    0x50,
    0x44,
    0x46,
    0x2d,
    0x31,
    0x2e,
    0x37,
    0x0a, // %PDF-1.7\n
    0x25,
    0xe2,
    0xe3,
    0xcf,
    0xd3,
    0x0a, // binary marker comment
]);

const textEncoder = new TextEncoder();

export type ProtectPdfOptions = {
    /** Password required to open the document. */
    userPassword: string;
    /** Password that unlocks the owner permissions. Random when omitted. */
    ownerPassword?: string;
    /** PDF permission flags. Defaults to "everything allowed". */
    permissions?: number;
};

type WriterState = {
    chunks: Uint8Array[];
    byteLength: number;
};

type WriteContext = {
    fileKey: CryptoKey;
    encryptStrings: boolean;
};

type XrefEntry = {
    objectNumber: number;
    generationNumber: number;
    offset: number;
};

/**
 * Returns a copy of the PDF encrypted with the supplied open password.
 * The input bytes are not modified.
 */
export async function protectPdf(
    input: Uint8Array | ArrayBuffer,
    options: ProtectPdfOptions,
): Promise<Uint8Array> {
    const subtle = getSubtleCrypto();
    const userPasswordBytes = encodePassword(options.userPassword);
    if (userPasswordBytes.length === 0) {
        throw new Error("Enter a password before encrypting the PDF.");
    }
    if (userPasswordBytes.length > MAX_PDF_PASSWORD_BYTES) {
        throw new Error(
            `Passwords can be at most ${MAX_PDF_PASSWORD_BYTES} bytes. Non-ASCII characters use more than one byte.`,
        );
    }

    const document = await PDFDocument.load(toUint8Array(input), {
        updateMetadata: false,
    });
    if (document.getPageCount() === 0) {
        throw new Error("This PDF has no pages to protect.");
    }

    const permissions = options.permissions ?? DEFAULT_PERMISSIONS;
    if (!Number.isInteger(permissions) || permissions < -0x80000000 || permissions > 0x7fffffff) {
        throw new Error("PDF permissions must be a 32-bit integer.");
    }

    const context = document.context;
    const rootRef = resolveRootRef(document);
    const infoRef = resolveInfoRef(context);
    const ownerPasswordBytes = encodePassword(options.ownerPassword ?? toHex(randomBytes(16)));
    if (ownerPasswordBytes.length > MAX_PDF_PASSWORD_BYTES) {
        throw new Error(`The owner password must be at most ${MAX_PDF_PASSWORD_BYTES} bytes.`);
    }

    const fileKeyBytes = randomBytes(FILE_KEY_BYTES);
    const fileKey = await subtle.importKey("raw", bufferSource(fileKeyBytes), "AES-CBC", false, [
        "encrypt",
    ]);

    const encryption = await buildEncryptionDictionary(
        fileKeyBytes,
        userPasswordBytes,
        ownerPasswordBytes,
        permissions,
    );

    const objects = context.enumerateIndirectObjects();
    if (objects.length === 0) {
        throw new Error("This PDF does not contain any objects.");
    }
    const highestObjectNumber = objects.reduce(
        (highest, [ref]) => Math.max(highest, ref.objectNumber),
        rootRef.objectNumber,
    );
    const encryptRef = PDFRef.of(highestObjectNumber + 1);
    const encryptDict = context.obj({
        Filter: "Standard",
        V: 5,
        R: 6,
        Length: 256,
        CF: {
            StdCF: {
                CFM: "AESV3",
                AuthEvent: "DocOpen",
                Length: FILE_KEY_BYTES,
            },
        },
        StmF: "StdCF",
        StrF: "StdCF",
        O: PDFHexString.of(toHex(encryption.ownerEntry)),
        U: PDFHexString.of(toHex(encryption.userEntry)),
        OE: PDFHexString.of(toHex(encryption.ownerFileKey)),
        UE: PDFHexString.of(toHex(encryption.userFileKey)),
        Perms: PDFHexString.of(toHex(encryption.perms)),
        P: permissions,
        EncryptMetadata: true,
    });

    const state: WriterState = { chunks: [], byteLength: 0 };
    writeBytes(state, PDF_HEADER);

    const xrefEntries: XrefEntry[] = [];
    for (const [ref, object] of objects) {
        xrefEntries.push({
            objectNumber: ref.objectNumber,
            generationNumber: ref.generationNumber,
            offset: state.byteLength,
        });
        writeAscii(state, `${ref.objectNumber} ${ref.generationNumber} obj\n`);
        await writePdfObject(object, state, { fileKey, encryptStrings: true });
        writeAscii(state, "\nendobj\n\n");
    }

    // The /Encrypt dictionary is referenced from the trailer and, per the
    // specification, its own strings are stored in plain text.
    xrefEntries.push({
        objectNumber: encryptRef.objectNumber,
        generationNumber: encryptRef.generationNumber,
        offset: state.byteLength,
    });
    writeAscii(state, `${encryptRef.objectNumber} ${encryptRef.generationNumber} obj\n`);
    await writePdfObject(encryptDict, state, { fileKey, encryptStrings: false });
    writeAscii(state, "\nendobj\n\n");

    const xrefOffset = state.byteLength;
    writeAscii(state, "xref\n");
    writeXrefTable(state, xrefEntries);
    writeTrailer(state, {
        size: encryptRef.objectNumber + 1,
        rootRef,
        infoRef,
        encryptRef,
        fileId: toHex(randomBytes(16)),
        xrefOffset,
    });

    return concatChunks(state);
}

/** True when pdf-lib refused to open a PDF because it is password protected. */
export function isEncryptedPdfError(error: unknown): boolean {
    if (error instanceof EncryptedPDFError) {
        return true;
    }
    // Some pdf-lib builds throw a plain Error from a different module copy, so
    // fall back to the message that the library uses for this case.
    return (
        error instanceof Error &&
        error.message.includes("PDFDocument.load") &&
        error.message.includes("is encrypted")
    );
}

/** Suggested download name for a protected PDF. */
export function protectedPdfFileName(fileName: string): string {
    const stem = fileName
        .replace(/\.pdf$/i, "")
        .replace(/[\\/:*?"<>|]+/g, "_")
        .trim();
    return `${stem || "document"}-protected.pdf`;
}

/** Number of bytes the password will use once encoded as UTF-8. */
export function pdfPasswordByteLength(password: string): number {
    return textEncoder.encode(password).length;
}

/** Validation shared by the page and its tests. */
export function validatePdfPasswords(password: string, confirmation: string): string | null {
    if (password.length === 0) {
        return "Choose a password to open the PDF.";
    }
    if (pdfPasswordByteLength(password) > MAX_PDF_PASSWORD_BYTES) {
        return `Use a password shorter than ${MAX_PDF_PASSWORD_BYTES} bytes.`;
    }
    if (password !== confirmation) {
        return "The passwords do not match.";
    }
    return null;
}

type EncryptionDictionary = {
    userEntry: Uint8Array;
    ownerEntry: Uint8Array;
    userFileKey: Uint8Array;
    ownerFileKey: Uint8Array;
    perms: Uint8Array;
};

async function buildEncryptionDictionary(
    fileKey: Uint8Array,
    userPassword: Uint8Array,
    ownerPassword: Uint8Array,
    permissions: number,
): Promise<EncryptionDictionary> {
    // U and O are 48 bytes each: a 32 byte hash, the 8 byte validation salt and
    // the 8 byte key salt.
    const userValidationSalt = randomBytes(SALT_BYTES);
    const userKeySalt = randomBytes(SALT_BYTES);
    const userHash = await hashR6(userPassword, userValidationSalt, new Uint8Array(0));
    const userEntry = concatBytes(userHash, userValidationSalt, userKeySalt);

    const ownerValidationSalt = randomBytes(SALT_BYTES);
    const ownerKeySalt = randomBytes(SALT_BYTES);
    const ownerHash = await hashR6(ownerPassword, ownerValidationSalt, userEntry);
    const ownerEntry = concatBytes(ownerHash, ownerValidationSalt, ownerKeySalt);

    // The password-derived key is the AES-256 key that unwraps the 32 byte
    // file encryption key (UE / OE), using a zero IV and no padding.
    const userWrappingKey = await hashR6(userPassword, userKeySalt, new Uint8Array(0));
    const userFileKey = await aesCbcEncryptNoPadding(
        await importAesKey(userWrappingKey),
        new Uint8Array(AES_BLOCK_BYTES),
        fileKey,
    );

    const ownerWrappingKey = await hashR6(ownerPassword, ownerKeySalt, userEntry);
    const ownerFileKey = await aesCbcEncryptNoPadding(
        await importAesKey(ownerWrappingKey),
        new Uint8Array(AES_BLOCK_BYTES),
        fileKey,
    );

    const perms = new Uint8Array(AES_BLOCK_BYTES);
    new DataView(perms.buffer).setInt32(0, permissions, true);
    perms.fill(0xff, 4, 8);
    perms[8] = 0x54; // 'T' - metadata is encrypted
    perms.set([0x61, 0x64, 0x62], 9); // 'adb'
    perms.set(randomBytes(4), 12);
    const encryptedPerms = await aesCbcEncrypt(
        await importAesKey(fileKey),
        new Uint8Array(AES_BLOCK_BYTES),
        perms,
    );
    // A single CBC block with a zero IV is the ECB encryption of /Perms.
    const permsEntry = encryptedPerms.slice(0, AES_BLOCK_BYTES);

    return {
        userEntry,
        ownerEntry,
        userFileKey,
        ownerFileKey,
        perms: permsEntry,
    };
}

/**
 * Algorithm 2.B from ISO 32000-2. Returns the first 32 bytes of the final
 * hash, which is the intermediate key for R6 encryption dictionaries.
 */
async function hashR6(
    password: Uint8Array,
    salt: Uint8Array,
    userBytes: Uint8Array,
): Promise<Uint8Array> {
    const subtle = getSubtleCrypto();
    let key = await digest("SHA-256", concatBytes(password, salt, userBytes));
    let previous: Uint8Array | null = null;
    let iteration = 0;

    while (
        iteration < 64 ||
        (previous !== null && previous[previous.length - 1] > iteration - 32)
    ) {
        const combined = concatBytes(password, key, userBytes);
        const repeated = new Uint8Array(combined.length * 64);
        for (let index = 0; index < 64; index += 1) {
            repeated.set(combined, index * combined.length);
        }

        const aesKey = await subtle.importKey(
            "raw",
            bufferSource(key.subarray(0, AES_BLOCK_BYTES)),
            "AES-CBC",
            false,
            ["encrypt"],
        );
        previous = await aesCbcEncryptNoPadding(
            aesKey,
            key.subarray(AES_BLOCK_BYTES, AES_BLOCK_BYTES * 2),
            repeated,
        );

        let sum = 0;
        for (let index = 0; index < AES_BLOCK_BYTES; index += 1) {
            sum += previous[index];
        }

        const algorithm = sum % 3 === 0 ? "SHA-256" : sum % 3 === 1 ? "SHA-384" : "SHA-512";
        key = await digest(algorithm, previous);
        iteration += 1;
    }

    return key.subarray(0, FILE_KEY_BYTES);
}

async function digest(
    algorithm: "SHA-256" | "SHA-384" | "SHA-512",
    data: Uint8Array,
): Promise<Uint8Array> {
    const subtle = getSubtleCrypto();
    return new Uint8Array(await subtle.digest(algorithm, bufferSource(data)));
}

/** AES-CBC with PKCS#7 padding, exactly what PDF AESV3 expects. */
async function aesCbcEncrypt(
    key: CryptoKey,
    iv: Uint8Array,
    data: Uint8Array,
): Promise<Uint8Array> {
    return new Uint8Array(
        await getSubtleCrypto().encrypt(
            { name: "AES-CBC", iv: bufferSource(iv) },
            key,
            bufferSource(data),
        ),
    );
}

/**
 * WebCrypto's AES-CBC always appends a PKCS#7 padding block, even for aligned
 * input. Dropping the extra block is equivalent to CBC without padding.
 */
async function aesCbcEncryptNoPadding(
    key: CryptoKey,
    iv: Uint8Array,
    data: Uint8Array,
): Promise<Uint8Array> {
    if (data.length === 0 || data.length % AES_BLOCK_BYTES !== 0) {
        throw new Error("AES-CBC without padding needs a whole number of blocks.");
    }

    const encrypted = await aesCbcEncrypt(key, iv, data);
    return encrypted.slice(0, data.length);
}

async function importAesKey(raw: Uint8Array): Promise<CryptoKey> {
    return getSubtleCrypto().importKey("raw", bufferSource(raw), "AES-CBC", false, ["encrypt"]);
}

async function writePdfObject(
    object: PDFObject,
    state: WriterState,
    context: WriteContext,
): Promise<void> {
    if (object instanceof PDFName) {
        writeAscii(state, object.asString());
        return;
    }
    if (object instanceof PDFNumber) {
        writeAscii(state, object.toString());
        return;
    }
    if (object instanceof PDFRef) {
        writeAscii(state, object.toString());
        return;
    }
    if (object instanceof PDFBool) {
        writeAscii(state, object.asBoolean() ? "true" : "false");
        return;
    }
    if (object === PDFNull) {
        writeAscii(state, "null");
        return;
    }
    if (object instanceof PDFString || object instanceof PDFHexString) {
        await writePdfString(object, state, context);
        return;
    }
    if (object instanceof PDFDict) {
        await writePdfDictionary(object, state, context);
        return;
    }
    if (object instanceof PDFArray) {
        await writePdfArray(object, state, context);
        return;
    }
    if (object instanceof PDFStream) {
        await writePdfStream(object, state, context);
        return;
    }
    if (object instanceof PDFInvalidObject) {
        // pdf-lib stored an unparsable object verbatim. There is nothing
        // meaningful to encrypt inside it, so copy the bytes as they are.
        const data = new Uint8Array(object.sizeInBytes());
        object.copyBytesInto(data, 0);
        writeBytes(state, data);
        return;
    }

    throw new Error(`Unsupported PDF object: ${object.toString()}`);
}

async function writePdfString(
    object: PDFString | PDFHexString,
    state: WriterState,
    context: WriteContext,
): Promise<void> {
    const raw = object.asBytes();
    const data = context.encryptStrings ? await encryptWithFileKey(raw, context.fileKey) : raw;
    writeAscii(state, `<${toHex(data)}>`);
}

async function writePdfDictionary(
    dict: PDFDict,
    state: WriterState,
    context: WriteContext,
): Promise<void> {
    writeAscii(state, "<<\n");
    for (const [key, value] of dict.entries()) {
        writeAscii(state, key.asString());
        writeAscii(state, " ");
        await writePdfObject(value, state, context);
        writeAscii(state, "\n");
    }
    writeAscii(state, ">>");
}

async function writePdfArray(
    array: PDFArray,
    state: WriterState,
    context: WriteContext,
): Promise<void> {
    writeAscii(state, "[");
    for (let index = 0; index < array.size(); index += 1) {
        writeAscii(state, " ");
        await writePdfObject(array.get(index), state, context);
    }
    writeAscii(state, " ]");
}

async function writePdfStream(
    stream: PDFStream,
    state: WriterState,
    context: WriteContext,
): Promise<void> {
    const contents = stream.getContents();
    const data = context.encryptStrings
        ? await encryptWithFileKey(contents, context.fileKey)
        : contents;

    stream.dict.set(PDFName.of("Length"), PDFNumber.of(data.length));
    await writePdfDictionary(stream.dict, state, context);
    writeAscii(state, "\nstream\n");
    writeBytes(state, data);
    writeAscii(state, "\nendstream");
}

/** Prepends a random IV and encrypts with the document file key (AESV3). */
async function encryptWithFileKey(data: Uint8Array, fileKey: CryptoKey): Promise<Uint8Array> {
    const iv = randomBytes(AES_BLOCK_BYTES);
    const encrypted = await aesCbcEncrypt(fileKey, iv, data);
    return concatBytes(iv, encrypted);
}

function writeXrefTable(state: WriterState, entries: XrefEntry[]): void {
    const sorted = [...entries].sort((a, b) => a.objectNumber - b.objectNumber);
    let sectionStart = 0;
    let rows: string[] = [formatXrefEntry(0, 65535, true)];

    const flush = () => {
        writeAscii(state, `${sectionStart} ${rows.length}\n`);
        for (const row of rows) {
            writeAscii(state, row);
        }
    };

    for (const entry of sorted) {
        if (entry.objectNumber === 0) {
            continue;
        }

        if (entry.objectNumber === sectionStart + rows.length) {
            rows.push(formatXrefEntry(entry.offset, entry.generationNumber, false));
            continue;
        }

        flush();
        sectionStart = entry.objectNumber;
        rows = [formatXrefEntry(entry.offset, entry.generationNumber, false)];
    }

    flush();
}

function formatXrefEntry(offset: number, generation: number, free: boolean): string {
    const offsetText = String(offset).padStart(10, "0");
    const generationText = String(generation).padStart(5, "0");
    return `${offsetText} ${generationText} ${free ? "f" : "n"}\r\n`;
}

function writeTrailer(
    state: WriterState,
    trailer: {
        size: number;
        rootRef: PDFRef;
        infoRef: PDFRef | undefined;
        encryptRef: PDFRef;
        fileId: string;
        xrefOffset: number;
    },
): void {
    writeAscii(state, "trailer\n<<\n");
    writeAscii(state, `/Size ${trailer.size}\n`);
    writeAscii(state, `/Root ${trailer.rootRef.toString()}\n`);
    if (trailer.infoRef) {
        writeAscii(state, `/Info ${trailer.infoRef.toString()}\n`);
    }
    writeAscii(state, `/Encrypt ${trailer.encryptRef.toString()}\n`);
    writeAscii(state, `/ID [<${trailer.fileId}> <${trailer.fileId}>]\n`);
    writeAscii(state, ">>\n");
    writeAscii(state, `startxref\n${trailer.xrefOffset}\n%%EOF\n`);
}

function resolveRootRef(document: PDFDocument): PDFRef {
    const context = document.context;
    const root = context.trailerInfo.Root;
    if (root instanceof PDFRef) {
        return root;
    }

    const existing = context.getObjectRef(document.catalog);
    return existing ?? context.register(document.catalog);
}

function resolveInfoRef(context: PDFDocument["context"]): PDFRef | undefined {
    const info = context.trailerInfo.Info;
    if (info instanceof PDFRef && context.lookup(info) instanceof PDFDict) {
        return info;
    }
    return undefined;
}

function writeBytes(state: WriterState, bytes: Uint8Array): void {
    state.chunks.push(bytes);
    state.byteLength += bytes.length;
}

function writeAscii(state: WriterState, text: string): void {
    writeBytes(state, textEncoder.encode(text));
}

function concatChunks(state: WriterState): Uint8Array {
    const output = new Uint8Array(state.byteLength);
    let offset = 0;
    for (const chunk of state.chunks) {
        output.set(chunk, offset);
        offset += chunk.length;
    }
    return output;
}

function concatBytes(...parts: Uint8Array[]): Uint8Array {
    const length = parts.reduce((total, part) => total + part.length, 0);
    const output = new Uint8Array(length);
    let offset = 0;
    for (const part of parts) {
        output.set(part, offset);
        offset += part.length;
    }
    return output;
}

function randomBytes(length: number): Uint8Array {
    const bytes = new Uint8Array(length);
    getCrypto().getRandomValues(bytes);
    return bytes;
}

function encodePassword(password: string): Uint8Array {
    return textEncoder.encode(password);
}

function toHex(bytes: Uint8Array): string {
    const alphabet = "0123456789abcdef";
    let hex = "";
    for (const byte of bytes) {
        hex += alphabet[byte >> 4] + alphabet[byte & 0x0f];
    }
    return hex;
}

function toUint8Array(input: Uint8Array | ArrayBuffer): Uint8Array {
    return input instanceof Uint8Array ? input : new Uint8Array(input);
}

/**
 * WebCrypto's DOM types only accept views backed by an ArrayBuffer, while
 * pdf-lib and typed array helpers return Uint8Array<ArrayBufferLike>. The
 * runtime value is always a plain byte array, so a single cast is safe here.
 */
function bufferSource(bytes: Uint8Array): BufferSource {
    return bytes as unknown as BufferSource;
}

function getCrypto(): Crypto {
    if (typeof globalThis.crypto === "undefined") {
        throw new Error("Web Crypto is not available in this browser.");
    }
    return globalThis.crypto;
}

function getSubtleCrypto(): SubtleCrypto {
    const subtle = getCrypto().subtle;
    if (!subtle) {
        throw new Error("Web Crypto is not available in this browser.");
    }
    return subtle;
}
