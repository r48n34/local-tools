import { Box, Button, Group, Paper, TextInput } from "@mantine/core";
import { useEffect, useRef, useState } from "react";
import type { PointerEvent as ReactPointerEvent } from "react";

import type {
    SketchBackground,
    SketchElement,
    SketchPoint,
    SketchTool,
} from "../../../types/sketchpad";
import { renderSketchToContext } from "../../../utils/sketchpadUtils";

interface SketchpadCanvasProps {
    width: number;
    height: number;
    tool: SketchTool;
    color: string;
    strokeWidth: number;
    filled: boolean;
    background: SketchBackground;
    baseImage: HTMLImageElement | null;
    elements: SketchElement[];
    onCommitElement: (element: SketchElement) => void;
}

function makeId(): string {
    return typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
        ? crypto.randomUUID()
        : `${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

function SketchpadCanvas({
    width,
    height,
    tool,
    color,
    strokeWidth,
    filled,
    background,
    baseImage,
    elements,
    onCommitElement,
}: SketchpadCanvasProps) {
    const canvasRef = useRef<HTMLCanvasElement | null>(null);
    const [draftElement, setDraftElement] = useState<SketchElement | null>(null);
    const [pendingTextPos, setPendingTextPos] = useState<SketchPoint | null>(null);
    const [textInput, setTextInput] = useState("");
    const activePointerIdRef = useRef<number | null>(null);
    const draftElementRef = useRef<SketchElement | null>(null);

    useEffect(() => {
        const canvas = canvasRef.current;
        if (!canvas) {
            return;
        }
        const ctx = canvas.getContext("2d");
        if (!ctx) {
            return;
        }

        const renderList = draftElement ? [...elements, draftElement] : elements;
        renderSketchToContext(ctx, renderList, {
            width,
            height,
            background,
            baseImage,
            forExport: false,
        });
    }, [elements, draftElement, width, height, background, baseImage]);

    const getCanvasPoint = (event: ReactPointerEvent<HTMLCanvasElement>): SketchPoint => {
        const canvas = canvasRef.current;
        if (!canvas) {
            return { x: 0, y: 0 };
        }
        const rect = canvas.getBoundingClientRect();
        const scaleX = rect.width > 0 ? width / rect.width : 1;
        const scaleY = rect.height > 0 ? height / rect.height : 1;
        return {
            x: (event.clientX - rect.left) * scaleX,
            y: (event.clientY - rect.top) * scaleY,
        };
    };

    const handlePointerDown = (event: ReactPointerEvent<HTMLCanvasElement>) => {
        if (event.button !== 0) {
            return;
        }
        const point = getCanvasPoint(event);

        if (tool === "text") {
            setPendingTextPos(point);
            setTextInput("");
            return;
        }

        if (activePointerIdRef.current !== null) {
            return;
        }
        event.currentTarget.setPointerCapture(event.pointerId);
        activePointerIdRef.current = event.pointerId;

        let nextDraft: SketchElement;
        if (tool === "pen" || tool === "highlighter" || tool === "eraser") {
            nextDraft = {
                id: makeId(),
                kind: tool,
                color,
                strokeWidth: tool === "highlighter" ? Math.max(12, strokeWidth * 2.5) : strokeWidth,
                opacity: tool === "highlighter" ? 0.38 : 1,
                points: [point],
            };
        } else if (tool === "pixelate") {
            nextDraft = {
                id: makeId(),
                kind: "pixelate",
                start: point,
                end: point,
                blockSize: Math.max(8, strokeWidth * 2),
            };
        } else {
            nextDraft = {
                id: makeId(),
                kind: tool,
                color,
                strokeWidth,
                opacity: 1,
                start: point,
                end: point,
                filled,
            };
        }

        draftElementRef.current = nextDraft;
        setDraftElement(nextDraft);
    };

    const handlePointerMove = (event: ReactPointerEvent<HTMLCanvasElement>) => {
        if (activePointerIdRef.current !== event.pointerId) {
            return;
        }
        const current = draftElementRef.current;
        if (!current) {
            return;
        }
        const point = getCanvasPoint(event);
        let updated: SketchElement;
        switch (current.kind) {
            case "pen":
            case "highlighter":
            case "eraser":
                updated = { ...current, points: [...current.points, point] };
                break;
            case "pixelate":
                updated = { ...current, end: point };
                break;
            case "text":
                updated = current;
                break;
            case "line":
            case "arrow":
            case "rect":
            case "ellipse":
                updated = { ...current, end: point };
                break;
        }
        draftElementRef.current = updated;
        setDraftElement(updated);
    };

    const finishDrawing = (event: ReactPointerEvent<HTMLCanvasElement>) => {
        if (activePointerIdRef.current !== event.pointerId) {
            return;
        }
        activePointerIdRef.current = null;
        const committed = draftElementRef.current;
        draftElementRef.current = null;
        setDraftElement(null);
        if (committed) {
            onCommitElement(committed);
        }
    };

    const handleCommitText = () => {
        const trimmed = textInput.trim();
        if (pendingTextPos && trimmed.length > 0) {
            onCommitElement({
                id: makeId(),
                kind: "text",
                color,
                fontSize: Math.max(14, strokeWidth * 4),
                opacity: 1,
                position: pendingTextPos,
                text: trimmed,
            });
        }
        setPendingTextPos(null);
        setTextInput("");
    };

    return (
        <Box pos="relative">
            <Box
                style={{
                    borderRadius: "var(--mantine-radius-md)",
                    overflow: "hidden",
                    border: "1px solid var(--mantine-color-default-border)",
                    touchAction: "none",
                }}
            >
                <canvas
                    ref={canvasRef}
                    width={width}
                    height={height}
                    aria-label="Drawing and annotation canvas"
                    onPointerDown={handlePointerDown}
                    onPointerMove={handlePointerMove}
                    onPointerUp={finishDrawing}
                    onPointerCancel={finishDrawing}
                    style={{
                        width: "100%",
                        height: "auto",
                        display: "block",
                        cursor: tool === "text" ? "text" : "crosshair",
                    }}
                />
            </Box>

            {pendingTextPos && (
                <Paper shadow="md" withBorder p="xs" radius="md" mt="xs" style={{ maxWidth: 420 }}>
                    <Group gap="xs">
                        <TextInput
                            placeholder="Type annotation text..."
                            value={textInput}
                            onChange={(event) => setTextInput(event.currentTarget.value)}
                            onKeyDown={(event) => {
                                if (event.key === "Enter") {
                                    handleCommitText();
                                } else if (event.key === "Escape") {
                                    setPendingTextPos(null);
                                    setTextInput("");
                                }
                            }}
                            style={{ flex: 1 }}
                            autoFocus
                        />
                        <Button size="xs" onClick={handleCommitText}>
                            Place
                        </Button>
                        <Button
                            size="xs"
                            variant="subtle"
                            color="gray"
                            onClick={() => {
                                setPendingTextPos(null);
                                setTextInput("");
                            }}
                        >
                            Cancel
                        </Button>
                    </Group>
                </Paper>
            )}
        </Box>
    );
}

export default SketchpadCanvas;
