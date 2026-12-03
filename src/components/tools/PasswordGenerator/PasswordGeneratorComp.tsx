import {
    Accordion,
    ActionIcon,
    Badge,
    Box,
    Button,
    Checkbox,
    CopyButton,
    Grid,
    Group,
    NumberInput,
    Progress,
    Slider,
    Stack,
    Switch,
    Text,
    Textarea,
    Tooltip,
} from "@mantine/core";
import { IconCheck, IconCopy, IconEye, IconEyeOff, IconRefresh } from "@tabler/icons-react";
import { useEffect, useMemo, useState } from "react";
import {
    analyzePassword,
    DEFAULT_PASSWORD_OPTIONS,
    generatePassword,
    getActiveCharacterTypes,
    MAX_PASSWORD_LENGTH,
    MIN_PASSWORD_LENGTH,
    normalizePasswordLength,
    type CharacterTypeKey,
    type PasswordOptions,
} from "../../../utils/passwordGenerator";

const CHARACTER_TYPE_FIELDS: { key: CharacterTypeKey; label: string; description: string }[] = [
    { key: "lowercase", label: "Lowercase letters", description: "a-z" },
    { key: "uppercase", label: "Uppercase letters", description: "A-Z" },
    { key: "numbers", label: "Numbers", description: "0-9" },
    { key: "symbols", label: "Symbols", description: "@#$%^&*" },
];

function PasswordGeneratorComp() {
    const [options, setOptions] = useState<PasswordOptions>(DEFAULT_PASSWORD_OPTIONS);
    const [password, setPassword] = useState<string>(() =>
        generatePassword(DEFAULT_PASSWORD_OPTIONS),
    );
    const [revealed, setRevealed] = useState(true);

    useEffect(() => {
        if (getActiveCharacterTypes(options).length === 0) {
            return;
        }

        setPassword(generatePassword(options));
    }, [options]);

    const analysis = useMemo(() => analyzePassword(options), [options]);
    const activeTypeCount = getActiveCharacterTypes(options).length;
    const displayedPassword = revealed ? password : "•".repeat(password.length);

    function updateOption<K extends keyof PasswordOptions>(key: K, value: PasswordOptions[K]) {
        setOptions((current) => ({ ...current, [key]: value }));
    }

    function handleLengthChange(value: number | string) {
        const parsed = typeof value === "number" ? value : Number.parseInt(value, 10);
        if (Number.isFinite(parsed)) {
            updateOption("length", parsed);
        }
    }

    function toggleCharacterType(type: CharacterTypeKey, checked: boolean) {
        // The generator needs at least one pool of characters to draw from.
        if (!checked && activeTypeCount <= 1) {
            return;
        }

        updateOption(type, checked);
    }

    function regeneratePassword() {
        setPassword(generatePassword(options));
    }

    return (
        <Box mx="auto" mt={32}>
            <Group justify="space-between" align="flex-end" gap="md">
                <Box>
                    <Text fw={500} fz={14}>
                        Generated password
                    </Text>
                    <Text c="dimmed" fz={12}>
                        Created on your device, never saved or sent anywhere.
                    </Text>
                </Box>

                <Group gap={4}>
                    <Tooltip label={revealed ? "Hide password" : "Show password"}>
                        <ActionIcon
                            variant="subtle"
                            color="gray"
                            size="md"
                            aria-label={revealed ? "Hide password" : "Show password"}
                            onClick={() => setRevealed((current) => !current)}
                        >
                            {revealed ? <IconEyeOff size={18} /> : <IconEye size={18} />}
                        </ActionIcon>
                    </Tooltip>

                    <CopyButton value={password} timeout={2000}>
                        {({ copied, copy }) => (
                            <Tooltip label={copied ? "Copied" : "Copy password"}>
                                <ActionIcon
                                    variant="subtle"
                                    color={copied ? "teal" : "gray"}
                                    size="md"
                                    aria-label="Copy password"
                                    onClick={copy}
                                >
                                    {copied ? <IconCheck size={18} /> : <IconCopy size={18} />}
                                </ActionIcon>
                            </Tooltip>
                        )}
                    </CopyButton>
                </Group>
            </Group>

            <Textarea
                mt={8}
                value={displayedPassword}
                readOnly
                autosize
                minRows={2}
                maxRows={4}
                spellCheck={false}
                autoComplete="off"
                aria-label="Generated password"
                onFocus={(event) => event.currentTarget.select()}
                styles={{
                    input: {
                        fontFamily: "var(--mantine-font-family-monospace)",
                        fontSize: 22,
                        lineHeight: 1.4,
                        letterSpacing: "0.02em",
                    },
                }}
            />

            <Accordion defaultValue="Setting" mt={12}>
                <Accordion.Item value="Setting">
                    <Accordion.Control>Password setting</Accordion.Control>
                    <Accordion.Panel>
                        <Grid>
                            <Grid.Col span={{ base: 12, md: 6, lg: 4 }}>
                                <NumberInput
                                    label="Password length"
                                    description="8-64 characters. Longer passwords are exponentially harder to crack."
                                    value={options.length}
                                    onChange={handleLengthChange}
                                    min={MIN_PASSWORD_LENGTH}
                                    max={MAX_PASSWORD_LENGTH}
                                    step={1}
                                    clampBehavior="blur"
                                    allowDecimal={false}
                                    allowNegative={false}
                                />

                                <Slider
                                    mt={12}
                                    value={normalizePasswordLength(options.length)}
                                    onChange={(value) => updateOption("length", value)}
                                    min={MIN_PASSWORD_LENGTH}
                                    max={MAX_PASSWORD_LENGTH}
                                    step={1}
                                    marks={[
                                        { value: MIN_PASSWORD_LENGTH, label: "8" },
                                        { value: 32, label: "32" },
                                        { value: MAX_PASSWORD_LENGTH, label: "64" },
                                    ]}
                                />
                            </Grid.Col>

                            <Grid.Col span={{ base: 12, md: 6, lg: 4 }}>
                                <Text fw={500} fz={14}>
                                    Character types
                                </Text>
                                <Text c="dimmed" fz={12}>
                                    At least one type must stay selected.
                                </Text>

                                <Stack gap="sm" mt={12}>
                                    {CHARACTER_TYPE_FIELDS.map(({ key, label, description }) => {
                                        const checked = options[key];
                                        const isLastSelectedType = checked && activeTypeCount <= 1;

                                        return (
                                            <Checkbox
                                                key={key}
                                                checked={checked}
                                                disabled={isLastSelectedType}
                                                label={label}
                                                description={description}
                                                onChange={(event) =>
                                                    toggleCharacterType(
                                                        key,
                                                        event.currentTarget.checked,
                                                    )
                                                }
                                            />
                                        );
                                    })}
                                </Stack>
                            </Grid.Col>

                            <Grid.Col span={{ base: 12, md: 6, lg: 4 }}>
                                <Text fw={500} fz={14}>
                                    Readability
                                </Text>
                                <Text c="dimmed" fz={12}>
                                    Fine tune how easy the password is to read and type.
                                </Text>

                                <Stack gap="md" mt={12}>
                                    <Switch
                                        checked={options.avoidLookAlike}
                                        label="Avoid look-alike characters"
                                        description="Skips i, l, 1, O, 0 and so on so the password is easier to read."
                                        onChange={(event) =>
                                            updateOption(
                                                "avoidLookAlike",
                                                event.currentTarget.checked,
                                            )
                                        }
                                    />

                                    <Switch
                                        checked={options.useEverySelectedType}
                                        label="Use every selected type"
                                        description="Guarantees at least one character from each type you selected."
                                        onChange={(event) =>
                                            updateOption(
                                                "useEverySelectedType",
                                                event.currentTarget.checked,
                                            )
                                        }
                                    />
                                </Stack>
                            </Grid.Col>
                        </Grid>

                        <Text c="dimmed" fz={12} mt={12}>
                            Randomness comes from the Web Crypto API. Nothing is stored in your
                            browser, logged or sent to a server.
                        </Text>
                    </Accordion.Panel>
                </Accordion.Item>
            </Accordion>

            <Group justify="space-between" align="center" mt={24} mb={6}>
                <Text fw={500} fz={14}>
                    Strength
                </Text>

                <Badge variant="light" color={analysis.strength.color} radius="sm">
                    {analysis.strength.label}
                </Badge>
            </Group>

            <Progress
                value={analysis.strength.progress}
                color={analysis.strength.color}
                size="lg"
            />

            <Text c="dimmed" fz={12} mt={8}>
                {analysis.strength.description} Rough offline crack time at 10 billion guesses per
                second:{" "}
                <Text span fw={600} c="var(--mantine-color-text)">
                    {analysis.crackTime}
                </Text>
                .
            </Text>

            <Grid mt={20}>
                <Grid.Col span={4}>
                    <Text fz={24} fw={300}>
                        {Math.round(analysis.entropyBits)} bits
                    </Text>
                    <Text c="dimmed" fz={12}>
                        Entropy
                    </Text>
                </Grid.Col>

                <Grid.Col span={4}>
                    <Text fz={24} fw={300}>
                        {analysis.poolSize} chars
                    </Text>
                    <Text c="dimmed" fz={12}>
                        Character pool
                    </Text>
                </Grid.Col>

                <Grid.Col span={4}>
                    <Text fz={24} fw={300}>
                        {analysis.activeTypeCount} of {analysis.totalTypeCount}
                    </Text>
                    <Text c="dimmed" fz={12}>
                        Character types
                    </Text>
                </Grid.Col>
            </Grid>

            <Group justify="flex-end" mb={16} mt={22}>
                <Button variant="light" leftSection={<IconRefresh />} onClick={regeneratePassword}>
                    Generate new password
                </Button>

            
            </Group>
        </Box>
    );
}

export default PasswordGeneratorComp;
