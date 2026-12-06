import {
    Badge,
    Button,
    Container,
    Group,
    Paper,
    SimpleGrid,
    Stack,
    Text,
    Textarea,
} from "@mantine/core";
import {
    IconArrowBackUp,
    IconDownload,
    IconFileText,
    IconSortAscending,
    IconSortDescending,
    IconSparkles,
    IconTrash,
} from "@tabler/icons-react";
import { useMemo, useState } from "react";
import { Helmet } from "react-helmet-async";
import toast from "react-hot-toast";

import CopyBtn from "../../components/common/CopyBtn";
import KeywordFrequencyTable from "../../components/tools/WordCounter/KeywordFrequencyTable";
import type { TextCleanAction } from "../../types/wordCounter";
import { downloadBlob } from "../../utils/downloadFile";
import { formatFileSize } from "../../utils/fileSize";
import {
    analyzeText,
    applyTextCleanAction,
    computeKeywordFrequency,
    formatDurationLabel,
} from "../../utils/wordCounter";

const MAX_UNDO_HISTORY = 20;

const CLEAN_ACTIONS: ReadonlyArray<{
    action: TextCleanAction;
    label: string;
    icon?: "asc" | "desc";
}> = [
    { action: "trimLines", label: "Trim lines" },
    { action: "collapseSpaces", label: "Collapse spaces" },
    { action: "removeBlankLines", label: "Remove blank lines" },
    { action: "deduplicateLines", label: "Deduplicate lines" },
    { action: "deduplicateLinesIgnoreCase", label: "Deduplicate (ignore case)" },
    { action: "sortLinesAsc", label: "Sort A → Z", icon: "asc" },
    { action: "sortLinesDesc", label: "Sort Z → A", icon: "desc" },
    { action: "stripListPrefixes", label: "Strip bullets / numbers" },
];

function WordCounter() {
    const [text, setText] = useState("");
    const [undoStack, setUndoStack] = useState<string[]>([]);
    const [excludeStopWords, setExcludeStopWords] = useState(true);
    const [minKeywordLength, setMinKeywordLength] = useState(2);

    const stats = useMemo(() => analyzeText(text), [text]);
    const keywords = useMemo(
        () =>
            computeKeywordFrequency(text, {
                excludeStopWords,
                minLength: minKeywordLength,
                limit: 15,
            }),
        [text, excludeStopWords, minKeywordLength],
    );

    const handleClean = (action: TextCleanAction) => {
        if (!text) {
            return;
        }
        const result = applyTextCleanAction(text, action);
        if (!result.changed) {
            toast(result.summary);
            return;
        }
        setUndoStack((prev) => [...prev.slice(-(MAX_UNDO_HISTORY - 1)), text]);
        setText(result.text);
        toast.success(result.summary);
    };

    const handleUndo = () => {
        if (undoStack.length === 0) {
            return;
        }
        const previous = undoStack[undoStack.length - 1];
        setUndoStack((prev) => prev.slice(0, -1));
        setText(previous);
        toast("Undid last cleanup");
    };

    const handleDownload = () => {
        if (!text) {
            return;
        }
        const blob = new Blob([text], { type: "text/plain;charset=utf-8" });
        downloadBlob(blob, "cleaned-text.txt");
    };

    const statCards = [
        { label: "Words", value: stats.words.toLocaleString() },
        { label: "Characters", value: stats.characters.toLocaleString() },
        { label: "No Spaces", value: stats.charactersNoSpaces.toLocaleString() },
        { label: "Sentences", value: stats.sentences.toLocaleString() },
        { label: "Paragraphs", value: stats.paragraphs.toLocaleString() },
        {
            label: "Lines",
            value: `${stats.nonEmptyLines.toLocaleString()} / ${stats.lines.toLocaleString()}`,
        },
        { label: "Reading Time", value: formatDurationLabel(stats.readingTimeSeconds) },
        { label: "Speaking Time", value: formatDurationLabel(stats.speakingTimeSeconds) },
    ];

    return (
        <>
            <Helmet>
                <title>Word Counter & Cleaner | Local Tools</title>
            </Helmet>

            <Container size="lg">
                <Text ta="center" fz={38} fw={300} mb={32} mt={12}>
                    <IconFileText size={30} /> Word Counter & Cleaner
                </Text>

                <Text ta="center" fz={22} fw={300} mt={-34} mb={24} c="dimmed">
                    Count words, reading time, keyword density, and clean up text locally
                </Text>

                <Stack gap="md">
                    <SimpleGrid cols={{ base: 2, xs: 4 }} spacing="sm">
                        {statCards.map((item) => (
                            <Paper key={item.label} withBorder radius="md" p="sm">
                                <Text size="xs" c="dimmed">
                                    {item.label}
                                </Text>
                                <Text
                                    fz={22}
                                    fw={600}
                                    mt={2}
                                    style={{ fontVariantNumeric: "tabular-nums" }}
                                >
                                    {item.value}
                                </Text>
                            </Paper>
                        ))}
                    </SimpleGrid>

                    <Paper withBorder radius="md" p="md">
                        <Stack gap="sm">
                            <Group justify="space-between" align="center" wrap="wrap">
                                <Group gap="xs">
                                    <Badge variant="light" color="gray">
                                        UTF-8: {formatFileSize(stats.utf8Bytes)}
                                    </Badge>
                                    {stats.averageWordLength > 0 && (
                                        <Badge variant="light" color="blue">
                                            Avg word: {stats.averageWordLength} chars
                                        </Badge>
                                    )}
                                </Group>

                                <Group gap="xs">
                                    <Button
                                        size="xs"
                                        variant="light"
                                        leftSection={<IconArrowBackUp size={14} />}
                                        disabled={undoStack.length === 0}
                                        onClick={handleUndo}
                                    >
                                        Undo{undoStack.length > 0 ? ` (${undoStack.length})` : ""}
                                    </Button>
                                    {text && <CopyBtn value={text} />}
                                    <Button
                                        size="xs"
                                        variant="light"
                                        leftSection={<IconDownload size={14} />}
                                        disabled={!text}
                                        onClick={handleDownload}
                                    >
                                        Download .txt
                                    </Button>
                                    <Button
                                        size="xs"
                                        variant="subtle"
                                        color="red"
                                        leftSection={<IconTrash size={14} />}
                                        disabled={!text}
                                        onClick={() => {
                                            setUndoStack((prev) => [
                                                ...prev.slice(-(MAX_UNDO_HISTORY - 1)),
                                                text,
                                            ]);
                                            setText("");
                                        }}
                                    >
                                        Clear
                                    </Button>
                                </Group>
                            </Group>

                            <Textarea
                                placeholder="Type or paste any text, article, notes, or list here..."
                                minRows={7}
                                maxRows={18}
                                autosize
                                value={text}
                                onChange={(event) => setText(event.currentTarget.value)}
                            />
                        </Stack>
                    </Paper>

                    <Paper withBorder radius="md" p="md">
                        <Stack gap="xs">
                            <Group gap="xs">
                                <IconSparkles size={16} />
                                <Text size="sm" fw={500}>
                                    Quick Text Cleaner
                                </Text>
                            </Group>

                            <Group gap="xs" wrap="wrap">
                                {CLEAN_ACTIONS.map((item) => (
                                    <Button
                                        key={item.action}
                                        size="xs"
                                        variant="default"
                                        disabled={!text}
                                        leftSection={
                                            item.icon === "asc" ? (
                                                <IconSortAscending size={14} />
                                            ) : item.icon === "desc" ? (
                                                <IconSortDescending size={14} />
                                            ) : undefined
                                        }
                                        onClick={() => handleClean(item.action)}
                                    >
                                        {item.label}
                                    </Button>
                                ))}
                            </Group>
                        </Stack>
                    </Paper>

                    <KeywordFrequencyTable
                        keywords={keywords}
                        excludeStopWords={excludeStopWords}
                        onExcludeStopWordsChange={setExcludeStopWords}
                        minLength={minKeywordLength}
                        onMinLengthChange={setMinKeywordLength}
                    />
                </Stack>
            </Container>
        </>
    );
}

export default WordCounter;
