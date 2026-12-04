import {
    Badge,
    Button,
    Container,
    Group,
    Paper,
    SegmentedControl,
    SimpleGrid,
    Stack,
    Switch,
    Text,
    Textarea,
} from "@mantine/core";
import {
    IconArrowsExchange,
    IconDownload,
    IconFileUpload,
    IconGitCompare,
    IconShieldCheck,
    IconSparkles,
    IconTrash,
} from "@tabler/icons-react";
import { useMemo, useRef, useState } from "react";
import type { ChangeEvent } from "react";
import { Helmet } from "react-helmet-async";
import toast from "react-hot-toast";

import CopyBtn from "../../components/common/CopyBtn";
import DiffViewer from "../../components/tools/TextDiff/DiffViewer";
import type { DiffOptions, DiffViewMode } from "../../types/textDiff";
import { downloadBlob } from "../../utils/downloadFile";
import {
    buildSideBySideRows,
    computeDiffStats,
    computeLineDiff,
    DEFAULT_DIFF_OPTIONS,
    formatUnifiedPatch,
} from "../../utils/textDiff";

const SAMPLE_ORIGINAL = `{
  "app": "local-tools",
  "mode": "development",
  "features": {
    "offlinePwa": true,
    "analytics": false
  },
  "maxFileSizeMB": 50
}`;

const SAMPLE_MODIFIED = `{
  "app": "local-tools",
  "mode": "production",
  "features": {
    "offlinePwa": true,
    "privacyMode": "strict"
  },
  "maxFileSizeMB": 100
}`;

function TextDiff() {
    const [original, setOriginal] = useState("");
    const [modified, setModified] = useState("");
    const [originalLabel, setOriginalLabel] = useState("original.txt");
    const [modifiedLabel, setModifiedLabel] = useState("modified.txt");
    const [viewMode, setViewMode] = useState<DiffViewMode>("split");
    const [onlyChanges, setOnlyChanges] = useState(false);
    const [options, setOptions] = useState<DiffOptions>(DEFAULT_DIFF_OPTIONS);

    const leftFileRef = useRef<HTMLInputElement | null>(null);
    const rightFileRef = useRef<HTMLInputElement | null>(null);

    const diffLines = useMemo(
        () => computeLineDiff(original, modified, options),
        [original, modified, options],
    );

    const sideBySideRows = useMemo(
        () => buildSideBySideRows(diffLines, options),
        [diffLines, options],
    );

    const stats = useMemo(() => computeDiffStats(diffLines), [diffLines]);

    const unifiedPatch = useMemo(
        () => formatUnifiedPatch(diffLines, originalLabel, modifiedLabel),
        [diffLines, originalLabel, modifiedLabel],
    );

    const handleFileLoad =
        (side: "left" | "right") => async (event: ChangeEvent<HTMLInputElement>) => {
            const file = event.target.files?.[0];
            event.target.value = "";
            if (!file) {
                return;
            }
            try {
                const content = await file.text();
                if (side === "left") {
                    setOriginal(content);
                    setOriginalLabel(file.name);
                } else {
                    setModified(content);
                    setModifiedLabel(file.name);
                }
            } catch {
                toast.error("Could not read the selected file.");
            }
        };

    const handleSwap = () => {
        setOriginal(modified);
        setModified(original);
        setOriginalLabel(modifiedLabel);
        setModifiedLabel(originalLabel);
    };

    const handleClear = () => {
        setOriginal("");
        setModified("");
        setOriginalLabel("original.txt");
        setModifiedLabel("modified.txt");
    };

    const handleLoadSample = () => {
        setOriginal(SAMPLE_ORIGINAL);
        setModified(SAMPLE_MODIFIED);
        setOriginalLabel("config.old.json");
        setModifiedLabel("config.new.json");
    };

    const handleDownloadPatch = () => {
        if (!unifiedPatch) {
            toast("No differences to export.");
            return;
        }
        const blob = new Blob([`${unifiedPatch}\n`], { type: "text/x-diff;charset=utf-8" });
        downloadBlob(blob, "changes.diff");
        toast.success("Downloaded changes.diff");
    };

    return (
        <>
            <Helmet>
                <title>Text Diff & Compare | Local Tools</title>
            </Helmet>

            <Container size="xl">
                <Text ta="center" fz={38} fw={300} mb={32} mt={12}>
                    <IconGitCompare size={30} /> Text Diff & Compare
                </Text>

                <Text ta="center" fz={22} fw={300} mt={-34} mb={24} c="dimmed">
                    Compare text, JSON, or code side-by-side locally with word-level highlights
                </Text>

                <input
                    ref={leftFileRef}
                    type="file"
                    onChange={handleFileLoad("left")}
                    style={{ display: "none" }}
                />
                <input
                    ref={rightFileRef}
                    type="file"
                    onChange={handleFileLoad("right")}
                    style={{ display: "none" }}
                />

                <Stack gap="md">
                    <SimpleGrid cols={{ base: 1, md: 2 }} spacing="md">
                        <Stack gap={6}>
                            <Group justify="space-between">
                                <Text size="sm" fw={500}>
                                    Original ({originalLabel})
                                </Text>
                                <Button
                                    size="xs"
                                    variant="subtle"
                                    leftSection={<IconFileUpload size={14} />}
                                    onClick={() => leftFileRef.current?.click()}
                                >
                                    Load File
                                </Button>
                            </Group>
                            <Textarea
                                aria-label="Original text"
                                placeholder="Paste original text here..."
                                minRows={7}
                                maxRows={14}
                                autosize
                                value={original}
                                onChange={(event) => setOriginal(event.currentTarget.value)}
                                styles={{
                                    input: { fontFamily: "var(--mantine-font-family-monospace)" },
                                }}
                            />
                        </Stack>

                        <Stack gap={6}>
                            <Group justify="space-between">
                                <Text size="sm" fw={500}>
                                    Modified ({modifiedLabel})
                                </Text>
                                <Button
                                    size="xs"
                                    variant="subtle"
                                    leftSection={<IconFileUpload size={14} />}
                                    onClick={() => rightFileRef.current?.click()}
                                >
                                    Load File
                                </Button>
                            </Group>
                            <Textarea
                                aria-label="Modified text"
                                placeholder="Paste modified text here..."
                                minRows={7}
                                maxRows={14}
                                autosize
                                value={modified}
                                onChange={(event) => setModified(event.currentTarget.value)}
                                styles={{
                                    input: { fontFamily: "var(--mantine-font-family-monospace)" },
                                }}
                            />
                        </Stack>
                    </SimpleGrid>

                    <Paper withBorder radius="md" p="sm">
                        <Group justify="space-between" wrap="wrap" gap="sm">
                            <Group gap="md" wrap="wrap">
                                <SegmentedControl
                                    size="xs"
                                    value={viewMode}
                                    onChange={(value) => setViewMode(value as DiffViewMode)}
                                    data={[
                                        { label: "Side by Side", value: "split" },
                                        { label: "Unified", value: "unified" },
                                    ]}
                                />
                                <Switch
                                    size="xs"
                                    label="Ignore case"
                                    checked={options.ignoreCase}
                                    onChange={(event) =>
                                        setOptions((prev) => ({
                                            ...prev,
                                            ignoreCase: event.currentTarget.checked,
                                        }))
                                    }
                                />
                                <Switch
                                    size="xs"
                                    label="Ignore whitespace"
                                    checked={options.ignoreWhitespace}
                                    onChange={(event) =>
                                        setOptions((prev) => ({
                                            ...prev,
                                            ignoreWhitespace: event.currentTarget.checked,
                                        }))
                                    }
                                />
                                <Switch
                                    size="xs"
                                    label="Trim trailing spaces"
                                    checked={options.trimTrailingSpaces}
                                    onChange={(event) =>
                                        setOptions((prev) => ({
                                            ...prev,
                                            trimTrailingSpaces: event.currentTarget.checked,
                                        }))
                                    }
                                />
                                <Switch
                                    size="xs"
                                    label="Only changes"
                                    checked={onlyChanges}
                                    onChange={(event) =>
                                        setOnlyChanges(event.currentTarget.checked)
                                    }
                                />
                            </Group>

                            <Group gap="xs" wrap="wrap">
                                <Button
                                    size="xs"
                                    variant="light"
                                    leftSection={<IconSparkles size={14} />}
                                    onClick={handleLoadSample}
                                >
                                    Sample
                                </Button>
                                <Button
                                    size="xs"
                                    variant="default"
                                    leftSection={<IconArrowsExchange size={14} />}
                                    onClick={handleSwap}
                                >
                                    Swap
                                </Button>
                                <Button
                                    size="xs"
                                    variant="subtle"
                                    color="red"
                                    leftSection={<IconTrash size={14} />}
                                    onClick={handleClear}
                                >
                                    Clear
                                </Button>
                            </Group>
                        </Group>
                    </Paper>

                    <Group justify="space-between" align="center" wrap="wrap">
                        <Group gap="xs">
                            <Badge color="green" variant="light">
                                +{stats.added} added
                            </Badge>
                            <Badge color="red" variant="light">
                                -{stats.removed} removed
                            </Badge>
                            <Badge color="gray" variant="light">
                                {stats.unchanged} unchanged
                            </Badge>
                        </Group>

                        <Group gap="xs">
                            <Text size="xs" c="dimmed">
                                Copy .diff
                            </Text>
                            <CopyBtn value={unifiedPatch} disabled={!unifiedPatch} />
                            <Button
                                size="xs"
                                variant="light"
                                leftSection={<IconDownload size={14} />}
                                disabled={!unifiedPatch}
                                onClick={handleDownloadPatch}
                            >
                                Export .diff
                            </Button>
                        </Group>
                    </Group>

                    <DiffViewer
                        viewMode={viewMode}
                        lines={diffLines}
                        rows={sideBySideRows}
                        onlyChanges={onlyChanges}
                    />

                    <Group justify="center" gap="xs">
                        <IconShieldCheck size={16} color="var(--mantine-color-teal-6)" />
                        <Text size="sm" c="dimmed">
                            Text comparison runs entirely in memory inside your browser tab.
                        </Text>
                    </Group>
                </Stack>
            </Container>
        </>
    );
}

export default TextDiff;
