export type CharacterTypeKey = "lowercase" | "uppercase" | "numbers" | "symbols";

export type PasswordOptions = {
    length: number;
    lowercase: boolean;
    uppercase: boolean;
    numbers: boolean;
    symbols: boolean;
    avoidLookAlike: boolean;
    useEverySelectedType: boolean;
};

export type PasswordStrengthLevel = "very-weak" | "weak" | "fair" | "strong" | "very-strong";

export type PasswordStrength = {
    level: PasswordStrengthLevel;
    label: string;
    color: string;
    progress: number;
    description: string;
};

export type PasswordAnalysis = {
    length: number;
    poolSize: number;
    activeTypeCount: number;
    totalTypeCount: number;
    entropyBits: number;
    strength: PasswordStrength;
    crackTime: string;
};

/**
 * Returns an integer in the [0, 2^32) range. Injectable so that tests and
 * deterministic callers can provide their own sequence.
 */
export type RandomSource = () => number;

export const MIN_PASSWORD_LENGTH = 8;
export const MAX_PASSWORD_LENGTH = 64;
export const DEFAULT_PASSWORD_LENGTH = 16;

/** Assumed offline attacker speed used by the "rough crack time" hint. */
export const CRACK_GUESSES_PER_SECOND = 10_000_000_000;

export const CHARACTER_TYPE_ORDER: CharacterTypeKey[] = [
    "lowercase",
    "uppercase",
    "numbers",
    "symbols",
];

export const CHARACTER_SETS: Record<CharacterTypeKey, string> = {
    lowercase: "abcdefghijklmnopqrstuvwxyz",
    uppercase: "ABCDEFGHIJKLMNOPQRSTUVWXYZ",
    numbers: "0123456789",
    symbols: "!@#$%^&*()-_=+[]{};:,.<>?/~",
};

/** Characters that are easy to confuse with each other in most fonts. */
export const LOOK_ALIKE_CHARACTERS = "ilIO01";

export const DEFAULT_PASSWORD_OPTIONS: PasswordOptions = {
    length: DEFAULT_PASSWORD_LENGTH,
    lowercase: true,
    uppercase: true,
    numbers: true,
    symbols: false,
    avoidLookAlike: true,
    useEverySelectedType: true,
};

const STRENGTH_BANDS: {
    maxBits: number;
    level: PasswordStrengthLevel;
    label: string;
    color: string;
    description: string;
}[] = [
    {
        maxBits: 28,
        level: "very-weak",
        label: "Very weak",
        color: "red",
        description: "Trivially guessable. Increase the length and character types.",
    },
    {
        maxBits: 36,
        level: "weak",
        label: "Weak",
        color: "orange",
        description: "Easy to brute-force. Add more characters or character types.",
    },
    {
        maxBits: 60,
        level: "fair",
        label: "Fair",
        color: "yellow",
        description: "Decent, but a longer password is much harder to crack.",
    },
    {
        maxBits: 80,
        level: "strong",
        label: "Strong",
        color: "teal",
        description: "Good protection against offline guessing attacks.",
    },
    {
        maxBits: Number.POSITIVE_INFINITY,
        level: "very-strong",
        label: "Very strong",
        color: "green",
        description: "Excellent resistance against offline guessing attacks.",
    },
];

const SECONDS_PER_MINUTE = 60;
const SECONDS_PER_HOUR = 60 * SECONDS_PER_MINUTE;
const SECONDS_PER_DAY = 24 * SECONDS_PER_HOUR;
const SECONDS_PER_YEAR = 365.25 * SECONDS_PER_DAY;
const UINT32_RANGE = 4_294_967_296;

export function normalizePasswordLength(length: number): number {
    if (!Number.isFinite(length)) {
        return DEFAULT_PASSWORD_LENGTH;
    }

    return Math.min(MAX_PASSWORD_LENGTH, Math.max(MIN_PASSWORD_LENGTH, Math.round(length)));
}

export function removeLookAlikeCharacters(characters: string): string {
    return [...characters]
        .filter((character) => !LOOK_ALIKE_CHARACTERS.includes(character))
        .join("");
}

export function getCharacterSet(type: CharacterTypeKey, avoidLookAlike: boolean): string {
    const characters = CHARACTER_SETS[type];
    return avoidLookAlike ? removeLookAlikeCharacters(characters) : characters;
}

export function getActiveCharacterTypes(options: PasswordOptions): CharacterTypeKey[] {
    return CHARACTER_TYPE_ORDER.filter((type) => options[type]);
}

/** Every character the generator may pick from, with look-alike filtering applied. */
export function getCharacterPool(options: PasswordOptions): string {
    const characters = getActiveCharacterTypes(options)
        .map((type) => getCharacterSet(type, options.avoidLookAlike))
        .join("");

    return [...new Set(characters)].join("");
}

export function calculateEntropyBits(length: number, poolSize: number): number {
    if (length <= 0 || poolSize < 2) {
        return 0;
    }

    return length * Math.log2(poolSize);
}

export function getPasswordStrength(entropyBits: number): PasswordStrength {
    const band =
        STRENGTH_BANDS.find((item) => entropyBits < item.maxBits) ??
        STRENGTH_BANDS[STRENGTH_BANDS.length - 1];

    return {
        level: band.level,
        label: band.label,
        color: band.color,
        progress: Math.max(3, Math.min(100, Math.round(entropyBits))),
        description: band.description,
    };
}

function formatCount(value: number, singular: string, plural: string): string {
    const rounded = Math.max(1, Math.round(value));
    return `${rounded.toLocaleString("en-US")} ${rounded === 1 ? singular : plural}`;
}

/**
 * Human readable estimate of how long an offline attacker guessing at
 * `guessesPerSecond` needs for the given entropy.
 */
export function formatCrackTime(
    entropyBits: number,
    guessesPerSecond: number = CRACK_GUESSES_PER_SECOND,
): string {
    if (!Number.isFinite(entropyBits) || entropyBits <= 0) {
        return "instantly";
    }

    const seconds = Math.pow(2, entropyBits) / guessesPerSecond;
    if (!Number.isFinite(seconds)) {
        return "longer than the age of the universe";
    }

    if (seconds < 1) {
        return "instantly";
    }

    if (seconds < SECONDS_PER_MINUTE) {
        return formatCount(seconds, "second", "seconds");
    }

    if (seconds < SECONDS_PER_HOUR) {
        return formatCount(seconds / SECONDS_PER_MINUTE, "minute", "minutes");
    }

    if (seconds < SECONDS_PER_DAY) {
        return formatCount(seconds / SECONDS_PER_HOUR, "hour", "hours");
    }

    if (seconds < SECONDS_PER_YEAR) {
        return formatCount(seconds / SECONDS_PER_DAY, "day", "days");
    }

    const years = seconds / SECONDS_PER_YEAR;
    if (years < 1_000) {
        return formatCount(years, "year", "years");
    }

    if (years < 1_000_000) {
        return "thousands of years";
    }

    if (years < 1_000_000_000) {
        return "millions of years";
    }

    if (years < 1_000_000_000_000) {
        return "billions of years";
    }

    if (years < 1_000_000_000_000_000) {
        return "trillions of years";
    }

    return "longer than the age of the universe";
}

export function analyzePassword(options: PasswordOptions): PasswordAnalysis {
    const length = normalizePasswordLength(options.length);
    const activeTypes = getActiveCharacterTypes(options);
    const poolSize = getCharacterPool(options).length;
    const entropyBits = calculateEntropyBits(length, poolSize);

    return {
        length,
        poolSize,
        activeTypeCount: activeTypes.length,
        totalTypeCount: CHARACTER_TYPE_ORDER.length,
        entropyBits,
        strength: getPasswordStrength(entropyBits),
        crackTime: formatCrackTime(entropyBits),
    };
}

/** Uses the Web Crypto API, never Math.random. */
export function secureRandomUint32(): number {
    const cryptoApi = globalThis.crypto;
    if (!cryptoApi || typeof cryptoApi.getRandomValues !== "function") {
        throw new Error("Secure random number generation is unavailable in this environment.");
    }

    return cryptoApi.getRandomValues(new Uint32Array(1))[0];
}

function toUint32(value: number): number {
    if (!Number.isFinite(value)) {
        throw new Error("The random source must return a finite number.");
    }

    return Math.abs(Math.floor(value)) % UINT32_RANGE;
}

/**
 * Rejection sampling keeps the distribution uniform for pools whose size is
 * not a power of two (a plain modulo would bias the first characters).
 */
export function randomIndex(
    maxExclusive: number,
    random: RandomSource = secureRandomUint32,
): number {
    if (!Number.isInteger(maxExclusive) || maxExclusive <= 0 || maxExclusive > UINT32_RANGE) {
        throw new Error("maxExclusive must be a positive integer lower than 2^32.");
    }

    const limit = UINT32_RANGE - (UINT32_RANGE % maxExclusive);
    let value = toUint32(random());
    while (value >= limit) {
        value = toUint32(random());
    }

    return value % maxExclusive;
}

export function shuffleInPlace<T>(items: T[], random: RandomSource = secureRandomUint32): T[] {
    for (let index = items.length - 1; index > 0; index -= 1) {
        const swapIndex = randomIndex(index + 1, random);
        const current = items[index];
        items[index] = items[swapIndex];
        items[swapIndex] = current;
    }

    return items;
}

export function generatePassword(
    options: PasswordOptions,
    random: RandomSource = secureRandomUint32,
): string {
    const length = normalizePasswordLength(options.length);
    const activeTypes = getActiveCharacterTypes(options);
    if (activeTypes.length === 0) {
        throw new Error("Select at least one character type.");
    }

    const sets = activeTypes
        .map((type) => getCharacterSet(type, options.avoidLookAlike))
        .filter((characters) => characters.length > 0);
    if (sets.length === 0) {
        throw new Error("The selected character types have no characters left.");
    }

    const pool = [...new Set(sets.join(""))];
    const password: string[] = [];

    // Guarantee one character per selected type, then shuffle so the
    // guaranteed characters do not always land at the start.
    if (options.useEverySelectedType && sets.length <= length) {
        for (const characters of sets) {
            password.push(characters[randomIndex(characters.length, random)]);
        }
    }

    while (password.length < length) {
        password.push(pool[randomIndex(pool.length, random)]);
    }

    if (options.useEverySelectedType && sets.length > 1) {
        shuffleInPlace(password, random);
    }

    return password.join("");
}
