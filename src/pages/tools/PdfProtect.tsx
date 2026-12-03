import {
    Accordion,
    Alert,
    Box,
    Button,
    Container,
    Grid,
    Group,
    PasswordInput,
    Progress,
    Text,
} from "@mantine/core";
import {
    IconAlertTriangle,
    IconDownload,
    IconReload,
    IconShieldLock,
    IconTrash,
} from "@tabler/icons-react";
import { PDFDocument } from "pdf-lib";
import { useRef, useState } from "react";
import { Helmet } from "react-helmet-async";
import toast from "react-hot-toast";
import PdfDropZone from "../../components/tools/PdfProtect/PdfDropZone";
import PdfFileCard from "../../components/tools/PdfProtect/PdfFileCard";
import type { PickedPdf, ProtectedPdfResult } from "../../types/pdfProtect";
import { downloadBlob } from "../../utils/downloadFile";
import { formatFileSize } from "../../utils/fileSize";
import {
    isEncryptedPdfError,
    MAX_PDF_PASSWORD_BYTES,
    pdfPasswordByteLength,
    protectPdf,
    protectedPdfFileName,
    validatePdfPasswords,
} from "../../utils/pdfEncrypt";

const MAX_FILE_BYTES = 100 * 1024 ** 2;

type PasswordStrength = {
    value: number;
    label: string;
    color: string;
};

function getPasswordStrength(password: string): PasswordStrength {
    let score = 0;
    if (password.length >= 8) {
        score += 30;
    }
    if (password.length >= 12) {
        score += 20;
    }
    if (/[a-z]/.test(password) && /[A-Z]/.test(password)) {
        score += 15;
    }
    if (/\d/.test(password)) {
        score += 15;
    }
    if (/[^A-Za-z0-9]/.test(password)) {
        score += 20;
    }

    const value = Math.min(100, score);
    if (value >= 80) {
        return { value, label: "Strong", color: "teal" };
    }
    if (value >= 50) {
        return { value, label: "Good", color: "yellow" };
    }
    return { value, label: "Weak", color: "red" };
}

function PdfProtect() {
    const [picked, setPicked] = useState<PickedPdf | null>(null);
    const [reading, setReading] = useState(false);
    const [isProtecting, setIsProtecting] = useState(false);
    const [password, setPassword] = useState("");
    const [confirmation, setConfirmation] = useState("");
    const [result, setResult] = useState<ProtectedPdfResult | null>(null);
    const [fileError, setFileError] = useState<string | null>(null);
    const [actionError, setActionError] = useState<string | null>(null);
    const pickSequence = useRef(0);

    const strength = getPasswordStrength(password);
    const tooLong = pdfPasswordByteLength(password) > MAX_PDF_PASSWORD_BYTES;
    const mismatch = confirmation.length > 0 && password !== confirmation;
    const canEncrypt = picked !== null && validatePdfPasswords(password, confirmation) === null;

    async function pickFile(file: File) {
        if (file.size > MAX_FILE_BYTES) {
            const message = "That PDF is larger than 100 MB.";
            setFileError(message);
            toast.error(message);
            return;
        }

        const sequence = pickSequence.current + 1;
        pickSequence.current = sequence;
        setReading(true);
        setFileError(null);
        setActionError(null);

        try {
            const bytes = new Uint8Array(await file.arrayBuffer());
            const document = await PDFDocument.load(bytes, { updateMetadata: false });
            const pageCount = document.getPageCount();

            if (pageCount === 0) {
                throw new Error("This PDF has no pages.");
            }
            if (pickSequence.current !== sequence) {
                return;
            }

            setPicked({ file, bytes, pageCount });
            setResult(null);
            toast.success(`${file.name} added`);
        } catch (error) {
            if (pickSequence.current !== sequence) {
                return;
            }

            const message = isEncryptedPdfError(error)
                ? "That PDF is already password protected."
                : error instanceof Error && error.message === "This PDF has no pages."
                  ? error.message
                  : "That file could not be read as a PDF.";
            setFileError(message);
            toast.error(message);
        } finally {
            if (pickSequence.current === sequence) {
                setReading(false);
            }
        }
    }

    function clearFile() {
        pickSequence.current += 1;
        setPicked(null);
        setReading(false);
        setFileError(null);
        setActionError(null);
    }

    async function encryptPdf() {
        if (!picked) {
            return;
        }

        const validationError = validatePdfPasswords(password, confirmation);
        if (validationError) {
            toast.error(validationError);
            return;
        }

        setIsProtecting(true);
        setFileError(null);
        setActionError(null);

        try {
            const bytes = await protectPdf(picked.bytes, { userPassword: password });
            const blob = new Blob([bytes.buffer as ArrayBuffer], {
                type: "application/pdf",
            });

            setResult({
                blob,
                name: protectedPdfFileName(picked.file.name),
                size: blob.size,
                pageCount: picked.pageCount,
            });
            setPassword("");
            setConfirmation("");
            toast.success("PDF protected");
        } catch (error) {
            const message = isEncryptedPdfError(error)
                ? "That PDF is already password protected."
                : error instanceof Error
                  ? error.message
                  : "The PDF could not be protected.";
            setActionError(message);
            toast.error(message);
        } finally {
            setIsProtecting(false);
        }
    }

    function downloadResult() {
        if (result) {
            downloadBlob(result.blob, result.name);
        }
    }

    function protectAgain() {
        pickSequence.current += 1;
        setPicked(null);
        setReading(false);
        setPassword("");
        setConfirmation("");
        setResult(null);
        setFileError(null);
        setActionError(null);
    }

    const fileErrorAlert = fileError ? (
        <Alert
            color="yellow"
            variant="light"
            icon={<IconAlertTriangle />}
            title="This PDF could not be used"
            mb={16}
        >
            <Text size="sm">{fileError}</Text>
        </Alert>
    ) : null;

    const actionErrorAlert = actionError ? (
        <Alert
            color="red"
            variant="light"
            icon={<IconAlertTriangle />}
            title="The PDF could not be protected"
            mb={16}
        >
            <Text size="sm">{actionError}</Text>
        </Alert>
    ) : null;

    return (
        <>
            <Helmet>
                <title>Protect PDF | Local Tools</title>
            </Helmet>

            <Container size={"lg"}>
                <Text ta={"center"} fz={38} fw={300} mb={32} mt={12}>
                    <IconShieldLock size={30} /> Protect a PDF
                </Text>

                <Text ta={"center"} fz={22} fw={300} mt={-34} c="dimmed">
                    Add an opening password with AES-256 encryption, no server upload required
                </Text>

                <Box mx="auto" mt={32}>
                    {!result && (
                        <Box pos="relative">
                            <PdfDropZone
                                onPick={(file) => void pickFile(file)}
                                disabled={isProtecting}
                                loading={reading}
                            />

                            <Accordion defaultValue="Setting" mt={12}>
                                <Accordion.Item value="Setting">
                                    <Accordion.Control>Password setting</Accordion.Control>

                                    <Accordion.Panel>
                                        <Grid>
                                            <Grid.Col span={{ base: 12, md: 6 }}>
                                                <PasswordInput
                                                    label="Password"
                                                    description="The password readers must enter to open the PDF"
                                                    placeholder="Enter any password"
                                                    value={password}
                                                    onChange={(event) =>
                                                        setPassword(event.currentTarget.value)
                                                    }
                                                    disabled={isProtecting}
                                                    autoComplete="new-password"
                                                    spellCheck={false}
                                                    error={
                                                        tooLong
                                                            ? `Use at most ${MAX_PDF_PASSWORD_BYTES} bytes.`
                                                            : undefined
                                                    }
                                                />

                                                {password.length > 0 && (
                                                    <Box mt={8}>
                                                        <Progress
                                                            value={strength.value}
                                                            color={strength.color}
                                                            size="xs"
                                                            radius="xl"
                                                            aria-label={`Password strength: ${strength.label}`}
                                                        />
                                                        <Text fz={12} c="dimmed" mt={4}>
                                                            Password strength: {strength.label}
                                                        </Text>
                                                    </Box>
                                                )}
                                            </Grid.Col>

                                            <Grid.Col span={{ base: 12, md: 6 }}>
                                                <PasswordInput
                                                    label="Confirm password"
                                                    description="Type the same password again"
                                                    placeholder="Enter the password again"
                                                    value={confirmation}
                                                    onChange={(event) =>
                                                        setConfirmation(event.currentTarget.value)
                                                    }
                                                    disabled={isProtecting}
                                                    autoComplete="new-password"
                                                    spellCheck={false}
                                                    error={
                                                        mismatch
                                                            ? "The passwords do not match."
                                                            : undefined
                                                    }
                                                />
                                            </Grid.Col>
                                        </Grid>

                                        <Text c="dimmed" fz={12} mt={12}>
                                            Keep this password safe. It cannot be recovered.
                                            Everything runs in your browser, the PDF never leaves
                                            this device.
                                        </Text>
                                    </Accordion.Panel>
                                </Accordion.Item>
                            </Accordion>

                            {picked && (
                                <Box mt={24}>
                                    <PdfFileCard
                                        name={picked.file.name}
                                        meta={`${picked.pageCount} page${
                                            picked.pageCount === 1 ? "" : "s"
                                        } · ${formatFileSize(picked.file.size)}`}
                                        busy={isProtecting}
                                        onRemove={clearFile}
                                    />

                                    <Text ta="right" mt={24} fz={18} fw={500} c="dimmed">
                                        Selected total: 1 file ({formatFileSize(picked.file.size)})
                                    </Text>
                                </Box>
                            )}

                            {fileErrorAlert}
                            {actionErrorAlert}

                            <Group justify="space-between" mb={16} mt={22}>
                                <Button
                                    disabled={picked === null || isProtecting}
                                    leftSection={<IconTrash />}
                                    variant="light"
                                    color="red"
                                    onClick={clearFile}
                                >
                                    Remove file
                                </Button>
                                <Button
                                    disabled={!canEncrypt}
                                    leftSection={<IconShieldLock />}
                                    variant="light"
                                    onClick={() => void encryptPdf()}
                                    loading={isProtecting}
                                >
                                    Encrypt PDF
                                </Button>
                            </Group>
                        </Box>
                    )}

                    {result && (
                        <Box mx="auto" mt={32}>
                            <Text ta={"center"} fz={38} fw={300} mb={8} mt={12}>
                                Result file
                            </Text>

                            <Text ta="center" c="dimmed" mb={24}>
                                {result.name} · {formatFileSize(result.size)} · AES-256
                            </Text>

                            <PdfFileCard
                                name={result.name}
                                meta={`${result.pageCount} page${
                                    result.pageCount === 1 ? "" : "s"
                                } · ${formatFileSize(result.size)} · AES-256 protected`}
                                color="teal"
                            />

                            <Group justify="space-between" mb={16} mt={22}>
                                <Button
                                    leftSection={<IconReload />}
                                    variant="light"
                                    color="green"
                                    onClick={protectAgain}
                                >
                                    Protect again
                                </Button>

                                <Button
                                    leftSection={<IconDownload />}
                                    variant="light"
                                    onClick={downloadResult}
                                >
                                    Download
                                </Button>
                            </Group>
                        </Box>
                    )}
                </Box>
            </Container>
        </>
    );
}

export default PdfProtect;
