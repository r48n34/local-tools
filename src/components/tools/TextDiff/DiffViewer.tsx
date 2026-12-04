import { Box, Text } from "@mantine/core";
import type { DiffLine, DiffViewMode, InlineSegment, SideBySideRow } from "../../../types/textDiff";
import classes from "./DiffViewer.module.css";

interface DiffViewerProps {
    viewMode: DiffViewMode;
    lines: DiffLine[];
    rows: SideBySideRow[];
    onlyChanges: boolean;
}

function renderSegments(segments: InlineSegment[] | undefined, fallback: string) {
    if (!segments) {
        return fallback || "\u00a0";
    }
    if (segments.length === 0) {
        return "\u00a0";
    }
    return segments.map((seg, index) => {
        if (seg.type === "insert") {
            return (
                <span key={index} className={classes.inlineInsert}>
                    {seg.value}
                </span>
            );
        }
        if (seg.type === "delete") {
            return (
                <span key={index} className={classes.inlineDelete}>
                    {seg.value}
                </span>
            );
        }
        return <span key={index}>{seg.value}</span>;
    });
}

function cellToneClass(type: "equal" | "insert" | "delete" | "empty"): string {
    if (type === "insert") {
        return classes.insert;
    }
    if (type === "delete") {
        return classes.delete;
    }
    if (type === "empty") {
        return classes.empty;
    }
    return "";
}

function DiffViewer({ viewMode, lines, rows, onlyChanges }: DiffViewerProps) {
    if (lines.length === 0) {
        return (
            <Box className={classes.wrapper} p="lg">
                <Text ta="center" c="dimmed" size="sm">
                    Paste or load text in both panels above to see differences.
                </Text>
            </Box>
        );
    }

    if (viewMode === "unified") {
        const visibleLines = onlyChanges ? lines.filter((line) => line.type !== "equal") : lines;
        if (visibleLines.length === 0) {
            return (
                <Box className={classes.wrapper} p="lg">
                    <Text ta="center" c="teal" size="sm" fw={500}>
                        Both texts are identical under the current comparison options.
                    </Text>
                </Box>
            );
        }

        return (
            <Box className={classes.wrapper}>
                <table className={classes.table}>
                    <tbody>
                        {visibleLines.map((line, index) => {
                            const tone = cellToneClass(line.type);
                            const symbol =
                                line.type === "insert" ? "+" : line.type === "delete" ? "-" : " ";
                            return (
                                <tr key={index} className={tone}>
                                    <td className={classes.lineNum}>{line.oldLineNumber ?? ""}</td>
                                    <td className={classes.lineNum}>{line.newLineNumber ?? ""}</td>
                                    <td className={classes.prefix}>{symbol}</td>
                                    <td className={classes.codeCell}>{line.value || "\u00a0"}</td>
                                </tr>
                            );
                        })}
                    </tbody>
                </table>
            </Box>
        );
    }

    const visibleRows = onlyChanges
        ? rows.filter((row) => row.left.type !== "equal" || row.right.type !== "equal")
        : rows;

    if (visibleRows.length === 0) {
        return (
            <Box className={classes.wrapper} p="lg">
                <Text ta="center" c="teal" size="sm" fw={500}>
                    Both texts are identical under the current comparison options.
                </Text>
            </Box>
        );
    }

    return (
        <Box className={classes.wrapper}>
            <table className={classes.table}>
                <tbody>
                    {visibleRows.map((row, index) => (
                        <tr key={index}>
                            <td className={`${classes.lineNum} ${cellToneClass(row.left.type)}`}>
                                {row.left.lineNumber ?? ""}
                            </td>
                            <td
                                className={`${classes.codeCell} ${classes.splitDivider} ${cellToneClass(row.left.type)}`}
                            >
                                {renderSegments(row.left.segments, row.left.value)}
                            </td>
                            <td className={`${classes.lineNum} ${cellToneClass(row.right.type)}`}>
                                {row.right.lineNumber ?? ""}
                            </td>
                            <td className={`${classes.codeCell} ${cellToneClass(row.right.type)}`}>
                                {renderSegments(row.right.segments, row.right.value)}
                            </td>
                        </tr>
                    ))}
                </tbody>
            </table>
        </Box>
    );
}

export default DiffViewer;
