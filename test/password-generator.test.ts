import assert from "node:assert/strict";
import { test } from "vitest";
import {
    analyzePassword,
    calculateEntropyBits,
    CHARACTER_SETS,
    CRACK_GUESSES_PER_SECOND,
    DEFAULT_PASSWORD_OPTIONS,
    formatCrackTime,
    generatePassword,
    getCharacterPool,
    getCharacterSet,
    getPasswordStrength,
    LOOK_ALIKE_CHARACTERS,
    normalizePasswordLength,
    randomIndex,
    type PasswordOptions,
} from "../src/utils/passwordGenerator.ts";

function options(overrides: Partial<PasswordOptions> = {}): PasswordOptions {
    return { ...DEFAULT_PASSWORD_OPTIONS, ...overrides };
}

/** Small deterministic 32-bit generator so assertions are reproducible. */
function seededRandom(seed: number): () => number {
    let state = seed >>> 0;
    return () => {
        state = (state * 1664525 + 1013904223) >>> 0;
        return state;
    };
}

function containsType(password: string, characters: string): boolean {
    return [...password].some((character) => characters.includes(character));
}

test("default options describe the same pool as the reference design", () => {
    const analysis = analyzePassword(DEFAULT_PASSWORD_OPTIONS);

    assert.equal(analysis.length, 16);
    assert.equal(analysis.poolSize, 56);
    assert.equal(analysis.activeTypeCount, 3);
    assert.equal(analysis.totalTypeCount, 4);
    assert.equal(Math.round(analysis.entropyBits), 93);
    assert.equal(analysis.strength.level, "very-strong");
    assert.equal(analysis.strength.label, "Very strong");
    assert.equal(analysis.strength.color, "green");
    assert.equal(analysis.crackTime, "billions of years");
});

test("look-alike filtering shrinks each character set", () => {
    assert.equal(getCharacterSet("lowercase", false).length, 26);
    assert.equal(getCharacterSet("lowercase", true).length, 24);
    assert.equal(getCharacterSet("uppercase", true).length, 24);
    assert.equal(getCharacterSet("numbers", false).length, 10);
    assert.equal(getCharacterSet("numbers", true).length, 8);

    for (const character of LOOK_ALIKE_CHARACTERS) {
        assert.ok(!getCharacterSet("lowercase", true).includes(character));
        assert.ok(!getCharacterSet("uppercase", true).includes(character));
        assert.ok(!getCharacterSet("numbers", true).includes(character));
    }

    assert.equal(getCharacterPool(options({ avoidLookAlike: false })).length, 62);
    assert.equal(getCharacterPool(options()).length, 56);
});

test("all four character types build a larger, deduplicated pool", () => {
    const pool = getCharacterPool(options({ symbols: true }));
    const expectedSize = new Set(
        ["lowercase", "uppercase", "numbers", "symbols"]
            .map((type) => getCharacterSet(type as keyof typeof CHARACTER_SETS, true))
            .join(""),
    ).size;

    assert.equal(pool.length, expectedSize);
    assert.equal(pool, [...new Set(pool)].join(""));
    assert.ok(pool.length > getCharacterPool(options()).length);
});

test("generated passwords have the requested length and only pool characters", () => {
    const random = seededRandom(2026);
    const configuration = options({ length: 24 });
    const pool = getCharacterPool(configuration);

    for (let index = 0; index < 100; index += 1) {
        const password = generatePassword(configuration, random);
        assert.equal(password.length, 24);
        assert.ok([...password].every((character) => pool.includes(character)));
    }
});

test("every selected character type is guaranteed when the option is on", () => {
    const random = seededRandom(7);
    const configuration = options({ length: 12, useEverySelectedType: true });
    const activeSets = ["lowercase", "uppercase", "numbers"].map((type) =>
        getCharacterSet(type as keyof typeof CHARACTER_SETS, true),
    );

    for (let index = 0; index < 200; index += 1) {
        const password = generatePassword(configuration, random);
        for (const characters of activeSets) {
            assert.ok(containsType(password, characters));
        }
    }
});

test("look-alike characters are never generated when the option is on", () => {
    const random = seededRandom(99);
    const configuration = options({ length: 32 });

    for (let index = 0; index < 100; index += 1) {
        const password = generatePassword(configuration, random);
        assert.doesNotMatch(password, /[ilIO01]/);
    }
});

test("a fixed seed reproduces the same password and different seeds diverge", () => {
    const configuration = options();

    assert.equal(
        generatePassword(configuration, seededRandom(1234)),
        generatePassword(configuration, seededRandom(1234)),
    );
    assert.notEqual(
        generatePassword(configuration, seededRandom(1234)),
        generatePassword(configuration, seededRandom(4321)),
    );

    const password = generatePassword(configuration, seededRandom(5));
    assert.match(password, /^[A-Za-z0-9]+$/);
});

test("clamps out of range lengths and rejects an empty character selection", () => {
    assert.equal(normalizePasswordLength(3), 8);
    assert.equal(normalizePasswordLength(16.4), 16);
    assert.equal(normalizePasswordLength(200), 64);
    assert.equal(normalizePasswordLength(Number.NaN), 16);

    assert.equal(
        generatePassword(options({ length: 3 }), seededRandom(1)).length,
        8,
        "short lengths are raised to the minimum before generating",
    );

    assert.throws(
        () =>
            generatePassword(
                options({ lowercase: false, uppercase: false, numbers: false, symbols: false }),
                seededRandom(1),
            ),
        /at least one character type/,
    );
});

test("randomIndex stays in range and validates its bounds", () => {
    const random = seededRandom(42);
    for (let index = 0; index < 500; index += 1) {
        const value = randomIndex(7, random);
        assert.ok(Number.isInteger(value));
        assert.ok(value >= 0 && value < 7);
    }

    assert.throws(() => randomIndex(0), /positive integer/);
    assert.throws(() => randomIndex(2.5), /positive integer/);
    assert.throws(() => randomIndex(-3), /positive integer/);
});

test("entropy follows length times log2(pool size)", () => {
    assert.equal(calculateEntropyBits(16, 56), 16 * Math.log2(56));
    assert.equal(calculateEntropyBits(0, 56), 0);
    assert.equal(calculateEntropyBits(16, 1), 0);
});

test("strength bands match their entropy thresholds", () => {
    assert.equal(getPasswordStrength(20).level, "very-weak");
    assert.equal(getPasswordStrength(30).level, "weak");
    assert.equal(getPasswordStrength(50).level, "fair");
    assert.equal(getPasswordStrength(70).level, "strong");
    assert.equal(getPasswordStrength(93).level, "very-strong");
    assert.equal(getPasswordStrength(400).progress, 100);
    assert.equal(getPasswordStrength(0).progress, 3);
});

test("crack time is described in readable units", () => {
    const atTenBillion = (bits: number) => formatCrackTime(bits);

    assert.equal(formatCrackTime(0), "instantly");
    assert.equal(formatCrackTime(1), "instantly");
    assert.equal(atTenBillion(35), "3 seconds");
    assert.equal(atTenBillion(43), "15 minutes");
    assert.equal(atTenBillion(50), "1 day");
    assert.equal(atTenBillion(56), "83 days");
    assert.equal(atTenBillion(63), "29 years");
    assert.equal(atTenBillion(73), "thousands of years");
    assert.equal(atTenBillion(85), "millions of years");
    assert.equal(atTenBillion(93), "billions of years");
    assert.equal(atTenBillion(101), "trillions of years");
    assert.equal(atTenBillion(110), "longer than the age of the universe");
    assert.match(formatCrackTime(43, 1), /years/);
    assert.equal(CRACK_GUESSES_PER_SECOND, 10_000_000_000);
});

test("analysis follows the selected options", () => {
    const withSymbols = analyzePassword(options({ symbols: true, length: 32 }));

    assert.equal(withSymbols.activeTypeCount, 4);
    assert.equal(withSymbols.length, 32);
    assert.ok(withSymbols.poolSize > 56);
    assert.ok(withSymbols.entropyBits > analyzePassword(options({ length: 32 })).entropyBits);
    assert.equal(analyzePassword(options({ length: 500 })).length, 64);
});
