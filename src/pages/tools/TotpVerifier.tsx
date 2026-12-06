import {
    ActionIcon,
    Alert,
    Badge,
    Button,
    Container,
    Group,
    NumberInput,
    Paper,
    PasswordInput,
    SegmentedControl,
    Select,
    Stack,
    Text,
    TextInput,
} from "@mantine/core";
import {
    IconAlertCircle,
    IconAuth2fa,
    IconCheck,
    IconKey,
    IconShieldCheck,
    IconX,
} from "@tabler/icons-react";
import { useEffect, useMemo, useState } from "react";
import { Helmet } from "react-helmet-async";
import toast from "react-hot-toast";

import CopyBtn from "../../components/common/CopyBtn";
import TotpCodeCard from "../../components/tools/TotpVerifier/TotpCodeCard";
import type { TotpAlgorithm, TotpDigits, TotpWindowCodes } from "../../types/totp";
import {
    buildOtpAuthUri,
    DEFAULT_TOTP_ALGORITHM,
    DEFAULT_TOTP_DIGITS,
    DEFAULT_TOTP_PERIOD,
    generateRandomSecret,
    generateTotpWindow,
    parseOtpAuthUri,
    verifyTotpCode,
} from "../../utils/totp";

function TotpVerifier() {
    const [secretInput, setSecretInput] = useState("");
    const [issuer, setIssuer] = useState("");
    const [account, setAccount] = useState("");
    const [algorithm, setAlgorithm] = useState<TotpAlgorithm>(DEFAULT_TOTP_ALGORITHM);
    const [digits, setDigits] = useState<TotpDigits>(DEFAULT_TOTP_DIGITS);
    const [period, setPeriod] = useState<number>(DEFAULT_TOTP_PERIOD);
    const [periodInput, setPeriodInput] = useState<number | string>(DEFAULT_TOTP_PERIOD);

    const [nowMs, setNowMs] = useState(() => Date.now());
    const [windowCodes, setWindowCodes] = useState<TotpWindowCodes | null>(null);
    const [error, setError] = useState<string | null>(null);
    const [verifyInput, setVerifyInput] = useState("");

    useEffect(() => {
        const trimmed = secretInput.trim();
        if (!trimmed || trimmed.toLowerCase().startsWith("otpauth://")) {
            return;
        }
        const timer = window.setInterval(() => {
            setNowMs(Date.now());
        }, 1000);
        return () => window.clearInterval(timer);
    }, [secretInput]);

    useEffect(() => {
        let cancelled = false;
        const trimmed = secretInput.trim();
        if (!trimmed) {
            setWindowCodes(null);
            setError(null);
            return;
        }
        if (trimmed.toLowerCase().startsWith("otpauth://")) {
            setWindowCodes(null);
            return;
        }

        generateTotpWindow(trimmed, nowMs, { algorithm, digits, period })
            .then((codes) => {
                if (!cancelled) {
                    setWindowCodes(codes);
                    setError(null);
                }
            })
            .catch((err) => {
                if (!cancelled) {
                    setWindowCodes(null);
                    setError(err instanceof Error ? err.message : "Could not generate TOTP code.");
                }
            });

        return () => {
            cancelled = true;
        };
    }, [secretInput, algorithm, digits, period, nowMs]);

    const handleSecretChange = (value: string) => {
        if (value.trim().toLowerCase().startsWith("otpauth://")) {
            try {
                const parsed = parseOtpAuthUri(value);
                setSecretInput(parsed.secret);
                setIssuer(parsed.issuer);
                setAccount(parsed.account);
                setAlgorithm(parsed.algorithm);
                setDigits(parsed.digits);
                setPeriod(parsed.period);
                setPeriodInput(parsed.period);
                setNowMs(Date.now());
                setError(null);
                toast.success("Imported parameters from otpauth:// URI");
                return;
            } catch (err) {
                setSecretInput(value);
                setError(err instanceof Error ? err.message : "Invalid otpauth:// URI.");
                return;
            }
        }
        setSecretInput(value);
        setNowMs(Date.now());
    };

    const handleGenerateTestSecret = () => {
        const secret = generateRandomSecret(20);
        setSecretInput(secret);
        setIssuer("Local Tools");
        setAccount("demo@example.com");
        setAlgorithm(DEFAULT_TOTP_ALGORITHM);
        setDigits(DEFAULT_TOTP_DIGITS);
        setPeriod(DEFAULT_TOTP_PERIOD);
        setPeriodInput(DEFAULT_TOTP_PERIOD);
        setNowMs(Date.now());
        toast.success("Generated a 160-bit Base32 test secret");
    };

    const handleClear = () => {
        setSecretInput("");
        setIssuer("");
        setAccount("");
        setVerifyInput("");
        setWindowCodes(null);
        setError(null);
    };

    const verification = useMemo(
        () => verifyTotpCode(verifyInput, windowCodes),
        [verifyInput, windowCodes],
    );

    const exportedUri = useMemo(() => {
        if (!windowCodes || !secretInput.trim()) {
            return "";
        }
        return buildOtpAuthUri({
            secret: secretInput,
            issuer,
            account,
            algorithm,
            digits,
            period,
        });
    }, [windowCodes, secretInput, issuer, account, algorithm, digits, period]);

    return (
        <>
            <Helmet>
                <title>2FA / TOTP Verifier | Local Tools</title>
            </Helmet>

            <Container size="lg">
                <Text ta="center" fz={38} fw={300} mb={32} mt={12}>
                    <IconAuth2fa size={30} /> 2FA / TOTP Verifier
                </Text>

                <Text ta="center" fz={22} fw={300} mt={-34} mb={24} c="dimmed">
                    Generate live 2FA codes and verify backup secrets offline
                </Text>

                <Stack gap="md">
                    <Paper withBorder radius="md" p="md">
                        <Stack gap="md">
                            <Group align="flex-end" wrap="wrap" gap="sm">
                                <PasswordInput
                                    label="Base32 Secret Key or otpauth:// URI"
                                    placeholder="Paste Base32 secret (e.g. JBSWY3DPEHPK3PXP) or otpauth://totp/..."
                                    value={secretInput}
                                    onChange={(event) =>
                                        handleSecretChange(event.currentTarget.value)
                                    }
                                    style={{ flex: 1, minWidth: 260 }}
                                    styles={{
                                        input: {
                                            fontFamily: "var(--mantine-font-family-monospace)",
                                        },
                                    }}
                                />

                                <Group gap="xs" mb={2}>
                                    <Button
                                        variant="light"
                                        leftSection={<IconKey size={16} />}
                                        onClick={handleGenerateTestSecret}
                                    >
                                        Test Secret
                                    </Button>
                                    {secretInput && <CopyBtn value={secretInput} />}
                                    <Button
                                        variant="subtle"
                                        color="red"
                                        disabled={!secretInput && !verifyInput}
                                        onClick={handleClear}
                                    >
                                        Clear
                                    </Button>
                                </Group>
                            </Group>

                            <Group grow align="flex-end" wrap="wrap" gap="sm">
                                <Select
                                    label="Algorithm"
                                    value={algorithm}
                                    onChange={(val) =>
                                        setAlgorithm((val as TotpAlgorithm) || "SHA-1")
                                    }
                                    data={["SHA-1", "SHA-256", "SHA-512"]}
                                    allowDeselect={false}
                                />

                                <div>
                                    <Text size="sm" fw={500} mb={4}>
                                        Digits
                                    </Text>
                                    <SegmentedControl
                                        fullWidth
                                        value={String(digits)}
                                        onChange={(val) => setDigits(val === "8" ? 8 : 6)}
                                        data={[
                                            { label: "6 digits", value: "6" },
                                            { label: "8 digits", value: "8" },
                                        ]}
                                    />
                                </div>

                                <NumberInput
                                    label="Period (seconds)"
                                    value={periodInput}
                                    min={5}
                                    max={300}
                                    step={5}
                                    onChange={(val) => {
                                        setPeriodInput(val);
                                        const numeric = Number(val);
                                        if (
                                            val !== "" &&
                                            Number.isFinite(numeric) &&
                                            numeric >= 5
                                        ) {
                                            setPeriod(Math.min(300, Math.round(numeric)));
                                        }
                                    }}
                                    onBlur={() => setPeriodInput(period)}
                                />
                            </Group>
                        </Stack>
                    </Paper>

                    {error && (
                        <Alert icon={<IconAlertCircle size={18} />} color="red">
                            {error}
                        </Alert>
                    )}

                    {windowCodes && (
                        <TotpCodeCard windowCodes={windowCodes} issuer={issuer} account={account} />
                    )}

                    <Paper withBorder radius="md" p="md">
                        <Stack gap="sm">
                            <Group align="flex-end" wrap="wrap" gap="sm">
                                <TextInput
                                    label="Verify a 2FA code (checks current and ±1 time step)"
                                    placeholder={digits === 8 ? "e.g. 1234 5678" : "e.g. 123 456"}
                                    value={verifyInput}
                                    onChange={(event) => setVerifyInput(event.currentTarget.value)}
                                    style={{ flex: 1, minWidth: 220 }}
                                    styles={{
                                        input: {
                                            fontFamily: "var(--mantine-font-family-monospace)",
                                        },
                                    }}
                                    rightSection={
                                        verifyInput ? (
                                            <ActionIcon
                                                variant="subtle"
                                                size="sm"
                                                aria-label="Clear verification code"
                                                onClick={() => setVerifyInput("")}
                                            >
                                                <IconX size={14} />
                                            </ActionIcon>
                                        ) : null
                                    }
                                />

                                {verification.status === "match" && (
                                    <Badge
                                        size="lg"
                                        color={verification.stepOffset === 0 ? "teal" : "yellow"}
                                        leftSection={<IconCheck size={14} />}
                                        mb={4}
                                    >
                                        {verification.stepOffset === 0
                                            ? "Matches current code"
                                            : verification.stepOffset === -1
                                              ? "Matches previous step (−1)"
                                              : "Matches next step (+1)"}
                                    </Badge>
                                )}

                                {verification.status === "mismatch" && (
                                    <Badge
                                        size="lg"
                                        color="red"
                                        leftSection={<IconX size={14} />}
                                        mb={4}
                                    >
                                        Code does not match
                                    </Badge>
                                )}
                            </Group>

                            {exportedUri && (
                                <Group justify="space-between" align="center" wrap="nowrap">
                                    <Text
                                        size="xs"
                                        c="dimmed"
                                        truncate="end"
                                        style={{
                                            fontFamily: "var(--mantine-font-family-monospace)",
                                        }}
                                    >
                                        {exportedUri}
                                    </Text>
                                    <CopyBtn value={exportedUri} />
                                </Group>
                            )}
                        </Stack>
                    </Paper>

                    <Group justify="center" gap="xs">
                        <IconShieldCheck size={16} color="var(--mantine-color-teal-6)" />
                        <Text size="sm" c="dimmed">
                            TOTP codes are computed strictly in memory via Web Crypto HMAC — your
                            2FA secret is never stored or transmitted.
                        </Text>
                    </Group>
                </Stack>
            </Container>
        </>
    );
}

export default TotpVerifier;
