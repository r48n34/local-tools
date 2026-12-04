import {
    ActionIcon,
    Alert,
    Badge,
    Button,
    Card,
    Container,
    Group,
    Loader,
    Paper,
    Stack,
    Switch,
    Tabs,
    Text,
    Textarea,
    TextInput,
} from "@mantine/core";
import { Dropzone } from "@mantine/dropzone";
import type { FileWithPath } from "@mantine/dropzone";
import {
    IconAlertCircle,
    IconCheck,
    IconFile,
    IconHash,
    IconShieldCheck,
    IconTrash,
    IconUpload,
    IconX,
} from "@tabler/icons-react";
import { useEffect, useMemo, useState } from "react";
import { Helmet } from "react-helmet-async";
import toast from "react-hot-toast";

import CopyBtn from "../../components/common/CopyBtn";
import HashResultTable from "../../components/tools/HashChecksum/HashResultTable";
import type { FileHashEntry, HashDigestMap } from "../../types/hashChecksum";
import { formatFileSize } from "../../utils/fileSize";
import {
    computeAllHashes,
    computeTextHashes,
    formatAllDigestsText,
    verifyExpectedChecksum,
} from "../../utils/hashChecksum";

function makeEntryId(): string {
    return typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
        ? crypto.randomUUID()
        : `${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

function HashChecksum() {
    const [activeTab, setActiveTab] = useState<string | null>("text");
    const [inputText, setInputText] = useState("");
    const [textDigests, setTextDigests] = useState<HashDigestMap | null>(null);
    const [textError, setTextError] = useState<string | null>(null);

    const [fileEntries, setFileEntries] = useState<FileHashEntry[]>([]);
    const [expectedChecksum, setExpectedChecksum] = useState("");
    const [uppercase, setUppercase] = useState(false);

    useEffect(() => {
        let cancelled = false;

        computeTextHashes(inputText)
            .then((digests) => {
                if (!cancelled) {
                    setTextDigests(digests);
                    setTextError(null);
                }
            })
            .catch((error) => {
                if (!cancelled) {
                    setTextDigests(null);
                    setTextError(
                        error instanceof Error ? error.message : "Failed to compute hashes.",
                    );
                }
            });

        return () => {
            cancelled = true;
        };
    }, [inputText]);

    const textVerification = useMemo(
        () => verifyExpectedChecksum(expectedChecksum, textDigests),
        [expectedChecksum, textDigests],
    );

    const handleFilesDropped = (files: FileWithPath[]) => {
        if (files.length === 0) {
            return;
        }

        const pending: Array<{ id: string; file: FileWithPath }> = files.map((file) => ({
            id: makeEntryId(),
            file,
        }));

        setFileEntries((prev) => [
            ...pending.map(({ id, file }) => ({
                id,
                name: file.name,
                size: file.size,
                status: "hashing" as const,
            })),
            ...prev,
        ]);

        for (const { id, file } of pending) {
            file.arrayBuffer()
                .then((buffer) => computeAllHashes(new Uint8Array(buffer)))
                .then((digests) => {
                    setFileEntries((prev) =>
                        prev.map((entry) =>
                            entry.id === id ? { ...entry, status: "done", digests } : entry,
                        ),
                    );
                })
                .catch((error) => {
                    const message = error instanceof Error ? error.message : "Could not hash file.";
                    setFileEntries((prev) =>
                        prev.map((entry) =>
                            entry.id === id ? { ...entry, status: "error", error: message } : entry,
                        ),
                    );
                    toast.error(`Failed to hash ${file.name}`);
                });
        }
    };

    const handleRemoveFile = (id: string) => {
        setFileEntries((prev) => prev.filter((entry) => entry.id !== id));
    };

    const handleClearFiles = () => {
        setFileEntries([]);
    };

    return (
        <>
            <Helmet>
                <title>Hash & Checksum Verifier | Local Tools</title>
            </Helmet>

            <Container size="lg">
                <Text ta="center" fz={38} fw={300} mb={32} mt={12}>
                    <IconHash size={30} /> Hash & Checksum Verifier
                </Text>

                <Text ta="center" fz={22} fw={300} mt={-34} mb={24} c="dimmed">
                    Generate SHA-256, SHA-512, SHA-384, SHA-1, MD5, and CRC32 digests locally
                </Text>

                <Stack gap="md">
                    <Paper withBorder radius="md" p="md">
                        <Group align="flex-end" justify="space-between" wrap="wrap" gap="md">
                            <TextInput
                                label="Verify against expected checksum (optional)"
                                placeholder="Paste any SHA-256, SHA-512, SHA-1, MD5, or CRC32 hash..."
                                value={expectedChecksum}
                                onChange={(event) => setExpectedChecksum(event.currentTarget.value)}
                                style={{ flex: 1, minWidth: 260 }}
                                styles={{
                                    input: { fontFamily: "var(--mantine-font-family-monospace)" },
                                }}
                                rightSection={
                                    expectedChecksum ? (
                                        <ActionIcon
                                            variant="subtle"
                                            size="sm"
                                            aria-label="Clear expected checksum"
                                            onClick={() => setExpectedChecksum("")}
                                        >
                                            <IconX size={14} />
                                        </ActionIcon>
                                    ) : null
                                }
                            />

                            <Switch
                                label="Uppercase hex"
                                checked={uppercase}
                                onChange={(event) => setUppercase(event.currentTarget.checked)}
                                mb={6}
                            />
                        </Group>
                    </Paper>

                    <Tabs value={activeTab} onChange={setActiveTab}>
                        <Tabs.List mb="md">
                            <Tabs.Tab value="text">Text</Tabs.Tab>
                            <Tabs.Tab value="files">
                                Files {fileEntries.length > 0 ? `(${fileEntries.length})` : ""}
                            </Tabs.Tab>
                        </Tabs.List>

                        <Tabs.Panel value="text">
                            <Stack gap="md">
                                <Textarea
                                    label="Input text (UTF-8)"
                                    placeholder="Type or paste any text to hash instantly..."
                                    minRows={4}
                                    maxRows={10}
                                    autosize
                                    value={inputText}
                                    onChange={(event) => setInputText(event.currentTarget.value)}
                                    styles={{
                                        input: {
                                            fontFamily: "var(--mantine-font-family-monospace)",
                                        },
                                    }}
                                />

                                <Group justify="space-between" align="center" wrap="wrap">
                                    <Group gap="xs">
                                        <Text size="xs" c="dimmed">
                                            UTF-8 bytes:{" "}
                                            {new TextEncoder().encode(inputText).length}
                                        </Text>
                                        {textVerification.status === "match" && (
                                            <Badge
                                                color="green"
                                                leftSection={<IconCheck size={12} />}
                                            >
                                                Matches {textVerification.matchedAlgorithm}
                                            </Badge>
                                        )}
                                        {textVerification.status === "mismatch" && (
                                            <Badge color="red" leftSection={<IconX size={12} />}>
                                                Checksum mismatch
                                            </Badge>
                                        )}
                                    </Group>

                                    <Group gap="xs">
                                        {textDigests && (
                                            <>
                                                <Text size="xs" c="dimmed">
                                                    Copy all
                                                </Text>
                                                <CopyBtn
                                                    value={formatAllDigestsText(
                                                        textDigests,
                                                        uppercase,
                                                    )}
                                                />
                                            </>
                                        )}
                                        <Button
                                            size="xs"
                                            variant="subtle"
                                            color="red"
                                            disabled={!inputText}
                                            onClick={() => setInputText("")}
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

                                {textDigests && (
                                    <HashResultTable
                                        digests={textDigests}
                                        uppercase={uppercase}
                                        matchedAlgorithm={textVerification.matchedAlgorithm}
                                    />
                                )}
                            </Stack>
                        </Tabs.Panel>

                        <Tabs.Panel value="files">
                            <Stack gap="md">
                                <Dropzone onDrop={handleFilesDropped} multiple>
                                    <Group
                                        justify="center"
                                        gap="md"
                                        mih={120}
                                        style={{ pointerEvents: "none" }}
                                    >
                                        <IconUpload size={36} stroke={1.5} />
                                        <div>
                                            <Text size="lg" inline>
                                                Drop files here or click to select
                                            </Text>
                                            <Text size="sm" c="dimmed" inline mt={6}>
                                                Files are hashed locally in memory — nothing is
                                                uploaded
                                            </Text>
                                        </div>
                                    </Group>
                                </Dropzone>

                                {fileEntries.length > 0 && (
                                    <Group justify="space-between" align="center">
                                        <Text size="sm" fw={500}>
                                            Hashed Files ({fileEntries.length})
                                        </Text>
                                        <Button
                                            size="xs"
                                            variant="subtle"
                                            color="red"
                                            leftSection={<IconTrash size={14} />}
                                            onClick={handleClearFiles}
                                        >
                                            Clear All
                                        </Button>
                                    </Group>
                                )}

                                {fileEntries.map((entry) => {
                                    const verification = verifyExpectedChecksum(
                                        expectedChecksum,
                                        entry.digests,
                                    );

                                    return (
                                        <Card key={entry.id} withBorder radius="md" p="md">
                                            <Stack gap="sm">
                                                <Group justify="space-between" wrap="wrap">
                                                    <Group gap="xs">
                                                        <IconFile size={18} />
                                                        <Text fw={500} size="sm">
                                                            {entry.name}
                                                        </Text>
                                                        <Badge
                                                            variant="light"
                                                            color="gray"
                                                            size="sm"
                                                        >
                                                            {formatFileSize(entry.size)}
                                                        </Badge>
                                                        {verification.status === "match" && (
                                                            <Badge
                                                                color="green"
                                                                size="sm"
                                                                leftSection={
                                                                    <IconCheck size={12} />
                                                                }
                                                            >
                                                                Matches{" "}
                                                                {verification.matchedAlgorithm}
                                                            </Badge>
                                                        )}
                                                        {verification.status === "mismatch" && (
                                                            <Badge
                                                                color="red"
                                                                size="sm"
                                                                leftSection={<IconX size={12} />}
                                                            >
                                                                Mismatch
                                                            </Badge>
                                                        )}
                                                    </Group>

                                                    <Group gap="xs">
                                                        {entry.digests && (
                                                            <CopyBtn
                                                                value={formatAllDigestsText(
                                                                    entry.digests,
                                                                    uppercase,
                                                                )}
                                                            />
                                                        )}
                                                        <ActionIcon
                                                            variant="subtle"
                                                            color="red"
                                                            aria-label={`Remove ${entry.name}`}
                                                            onClick={() =>
                                                                handleRemoveFile(entry.id)
                                                            }
                                                        >
                                                            <IconTrash size={16} />
                                                        </ActionIcon>
                                                    </Group>
                                                </Group>

                                                {entry.status === "hashing" && (
                                                    <Group gap="xs">
                                                        <Loader size="xs" />
                                                        <Text size="xs" c="dimmed">
                                                            Computing digests...
                                                        </Text>
                                                    </Group>
                                                )}

                                                {entry.status === "error" && (
                                                    <Alert color="red" variant="light">
                                                        {entry.error}
                                                    </Alert>
                                                )}

                                                {entry.status === "done" && entry.digests && (
                                                    <HashResultTable
                                                        digests={entry.digests}
                                                        uppercase={uppercase}
                                                        matchedAlgorithm={
                                                            verification.matchedAlgorithm
                                                        }
                                                    />
                                                )}
                                            </Stack>
                                        </Card>
                                    );
                                })}
                            </Stack>
                        </Tabs.Panel>
                    </Tabs>

                    <Group justify="center" gap="xs">
                        <IconShieldCheck size={16} color="var(--mantine-color-teal-6)" />
                        <Text size="sm" c="dimmed">
                            All cryptographic hashes and checksums are computed locally via Web
                            Crypto and JavaScript.
                        </Text>
                    </Group>
                </Stack>
            </Container>
        </>
    );
}

export default HashChecksum;
