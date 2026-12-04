import { Box, Text } from "@mantine/core";
import { useElementSize } from "@mantine/hooks";
import { useEffect, useRef } from "react";
import type { CSSProperties, PointerEvent as ReactPointerEvent } from "react";

import type { CropAnchor, CropHandle, CropPoint, CropRect } from "../../../types/imageCrop";
import {
    applyAspect,
    clampRect,
    fitImageRect,
    moveRect,
    normalizeRect,
    OPPOSITE_ANCHOR,
    resizeRect,
} from "../../../utils/imageCrop";

const CORNER_HANDLES: CropHandle[] = ["nw", "ne", "sw", "se"];
const HANDLES: CropHandle[] = ["nw", "n", "ne", "e", "se", "s", "sw", "w"];
const MIN_SELECTION = 8;

type DragState =
    | { kind: "new"; start: CropPoint; previous: CropRect | null }
    | { kind: "move"; start: CropPoint; rect: CropRect }
    | { kind: "resize"; handle: CropHandle; rect: CropRect };

type CropStageProps = {
    source: HTMLCanvasElement | null;
    selection: CropRect | null;
    /** null means freeform resizing */
    aspect: number | null;
    onSelectionChange: (rect: CropRect) => void;
    disabled?: boolean;
};

const HANDLE_STYLES: Record<CropHandle, CSSProperties> = {
    nw: { left: -5, top: -5, cursor: "nwse-resize" },
    n: { left: "calc(50% - 5px)", top: -5, cursor: "ns-resize" },
    ne: { right: -5, top: -5, cursor: "nesw-resize" },
    e: { right: -5, top: "calc(50% - 5px)", cursor: "ew-resize" },
    se: { right: -5, bottom: -5, cursor: "nwse-resize" },
    s: { left: "calc(50% - 5px)", bottom: -5, cursor: "ns-resize" },
    sw: { left: -5, bottom: -5, cursor: "nesw-resize" },
    w: { left: -5, top: "calc(50% - 5px)", cursor: "ew-resize" },
};

function anchorFromDrag(start: CropPoint, end: CropPoint): CropAnchor {
    const horizontal = end.x >= start.x ? "w" : "e";
    const vertical = end.y >= start.y ? "n" : "s";
    return `${vertical}${horizontal}` as CropAnchor;
}

function CropStage({
    source,
    selection,
    aspect,
    onSelectionChange,
    disabled = false,
}: CropStageProps) {
    const {
        ref: containerRef,
        width: containerWidth,
        height: containerHeight,
    } = useElementSize<HTMLDivElement>();
    const canvasRef = useRef<HTMLCanvasElement | null>(null);
    const dragRef = useRef<DragState | null>(null);

    const fitted = source
        ? fitImageRect(containerWidth, containerHeight, source.width, source.height)
        : { scale: 0, offsetX: 0, offsetY: 0, width: 0, height: 0 };

    useEffect(() => {
        const canvas = canvasRef.current;
        if (!canvas || !source || fitted.width <= 0 || fitted.height <= 0) {
            return;
        }

        const width = Math.max(1, Math.round(fitted.width));
        const height = Math.max(1, Math.round(fitted.height));
        canvas.width = width;
        canvas.height = height;
        const context = canvas.getContext("2d");
        context?.drawImage(source, 0, 0, width, height);
    }, [source, fitted.width, fitted.height]);

    const bounds: CropRect | null = source
        ? { x: 0, y: 0, width: source.width, height: source.height }
        : null;

    function pointerToNatural(
        event: ReactPointerEvent<HTMLDivElement>,
        element: HTMLElement,
    ): CropPoint | null {
        if (!source || fitted.scale <= 0) {
            return null;
        }

        const rect = element.getBoundingClientRect();
        return {
            x: (event.clientX - rect.left) / fitted.scale,
            y: (event.clientY - rect.top) / fitted.scale,
        };
    }

    function handlePointerDown(event: ReactPointerEvent<HTMLDivElement>): void {
        if (disabled || !source || !bounds || fitted.scale <= 0) {
            return;
        }

        const handle = (event.target as HTMLElement).dataset.handle;
        const point = pointerToNatural(event, event.currentTarget);
        if (!point) {
            return;
        }

        event.preventDefault();
        event.currentTarget.setPointerCapture(event.pointerId);

        if (handle === "move" && selection) {
            dragRef.current = { kind: "move", start: point, rect: selection };
            return;
        }

        if (handle && HANDLES.includes(handle as CropHandle) && selection) {
            dragRef.current = {
                kind: "resize",
                handle: handle as CropHandle,
                rect: selection,
            };
            return;
        }

        dragRef.current = { kind: "new", start: point, previous: selection };
        onSelectionChange({ x: point.x, y: point.y, width: 1, height: 1 });
    }

    function handlePointerMove(event: ReactPointerEvent<HTMLDivElement>): void {
        const drag = dragRef.current;
        if (!drag || !bounds || !source) {
            return;
        }

        const point = pointerToNatural(event, event.currentTarget);
        if (!point) {
            return;
        }

        if (drag.kind === "new") {
            let next = normalizeRect(drag.start, point);
            if (aspect && next.width >= MIN_SELECTION && next.height >= MIN_SELECTION) {
                next = applyAspect(
                    next,
                    aspect,
                    anchorFromDrag(drag.start, point),
                    bounds,
                    MIN_SELECTION,
                );
            }
            onSelectionChange(clampRect(next, bounds, 1));
            return;
        }

        if (drag.kind === "move") {
            onSelectionChange(
                moveRect(drag.rect, point.x - drag.start.x, point.y - drag.start.y, bounds),
            );
            return;
        }

        let next = resizeRect(drag.rect, drag.handle, point, bounds, MIN_SELECTION);
        if (aspect && CORNER_HANDLES.includes(drag.handle)) {
            next = applyAspect(
                next,
                aspect,
                OPPOSITE_ANCHOR[drag.handle as CropAnchor],
                bounds,
                MIN_SELECTION,
            );
        }
        onSelectionChange(next);
    }

    function handlePointerUp(event: ReactPointerEvent<HTMLDivElement>): void {
        const drag = dragRef.current;
        dragRef.current = null;

        if (event.currentTarget.hasPointerCapture(event.pointerId)) {
            event.currentTarget.releasePointerCapture(event.pointerId);
        }

        if (!drag || !bounds) {
            return;
        }

        if (drag.kind === "new") {
            if (!selection || selection.width < MIN_SELECTION || selection.height < MIN_SELECTION) {
                onSelectionChange(drag.previous ?? { ...bounds });
            }
        }
    }

    function handleKeyDown(event: React.KeyboardEvent<HTMLDivElement>): void {
        if (!selection || !bounds) {
            return;
        }

        const step = event.shiftKey ? 10 : 1;
        const deltas: Record<string, [number, number]> = {
            ArrowLeft: [-step, 0],
            ArrowRight: [step, 0],
            ArrowUp: [0, -step],
            ArrowDown: [0, step],
        };
        const delta = deltas[event.key];
        if (!delta) {
            return;
        }

        event.preventDefault();
        onSelectionChange(moveRect(selection, delta[0], delta[1], bounds));
    }

    const displayRect =
        selection && fitted.scale > 0
            ? {
                  x: selection.x * fitted.scale,
                  y: selection.y * fitted.scale,
                  width: selection.width * fitted.scale,
                  height: selection.height * fitted.scale,
              }
            : null;
    // Edge handles would break a locked ratio, so only corners stay visible.
    const visibleHandles = aspect ? CORNER_HANDLES : HANDLES;

    return (
        <Box
            ref={containerRef}
            pos="relative"
            h={{ base: 320, sm: 460 }}
            style={{
                background: "var(--mantine-color-dark-8)",
                borderRadius: 8,
                overflow: "hidden",
                touchAction: "none",
            }}
        >
            {!source && (
                <Text c="dimmed" fz="sm" ta="center" pt={140}>
                    Drop an image to start cropping
                </Text>
            )}

            {source && fitted.width > 0 && (
                <Box
                    pos="absolute"
                    style={{
                        left: fitted.offsetX,
                        top: fitted.offsetY,
                        width: fitted.width,
                        height: fitted.height,
                    }}
                >
                    <canvas
                        ref={canvasRef}
                        style={{ display: "block", width: "100%", height: "100%" }}
                    />

                    <Box
                        pos="absolute"
                        inset={0}
                        tabIndex={0}
                        aria-label="Crop selection area"
                        onPointerDown={handlePointerDown}
                        onPointerMove={handlePointerMove}
                        onPointerUp={handlePointerUp}
                        onPointerCancel={handlePointerUp}
                        onKeyDown={handleKeyDown}
                        style={{
                            cursor: disabled ? "default" : "crosshair",
                            outline: "none",
                            touchAction: "none",
                        }}
                    >
                        {displayRect && (
                            <div
                                data-handle="move"
                                style={{
                                    position: "absolute",
                                    left: displayRect.x,
                                    top: displayRect.y,
                                    width: displayRect.width,
                                    height: displayRect.height,
                                    border: "2px solid var(--mantine-color-blue-5)",
                                    boxShadow: "0 0 0 9999px rgba(0, 0, 0, 0.45)",
                                    cursor: disabled ? "default" : "move",
                                }}
                            >
                                {visibleHandles.map((handle) => (
                                    <div
                                        key={handle}
                                        data-handle={handle}
                                        aria-hidden="true"
                                        style={{
                                            position: "absolute",
                                            width: 10,
                                            height: 10,
                                            background: "#fff",
                                            border: "2px solid var(--mantine-color-blue-5)",
                                            borderRadius: 2,
                                            touchAction: "none",
                                            ...HANDLE_STYLES[handle],
                                        }}
                                    />
                                ))}
                            </div>
                        )}
                    </Box>
                </Box>
            )}
        </Box>
    );
}

export default CropStage;
