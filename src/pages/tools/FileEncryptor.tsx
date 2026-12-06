import {
    ActionIcon,
    Alert,
    Badge,
    Button,
    Card,
    Container,
    Group,
    Paper,
    PasswordInput,
    Progress,
    SegmentedControl,
    Stack,
    Tabs,
    Text,
    Textarea,
    Tooltip,
} from "@mantine/core";
import { Dropzone } from "@mantine/dropzone";
import type { FileWithPath } from "@mantine/dropzone";
import {
    IconAlertCircle,
    IconArrowsExchange,
    IconCheck,
    IconDownload,
    IconFile,
    IconKey,
    IconLock,
    IconLockOpen,
    IconShieldCheck,
    IconTrash,
    IconUpload,
} from "@tabler/icons-react";
import { useMemo, useState } from "react";
import { Helmet } from "react-helmet-async";
import toast from "react-hot-toast";

import CopyBtn from "../../components/common/CopyBtn";
import type { EncryptedPayloadHeader } from "../../types/fileEncryptor";
import { downloadBlob } from "../../utils/downloadFile";
import {
    decryptBytes,
    decryptText,
    DEFAULT_PBKDF2_ITERATIONS,
    encryptBytes,
    encryptText,
    evaluatePassphraseStrength,
    generateRandomPassphrase,
    inspectEnvelope,
    resolveDecryptedFileName,
} from "../../utils/fileEncryptor";
import { formatFileSize } from "../../utils/fileSize";

type CryptoMode = "encrypt" | "decrypt";

type FileProcessResult = {
    blob: Blob;
    fileName: string;
    size: number;
    mode: CryptoMode;
    iterations: number;
};

function FileEncryptor() {
    const [activeTab, setActiveTab] = useState<string | null>("text");
    const [mode, setMode] = useState<CryptoMode>("encrypt");

    const [passphrase, setPassphrase] = useState("");
    const [confirmPassphrase, setConfirmPassphrase] = useState("");

    // Text mode state
    const [textInput, setTextInput] = useState("");
    const [textOutput, setTextOutput] = useState("");
    const [textError, setTextError] = useState<string | null>(null);
    const [textBusy, setTextBusy] = useState(false);

    // File mode state
    const [selectedFile, setSelectedFile] = useState<FileWithPath | null>(null);
    const [inspectedHeader, setInspectedHeader] = useState<EncryptedPayloadHeader | null>(null);
    const [fileResult, setFileResult] = useState<FileProcessResult | null>(null);
    const [fileError, setFileError] = useState<string | null>(null);
    const [fileBusy, setFileBusy] = useState(false);

    const strength = useMemo(() => evaluatePassphraseStrength(passphrase), [passphrase]);

    const handleModeChange = (next: string) => {
        setMode(next as CryptoMode);
        setTextOutput("");
        setTextError(null);
        setFileError(null);
        setFileResult(null);
    };

    const handleGeneratePassphrase = () => {
        const generated = generateRandomPassphrase(24);
        setPassphrase(generated);
        if (mode === "encrypt") {
            setConfirmPassphrase(generated);
        }
        toast.success("Generated a 24-character random passphrase");
    };

    const validatePassphrase = (): string | null => {
        if (!passphrase) {
            return "Please enter a passphrase.";
        }
        if (mode === "encrypt" && confirmPassphrase && confirmPassphrase !== passphrase) {
            return "Passphrases do not match.";
        }
        return null;
    };

    const handleProcessText = async () => {
        setTextError(null);
        const passError = validatePassphrase();
        if (passError) {
            setTextError(passError);
            return;
        }
        if (!textInput.trim() && mode === "decrypt") {
            setTextError("Please paste an encrypted message to decrypt.");
            return;
        }

        setTextBusy(true);
        try {
            if (mode === "encrypt") {
                const encrypted = await encryptText(textInput, passphrase);
                setTextOutput(encrypted);
                toast.success("Text encrypted locally");
            } else {
                const decrypted = await decryptText(textInput, passphrase);
                setTextOutput(decrypted);
                toast.success("Text decrypted locally");
            }
        } catch (error) {
            const message = error instanceof Error ? error.message : "Operation failed.";
            setTextError(message);
            setTextOutput("");
        } finally {
            setTextBusy(false);
        }
    };

    const handleSwapText = () => {
        if (!textOutput) {
            return;
        }
        setTextInput(textOutput);
        setTextOutput("");
        setTextError(null);
        setMode((prev) => (prev === "encrypt" ? "decrypt" : "encrypt"));
    };

    const handleDownloadTextOutput = () => {
        if (!textOutput) {
            return;
        }
        const blob = new Blob([textOutput], { type: "text/plain;charset=utf-8" });
        const fileName = mode === "encrypt" ? "encrypted-message.txt" : "decrypted-message.txt";
        downloadBlob(blob, fileName);
    };

    const handleFileDrop = async (files: FileWithPath[]) => {
        const file = files[0];
        if (!file) {
            return;
        }
        setSelectedFile(file);
        setFileResult(null);
        setFileError(null);
        setInspectedHeader(null);

        try {
            const headerSlice = new Uint8Array(await file.slice(0, 65536).arrayBuffer());
            const header = inspectEnvelope(headerSlice);
            setInspectedHeader(header);
            if (mode === "encrypt" && file.name.toLowerCase().endsWith(".enc")) {
                setMode("decrypt");
            }
        } catch {
            // Not a LENC file (normal when encrypting a plain file).
            setInspectedHeader(null);
        }
    };

    const handleProcessFile = async () => {
        setFileError(null);
        setFileResult(null);

        const passError = validatePassphrase();
        if (passError) {
            setFileError(passError);
            return;
        }
        if (!selectedFile) {
            setFileError("Please select a file first.");
            return;
        }

        setFileBusy(true);
        try {
            const bytes = new Uint8Array(await selectedFile.arrayBuffer());
            if (mode === "encrypt") {
                const encrypted = await encryptBytes(bytes, passphrase, {
                    name: selectedFile.name,
                    type: selectedFile.type || "application/octet-stream",
                });
                const copy = new Uint8Array(encrypted.byteLength);
                copy.set(encrypted);
                const blob = new Blob([copy.buffer], { type: "application/octet-stream" });
                const fileName = `${selectedFile.name}.enc`;
                downloadBlob(blob, fileName);
                setFileResult({
                    blob,
                    fileName,
                    size: blob.size,
                    mode: "encrypt",
                    iterations: DEFAULT_PBKDF2_ITERATIONS,
                });
                toast.success(`Encrypted ${selectedFile.name}`);
            } else {
                const { data, meta, iterations } = await decryptBytes(bytes, passphrase);
                const copy = new Uint8Array(data.byteLength);
                copy.set(data);
                const blob = new Blob([copy.buffer], {
                    type: meta.type || "application/octet-stream",
                });
                const fileName = resolveDecryptedFileName(selectedFile.name, meta);
                downloadBlob(blob, fileName);
                setFileResult({
                    blob,
                    fileName,
                    size: blob.size,
                    mode: "decrypt",
                    iterations,
                });
                toast.success(`Decrypted ${fileName}`);
            }
        } catch (error) {
            const message = error instanceof Error ? error.message : "File operation failed.";
            setFileError(message);
        } finally {
            setFileBusy(false);
        }
    };

    const handleClearFile = () => {
        setSelectedFile(null);
        setInspectedHeader(null);
        setFileResult(null);
        setFileError(null);
    };

    return (
        <>
            <Helmet>
                <title>File & Text Encryptor | Local Tools</title>
            </Helmet>

            <Container size="lg">
                <Text ta="center" fz={38} fw={300} mb={32} mt={12}>
                    <IconLock size={30} /> File & Text Encryptor
                </Text>

                <Text ta="center" fz={22} fw={300} mt={-34} mb={24} c="dimmed">
                    Encrypt and decrypt files or text with AES-256-GCM locally
                </Text>

                <Stack gap="md">
                    <Paper withBorder radius="md" p="md">
                        <Stack gap="md">
                            <Group justify="space-between" align="center" wrap="wrap" gap="sm">
                                <SegmentedControl
                                    value={mode}
                                    onChange={handleModeChange}
                                    data={[
                                        { label: "Encrypt", value: "encrypt" },
                                        { label: "Decrypt", value: "decrypt" },
                                    ]}
                                />

                                <Group gap="xs">
                                    <Badge variant="light" color="teal">
                                        AES-256-GCM
                                    </Badge>
                                    <Badge variant="light" color="gray">
                                        PBKDF2-SHA256 ({DEFAULT_PBKDF2_ITERATIONS.toLocaleString()})
                                    </Badge>
                                </Group>
                            </Group>

                            <Group align="flex-end" wrap="wrap" gap="sm">
                                <PasswordInput
                                    label="Passphrase"
                                    placeholder={
                                        mode === "encrypt"
                                            ? "Enter a strong passphrase..."
                                            : "Enter the passphrase used to encrypt..."
                                    }
                                    value={passphrase}
                                    onChange={(event) => setPassphrase(event.currentTarget.value)}
                                    style={{ flex: 1, minWidth: 240 }}
                                />

                                {mode === "encrypt" && (
                                    <PasswordInput
                                        label="Confirm passphrase (optional)"
                                        placeholder="Re-enter passphrase to avoid typos"
                                        value={confirmPassphrase}
                                        onChange={(event) =>
                                            setConfirmPassphrase(event.currentTarget.value)
                                        }
                                        error={
                                            confirmPassphrase && confirmPassphrase !== passphrase
                                                ? "Passphrases do not match"
                                                : null
                                        }
                                        style={{ flex: 1, minWidth: 240 }}
                                    />
                                )}

                                {mode === "encrypt" && (
                                    <Group gap={6} mb={2}>
                                        <Tooltip label="Generate strong random passphrase">
                                            <Button
                                                variant="light"
                                                leftSection={<IconKey size={16} />}
                                                onClick={handleGeneratePassphrase}
                                            >
                                                Generate
                                            </Button>
                                        </Tooltip>
                                        {passphrase && <CopyBtn value={passphrase} />}
                                    </Group>
                                )}
                            </Group>

                            {mode === "encrypt" && passphrase && (
                                <Group gap="sm" align="center">
                                    <Progress
                                        value={strength.score}
                                        color={strength.color}
                                        size="sm"
                                        style={{ flex: 1 }}
                                        aria-label="Passphrase strength"
                                    />
                                    <Badge size="sm" variant="light" color={strength.color}>
                                        {strength.label}
                                    </Badge>
                                </Group>
                            )}
                        </Stack>
                    </Paper>

                    <Tabs value={activeTab} onChange={setActiveTab}>
                        <Tabs.List mb="md">
                            <Tabs.Tab value="text">Text</Tabs.Tab>
                            <Tabs.Tab value="file">File</Tabs.Tab>
                        </Tabs.List>

                        <Tabs.Panel value="text">
                            <Stack gap="md">
                                <Textarea
                                    label={
                                        mode === "encrypt"
                                            ? "Plaintext message"
                                            : "Encrypted message (armored or Base64)"
                                    }
                                    placeholder={
                                        mode === "encrypt"
                                            ? "Enter secret notes, credentials, or text to encrypt..."
                                            : "Paste the -----BEGIN LOCAL-TOOLS ENCRYPTED MESSAGE----- block..."
                                    }
                                    minRows={5}
                                    maxRows={12}
                                    autosize
                                    value={textInput}
                                    onChange={(event) => setTextInput(event.currentTarget.value)}
                                    styles={{
                                        input: {
                                            fontFamily: "var(--mantine-font-family-monospace)",
                                        },
                                    }}
                                />

                                <Group justify="space-between" wrap="wrap">
                                    <Button
                                        loading={textBusy}
                                        leftSection={
                                            mode === "encrypt" ? (
                                                <IconLock size={16} />
                                            ) : (
                                                <IconLockOpen size={16} />
                                            )
                                        }
                                        onClick={() => void handleProcessText()}
                                    >
                                        {mode === "encrypt" ? "Encrypt Text" : "Decrypt Text"}
                                    </Button>

                                    <Group gap="xs">
                                        {textOutput && (
                                            <Button
                                                size="xs"
                                                variant="light"
                                                leftSection={<IconArrowsExchange size={14} />}
                                                onClick={handleSwapText}
                                            >
                                                Move output to input
                                            </Button>
                                        )}
                                        <Button
                                            size="xs"
                                            variant="subtle"
                                            color="red"
                                            disabled={!textInput && !textOutput}
                                            onClick={() => {
                                                setTextInput("");
                                                setTextOutput("");
                                                setTextError(null);
                                            }}
                                        >
                                            Clear
                                        </Button>
                                    </Group>
                                </Group>

                                {textError && (
                                    <Alert icon={<IconAlertCircle size={18} />} color="red">
                                        {textError}
                                    </Alert>
                                )}

                                {textOutput && (
                                    <Paper withBorder radius="md" p="md">
                                        <Stack gap="xs">
                                            <Group justify="space-between" align="center">
                                                <Text size="sm" fw={500}>
                                                    {mode === "encrypt"
                                                        ? "Encrypted Output"
                                                        : "Decrypted Plaintext"}
                                                </Text>
                                                <Group gap="xs">
                                                    <CopyBtn value={textOutput} />
                                                    <Button
                                                        size="xs"
                                                        variant="light"
                                                        leftSection={<IconDownload size={14} />}
                                                        onClick={handleDownloadTextOutput}
                                                    >
                                                        Download .txt
                                                    </Button>
                                                </Group>
                                            </Group>

                                            <Textarea
                                                readOnly
                                                value={textOutput}
                                                minRows={5}
                                                maxRows={14}
                                                autosize
                                                styles={{
                                                    input: {
                                                        fontFamily:
                                                            "var(--mantine-font-family-monospace)",
                                                    },
                                                }}
                                            />
                                        </Stack>
                                    </Paper>
                                )}
                            </Stack>
                        </Tabs.Panel>

                        <Tabs.Panel value="file">
                            <Stack gap="md">
                                <Dropzone
                                    onDrop={(files) => void handleFileDrop(files)}
                                    multiple={false}
                                >
                                    <Group
                                        justify="center"
                                        gap="md"
                                        mih={120}
                                        style={{ pointerEvents: "none" }}
                                    >
                                        <IconUpload size={36} stroke={1.5} />
                                        <div>
                                            <Text size="lg" inline>
                                                Drop a file here or click to select
                                            </Text>
                                            <Text size="sm" c="dimmed" inline mt={6}>
                                                {mode === "encrypt"
                                                    ? "Outputs a portable .enc file with authenticated filename metadata"
                                                    : "Drop a .enc file created by Local Tools to restore the original file"}
                                            </Text>
                                        </div>
                                    </Group>
                                </Dropzone>

                                {selectedFile && (
                                    <Card withBorder radius="md" p="md">
                                        <Stack gap="sm">
                                            <Group justify="space-between" wrap="wrap">
                                                <Group gap="xs">
                                                    <IconFile size={18} />
                                                    <Text fw={500} size="sm">
                                                        {selectedFile.name}
                                                    </Text>
                                                    <Badge variant="light" color="gray" size="sm">
                                                        {formatFileSize(selectedFile.size)}
                                                    </Badge>
                                                    {inspectedHeader && (
                                                        <Badge
                                                            variant="light"
                                                            color="teal"
                                                            size="sm"
                                                        >
                                                            LENC v{inspectedHeader.version}
                                                        </Badge>
                                                    )}
                                                </Group>

                                                <ActionIcon
                                                    variant="subtle"
                                                    color="red"
                                                    aria-label="Remove selected file"
                                                    onClick={handleClearFile}
                                                >
                                                    <IconTrash size={16} />
                                                </ActionIcon>
                                            </Group>

                                            {inspectedHeader && (
                                                <Text size="xs" c="dimmed">
                                                    Detected encrypted container ·{" "}
                                                    {inspectedHeader.iterations.toLocaleString()}{" "}
                                                    PBKDF2 iterations
                                                    {inspectedHeader.meta.name
                                                        ? ` · Original name: ${inspectedHeader.meta.name}`
                                                        : ""}
                                                </Text>
                                            )}

                                            <Group>
                                                <Button
                                                    loading={fileBusy}
                                                    leftSection={
                                                        mode === "encrypt" ? (
                                                            <IconLock size={16} />
                                                        ) : (
                                                            <IconLockOpen size={16} />
                                                        )
                                                    }
                                                    onClick={() => void handleProcessFile()}
                                                >
                                                    {mode === "encrypt"
                                                        ? "Encrypt & Download .enc"
                                                        : "Decrypt & Restore File"}
                                                </Button>
                                            </Group>
                                        </Stack>
                                    </Card>
                                )}

                                {fileError && (
                                    <Alert icon={<IconAlertCircle size={18} />} color="red">
                                        {fileError}
                                    </Alert>
                                )}

                                {fileResult && (
                                    <Alert
                                        icon={<IconCheck size={18} />}
                                        color="teal"
                                        title={
                                            fileResult.mode === "encrypt"
                                                ? "File encrypted successfully"
                                                : "File decrypted successfully"
                                        }
                                    >
                                        <Group justify="space-between" align="center" wrap="wrap">
                                            <Text size="sm">
                                                {fileResult.fileName} (
                                                {formatFileSize(fileResult.size)})
                                            </Text>
                                            <Button
                                                size="xs"
                                                variant="light"
                                                color="teal"
                                                leftSection={<IconDownload size={14} />}
                                                onClick={() =>
                                                    downloadBlob(
                                                        fileResult.blob,
                                                        fileResult.fileName,
                                                    )
                                                }
                                            >
                                                Download again
                                            </Button>
                                        </Group>
                                    </Alert>
                                )}
                            </Stack>
                        </Tabs.Panel>
                    </Tabs>

                    <Group justify="center" gap="xs">
                        <IconShieldCheck size={16} color="var(--mantine-color-teal-6)" />
                        <Text size="sm" c="dimmed">
                            All encryption and decryption happens strictly in memory via Web Crypto
                            — passphrases and files are never uploaded or stored.
                        </Text>
                    </Group>
                </Stack>
            </Container>
        </>
    );
}

export default FileEncryptor;
