import {
    Accordion,
    ActionIcon,
    Alert,
    Badge,
    Box,
    Button,
    Card,
    Grid,
    Group,
    NumberInput,
    Select,
    Table,
    Text,
    Textarea,
    ThemeIcon,
    Tooltip,
} from "@mantine/core";
import {
    IconAlertCircle,
    IconAlertTriangle,
    IconCheck,
    IconFileSpreadsheet,
    IconTrash,
    IconTrophy,
    IconUsers,
} from "@tabler/icons-react";
import { useMemo, useState } from "react";
import toast from "react-hot-toast";
import readXlsxFile from "read-excel-file/browser";
import type { LuckyDrawParticipant, WorkbookSheet } from "../../../types/luckyDraw";
import {
    findFirstHeaderRow,
    getHeaders,
    guessParticipantColumns,
    normalizeManualParticipants,
    normalizeParticipants,
} from "../../../utils/luckyDrawUtils";
import LuckyDrawDropZone from "./LuckyDrawDropZone";

const MAX_WORKBOOK_BYTES = 20 * 1024 * 1024;

type LuckyDrawImportProps = {
    onImport: (participants: LuckyDrawParticipant[], source: string) => void;
    canReturnToDraw: boolean;
    onReturnToDraw: () => void;
};

function LuckyDrawImport({ onImport, canReturnToDraw, onReturnToDraw }: LuckyDrawImportProps) {
    const [sheets, setSheets] = useState<WorkbookSheet[]>([]);
    const [sheetName, setSheetName] = useState("");
    const [headerRow, setHeaderRow] = useState(1);
    const [nameColumn, setNameColumn] = useState<number | null>(null);
    const [idColumn, setIdColumn] = useState<number | null>(null);
    const [weightColumn, setWeightColumn] = useState<number | null>(null);
    const [workbookName, setWorkbookName] = useState("");
    const [loadingWorkbook, setLoadingWorkbook] = useState(false);
    const [manualNames, setManualNames] = useState("");

    const activeSheet = sheets.find((sheet) => sheet.name === sheetName);
    const headers = useMemo(
        () => getHeaders(activeSheet?.rows ?? [], headerRow),
        [activeSheet, headerRow],
    );
    const columnOptions = headers.map((header, index) => ({ value: String(index), label: header }));
    const importPreview = useMemo(() => {
        if (!activeSheet || nameColumn === null) {
            return { participants: [], errors: [] };
        }
        return normalizeParticipants(
            activeSheet.rows,
            { headerRow, nameColumn, idColumn, weightColumn },
            activeSheet.name,
        );
    }, [activeSheet, headerRow, idColumn, nameColumn, weightColumn]);
    const manualParticipants = useMemo(
        () => normalizeManualParticipants(manualNames),
        [manualNames],
    );

    function configureSheet(sheet: WorkbookSheet) {
        const nextHeaderRow = findFirstHeaderRow(sheet.rows);
        const nextHeaders = getHeaders(sheet.rows, nextHeaderRow);
        const guessed = guessParticipantColumns(nextHeaders);
        setSheetName(sheet.name);
        setHeaderRow(nextHeaderRow);
        setNameColumn(guessed.nameColumn);
        setIdColumn(guessed.idColumn);
        setWeightColumn(guessed.weightColumn);
    }

    async function loadWorkbook(file: File) {
        if (!file.name.toLowerCase().endsWith(".xlsx")) {
            toast.error("Please choose an .xlsx workbook.");
            return;
        }
        if (file.size > MAX_WORKBOOK_BYTES) {
            toast.error("The workbook is larger than the 20 MB browser limit.");
            return;
        }

        setLoadingWorkbook(true);
        try {
            const parsed = await readXlsxFile(file);
            const nextSheets = parsed.map((sheet) => ({ name: sheet.sheet, rows: sheet.data }));
            if (nextSheets.length === 0) {
                throw new Error("Workbook has no worksheets");
            }
            setSheets(nextSheets);
            setWorkbookName(file.name);
            configureSheet(nextSheets[0]);
            toast.success(
                `Loaded ${nextSheets.length} worksheet${nextSheets.length === 1 ? "" : "s"}.`,
            );
        } catch {
            toast.error("The workbook is empty, encrypted, or invalid.");
        } finally {
            setLoadingWorkbook(false);
        }
    }

    function clearWorkbook() {
        setSheets([]);
        setSheetName("");
        setWorkbookName("");
        setHeaderRow(1);
        setNameColumn(null);
        setIdColumn(null);
        setWeightColumn(null);
    }

    function changeHeaderRow(value: string | number) {
        if (!activeSheet) {
            return;
        }
        const next = Math.min(Math.max(Number(value) || 1, 1), activeSheet.rows.length || 1);
        const guessed = guessParticipantColumns(getHeaders(activeSheet.rows, next));
        setHeaderRow(next);
        setNameColumn(guessed.nameColumn);
        setIdColumn(guessed.idColumn);
        setWeightColumn(guessed.weightColumn);
    }

    function importParticipants() {
        if (importPreview.errors.length > 0) {
            toast.error("Fix the invalid weight values before importing.");
            return;
        }
        if (importPreview.participants.length < 2) {
            toast.error("At least two participants with names are required.");
            return;
        }
        onImport(importPreview.participants, "the workbook");
    }

    function importManualParticipants() {
        if (manualParticipants.length < 2) {
            toast.error("Enter at least two names, one per line.");
            return;
        }
        onImport(manualParticipants, "the name list");
    }

    const sheetSummary = activeSheet
        ? `${sheets.length} worksheet${sheets.length === 1 ? "" : "s"} · ${activeSheet.rows.length.toLocaleString()} rows · ${activeSheet.name}`
        : "";

    const errorsAlert =
        importPreview.errors.length > 0 ? (
            <Alert
                color="red"
                variant="light"
                icon={<IconAlertTriangle />}
                title="Fix these rows before importing"
                mt="md"
            >
                {importPreview.errors.slice(0, 5).map((error) => (
                    <Text key={error.row} size="sm">
                        Row {error.row}: {error.message}
                    </Text>
                ))}
                {importPreview.errors.length > 5 && (
                    <Text size="sm">And {importPreview.errors.length - 5} more rows.</Text>
                )}
            </Alert>
        ) : null;

    return (
        <Box pos="relative">
            <LuckyDrawDropZone
                onPick={(file) => void loadWorkbook(file)}
                loading={loadingWorkbook}
                disabled={loadingWorkbook}
            />

            {activeSheet && (
                <Card shadow="sm" padding="lg" radius="md" mt="md">
                    <Group wrap="nowrap" gap="lg">
                        <ThemeIcon size={64} radius="md" variant="light" color="green" aria-hidden>
                            <IconFileSpreadsheet size={34} stroke={1.5} />
                        </ThemeIcon>

                        <Box style={{ flex: 1, minWidth: 0 }}>
                            <Text fw={500} fz="lg" truncate title={workbookName}>
                                {workbookName}
                            </Text>
                            <Text c="dimmed" fz={14} mt={4}>
                                {sheetSummary}
                            </Text>
                        </Box>

                        <Tooltip label="Remove workbook">
                            <ActionIcon
                                variant="light"
                                color="red"
                                size="lg"
                                aria-label={`Remove ${workbookName}`}
                                onClick={clearWorkbook}
                            >
                                <IconTrash style={{ width: "70%", height: "70%" }} stroke={1.5} />
                            </ActionIcon>
                        </Tooltip>
                    </Group>
                </Card>
            )}

            <Accordion
                key={activeSheet ? "workbook" : "empty"}
                defaultValue={activeSheet ? "mapping" : undefined}
                mt={12}
            >
                {activeSheet && (
                    <Accordion.Item value="mapping">
                        <Accordion.Control>
                            <Group gap="xs">
                                <Text fw={500}>Column mapping</Text>
                                <Badge variant="light" size="sm">
                                    {importPreview.participants.length} valid rows
                                </Badge>
                            </Group>
                        </Accordion.Control>

                        <Accordion.Panel>
                            <Grid>
                                <Grid.Col span={{ base: 12, md: 6, lg: 4 }}>
                                    <Select
                                        label="Worksheet"
                                        description="Sheet the names are read from"
                                        data={sheets.map((sheet) => ({
                                            value: sheet.name,
                                            label: sheet.name,
                                        }))}
                                        value={sheetName}
                                        onChange={(value) => {
                                            const sheet = sheets.find(
                                                (item) => item.name === value,
                                            );
                                            if (sheet) {
                                                configureSheet(sheet);
                                            }
                                        }}
                                        allowDeselect={false}
                                    />
                                </Grid.Col>

                                <Grid.Col span={{ base: 12, md: 6, lg: 4 }}>
                                    <NumberInput
                                        label="Header row"
                                        description="Row that holds the column titles"
                                        min={1}
                                        max={activeSheet.rows.length || 1}
                                        value={headerRow}
                                        onChange={changeHeaderRow}
                                    />
                                </Grid.Col>

                                <Grid.Col span={{ base: 12, md: 6, lg: 4 }}>
                                    <Select
                                        label="Name column"
                                        description="Required; the display name"
                                        data={columnOptions}
                                        value={nameColumn === null ? null : String(nameColumn)}
                                        onChange={(value) =>
                                            setNameColumn(value === null ? null : Number(value))
                                        }
                                        allowDeselect={false}
                                        required
                                        searchable
                                    />
                                </Grid.Col>

                                <Grid.Col span={{ base: 12, md: 6, lg: 4 }}>
                                    <Select
                                        label="ID column"
                                        description="Optional; shown next to the name"
                                        data={columnOptions}
                                        value={idColumn === null ? null : String(idColumn)}
                                        onChange={(value) =>
                                            setIdColumn(value === null ? null : Number(value))
                                        }
                                        placeholder="Not used"
                                        clearable
                                        searchable
                                    />
                                </Grid.Col>

                                <Grid.Col span={{ base: 12, md: 6, lg: 4 }}>
                                    <Select
                                        label="Weight column"
                                        description="Optional; higher wins more often"
                                        data={columnOptions}
                                        value={weightColumn === null ? null : String(weightColumn)}
                                        onChange={(value) =>
                                            setWeightColumn(value === null ? null : Number(value))
                                        }
                                        placeholder="Blank = 1"
                                        clearable
                                        searchable
                                    />
                                </Grid.Col>
                            </Grid>

                            <Group gap="xs" mt="md">
                                <Badge
                                    color="green"
                                    variant="light"
                                    leftSection={<IconCheck size={12} />}
                                >
                                    {importPreview.participants.length} valid rows
                                </Badge>
                                {importPreview.errors.length > 0 && (
                                    <Badge
                                        color="red"
                                        variant="light"
                                        leftSection={<IconAlertCircle size={12} />}
                                    >
                                        {importPreview.errors.length} invalid weights
                                    </Badge>
                                )}
                            </Group>

                            {errorsAlert}

                            {importPreview.participants.length > 0 ? (
                                <>
                                    <Text fw={500} fz={14} mt={16}>
                                        Preview
                                    </Text>
                                    <Text c="dimmed" fz={12}>
                                        First {Math.min(5, importPreview.participants.length)} of{" "}
                                        {importPreview.participants.length} rows from{" "}
                                        {activeSheet.name}
                                    </Text>

                                    <Table.ScrollContainer minWidth={560} mt={6}>
                                        <Table striped withTableBorder verticalSpacing="xs">
                                            <Table.Thead>
                                                <Table.Tr>
                                                    <Table.Th>Source row</Table.Th>
                                                    <Table.Th>Name</Table.Th>
                                                    <Table.Th>ID</Table.Th>
                                                    <Table.Th>Weight</Table.Th>
                                                </Table.Tr>
                                            </Table.Thead>
                                            <Table.Tbody>
                                                {importPreview.participants
                                                    .slice(0, 5)
                                                    .map((participant) => (
                                                        <Table.Tr key={participant.id}>
                                                            <Table.Td>
                                                                {participant.sourceRow}
                                                            </Table.Td>
                                                            <Table.Td>{participant.name}</Table.Td>
                                                            <Table.Td>
                                                                {participant.externalId || "—"}
                                                            </Table.Td>
                                                            <Table.Td>
                                                                {participant.weight}
                                                            </Table.Td>
                                                        </Table.Tr>
                                                    ))}
                                            </Table.Tbody>
                                        </Table>
                                    </Table.ScrollContainer>
                                </>
                            ) : (
                                <Text c="dimmed" fz={14} mt={16}>
                                    Pick a name column to preview the rows before importing.
                                </Text>
                            )}
                        </Accordion.Panel>
                    </Accordion.Item>
                )}

                <Accordion.Item value="manual">
                    <Accordion.Control>
                        <Group gap="xs">
                            <Text fw={500}>Or paste a name list</Text>
                            <Badge variant="light" size="sm">
                                {manualParticipants.length} names
                            </Badge>
                        </Group>
                    </Accordion.Control>

                    <Accordion.Panel>
                        <Textarea
                            label="Participant names"
                            description="One name per line; blank lines are ignored and duplicates stay separate"
                            placeholder={"Alice\nBob\nCarol"}
                            value={manualNames}
                            onChange={(event) => setManualNames(event.currentTarget.value)}
                            autosize
                            minRows={6}
                            maxRows={12}
                        />

                        <Group justify="space-between" mt="sm">
                            <Badge variant="light">{manualParticipants.length} names</Badge>
                            <Button
                                variant="light"
                                leftSection={<IconUsers />}
                                onClick={importManualParticipants}
                                disabled={manualParticipants.length < 2}
                            >
                                Use {manualParticipants.length} names
                            </Button>
                        </Group>
                    </Accordion.Panel>
                </Accordion.Item>
            </Accordion>

            <Group justify="space-between" mb={16} mt={22}>
                <Button
                    variant="light"
                    color="red"
                    leftSection={<IconTrash />}
                    onClick={clearWorkbook}
                    disabled={!activeSheet || loadingWorkbook}
                >
                    Remove file
                </Button>
                <Button
                    variant="light"
                    leftSection={<IconUsers />}
                    onClick={importParticipants}
                    disabled={
                        importPreview.errors.length > 0 || importPreview.participants.length < 2
                    }
                >
                    Import {importPreview.participants.length} participants
                </Button>
            </Group>

            {canReturnToDraw && (
                <Group justify="center">
                    <Button
                        variant="subtle"
                        leftSection={<IconTrophy size={18} />}
                        onClick={onReturnToDraw}
                    >
                        Back to the draw
                    </Button>
                </Group>
            )}
        </Box>
    );
}

export default LuckyDrawImport;
