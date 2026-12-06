import type {
    SketchBackground,
    SketchElement,
    SketchHistoryState,
    SketchPoint,
    SketchRect,
    SketchRenderOptions,
} from "../types/sketchpad";

export const MAX_SKETCH_HISTORY = 100;

export function createSketchHistory(initial: SketchElement[] = []): SketchHistoryState {
    return {
        past: [],
        present: initial,
        future: [],
    };
}

export function pushSketchHistory(
    state: SketchHistoryState,
    next: SketchElement[],
): SketchHistoryState {
    const past = [...state.past, state.present];
    if (past.length > MAX_SKETCH_HISTORY) {
        past.shift();
    }
    return {
        past,
        present: next,
        future: [],
    };
}

export function undoSketchHistory(state: SketchHistoryState): SketchHistoryState {
    if (state.past.length === 0) {
        return state;
    }
    const previous = state.past[state.past.length - 1];
    return {
        past: state.past.slice(0, -1),
        present: previous,
        future: [state.present, ...state.future],
    };
}

export function redoSketchHistory(state: SketchHistoryState): SketchHistoryState {
    if (state.future.length === 0) {
        return state;
    }
    const [next, ...rest] = state.future;
    return {
        past: [...state.past, state.present],
        present: next,
        future: rest,
    };
}

export function normalizeRect(start: SketchPoint, end: SketchPoint): SketchRect {
    const x = Math.min(start.x, end.x);
    const y = Math.min(start.y, end.y);
    return {
        x,
        y,
        width: Math.abs(end.x - start.x),
        height: Math.abs(end.y - start.y),
    };
}

export function computeArrowHeadPoints(
    start: SketchPoint,
    end: SketchPoint,
    headLength: number,
): [SketchPoint, SketchPoint] {
    const angle = Math.atan2(end.y - start.y, end.x - start.x);
    const spread = Math.PI / 6;
    return [
        {
            x: end.x - headLength * Math.cos(angle - spread),
            y: end.y - headLength * Math.sin(angle - spread),
        },
        {
            x: end.x - headLength * Math.cos(angle + spread),
            y: end.y - headLength * Math.sin(angle + spread),
        },
    ];
}

function drawCheckerboard(ctx: CanvasRenderingContext2D, width: number, height: number): void {
    const size = 16;
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, width, height);
    ctx.fillStyle = "#e9ecef";
    for (let y = 0; y < height; y += size) {
        for (let x = 0; x < width; x += size) {
            if (((x / size + y / size) & 1) === 1) {
                ctx.fillRect(x, y, size, size);
            }
        }
    }
}

function drawGridBackground(ctx: CanvasRenderingContext2D, width: number, height: number): void {
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, width, height);
    ctx.strokeStyle = "#e9ecef";
    ctx.lineWidth = 1;
    const step = 24;
    ctx.beginPath();
    for (let x = step; x < width; x += step) {
        ctx.moveTo(x + 0.5, 0);
        ctx.lineTo(x + 0.5, height);
    }
    for (let y = step; y < height; y += step) {
        ctx.moveTo(0, y + 0.5);
        ctx.lineTo(width, y + 0.5);
    }
    ctx.stroke();
}

function applyPixelation(
    ctx: CanvasRenderingContext2D,
    rect: SketchRect,
    blockSize: number,
    canvasWidth: number,
    canvasHeight: number,
): void {
    const x0 = Math.max(0, Math.floor(rect.x));
    const y0 = Math.max(0, Math.floor(rect.y));
    const x1 = Math.min(canvasWidth, Math.ceil(rect.x + rect.width));
    const y1 = Math.min(canvasHeight, Math.ceil(rect.y + rect.height));
    const w = x1 - x0;
    const h = y1 - y0;
    if (w <= 0 || h <= 0) {
        return;
    }

    const safeBlock = Math.max(4, Math.round(blockSize));
    const imageData = ctx.getImageData(x0, y0, w, h);
    const { data } = imageData;

    for (let by = 0; by < h; by += safeBlock) {
        const bh = Math.min(safeBlock, h - by);
        for (let bx = 0; bx < w; bx += safeBlock) {
            const bw = Math.min(safeBlock, w - bx);
            let r = 0;
            let g = 0;
            let b = 0;
            let a = 0;
            let count = 0;

            for (let py = by; py < by + bh; py += 1) {
                for (let px = bx; px < bx + bw; px += 1) {
                    const idx = (py * w + px) * 4;
                    r += data[idx];
                    g += data[idx + 1];
                    b += data[idx + 2];
                    a += data[idx + 3];
                    count += 1;
                }
            }

            if (count === 0) {
                continue;
            }
            const avgR = Math.round(r / count);
            const avgG = Math.round(g / count);
            const avgB = Math.round(b / count);
            const avgA = Math.round(a / count);

            for (let py = by; py < by + bh; py += 1) {
                for (let px = bx; px < bx + bw; px += 1) {
                    const idx = (py * w + px) * 4;
                    data[idx] = avgR;
                    data[idx + 1] = avgG;
                    data[idx + 2] = avgB;
                    data[idx + 3] = avgA;
                }
            }
        }
    }

    ctx.putImageData(imageData, x0, y0);
}

function backgroundFillForEraser(background: SketchBackground): string {
    return background === "dark" ? "#1a1b1e" : "#ffffff";
}

/** Renders the background, optional base image, and all sketch elements onto a 2D canvas. */
export function renderSketchToContext(
    ctx: CanvasRenderingContext2D,
    elements: readonly SketchElement[],
    options: SketchRenderOptions,
): void {
    const { width, height, background, baseImage, forExport = false } = options;
    ctx.clearRect(0, 0, width, height);

    if (background === "white") {
        ctx.fillStyle = "#ffffff";
        ctx.fillRect(0, 0, width, height);
    } else if (background === "dark") {
        ctx.fillStyle = "#1a1b1e";
        ctx.fillRect(0, 0, width, height);
    } else if (background === "grid") {
        drawGridBackground(ctx, width, height);
    }

    if (baseImage) {
        ctx.drawImage(baseImage, 0, 0, width, height);
    }

    // Use an isolated offscreen annotation layer when available so the eraser can always
    // use destination-out without erasing the grid, base image, or preview checkerboard.
    let layerCanvas: HTMLCanvasElement | null = null;
    let layerCtx: CanvasRenderingContext2D | null = null;
    if (typeof document !== "undefined") {
        const candidate = document.createElement("canvas");
        candidate.width = width;
        candidate.height = height;
        const candidateCtx = candidate.getContext("2d");
        if (candidateCtx) {
            layerCanvas = candidate;
            layerCtx = candidateCtx;
        }
    }

    const drawTarget = layerCtx ?? ctx;
    const flushLayer = () => {
        if (layerCanvas && layerCtx) {
            ctx.drawImage(layerCanvas, 0, 0);
            layerCtx.clearRect(0, 0, width, height);
        }
    };

    for (const element of elements) {
        if (element.kind === "pixelate") {
            flushLayer();
            ctx.save();
            const rect = normalizeRect(element.start, element.end);
            applyPixelation(ctx, rect, element.blockSize, width, height);
            ctx.restore();
            continue;
        }

        drawTarget.save();

        if (element.kind === "pen" || element.kind === "highlighter" || element.kind === "eraser") {
            if (element.points.length === 0) {
                drawTarget.restore();
                continue;
            }
            drawTarget.lineCap = "round";
            drawTarget.lineJoin = "round";
            drawTarget.lineWidth = element.strokeWidth;
            drawTarget.globalAlpha =
                element.kind === "highlighter" ? Math.min(0.45, element.opacity) : element.opacity;

            if (element.kind === "eraser") {
                if (layerCtx || (background === "transparent" && !baseImage)) {
                    drawTarget.globalCompositeOperation = "destination-out";
                    drawTarget.strokeStyle = "#000000";
                } else {
                    drawTarget.strokeStyle = backgroundFillForEraser(background);
                }
            } else {
                drawTarget.strokeStyle = element.color;
            }

            drawTarget.beginPath();
            drawTarget.moveTo(element.points[0].x, element.points[0].y);
            if (element.points.length === 1) {
                drawTarget.lineTo(element.points[0].x + 0.1, element.points[0].y + 0.1);
            } else {
                for (let index = 1; index < element.points.length; index += 1) {
                    drawTarget.lineTo(element.points[index].x, element.points[index].y);
                }
            }
            drawTarget.stroke();
            drawTarget.restore();
            continue;
        }

        if (element.kind === "text") {
            drawTarget.globalAlpha = element.opacity;
            drawTarget.fillStyle = element.color;
            drawTarget.font = `600 ${element.fontSize}px system-ui, -apple-system, sans-serif`;
            drawTarget.textBaseline = "top";
            const lines = element.text.split("\n");
            lines.forEach((line, index) => {
                drawTarget.fillText(
                    line,
                    element.position.x,
                    element.position.y + index * element.fontSize * 1.25,
                );
            });
            drawTarget.restore();
            continue;
        }

        // Shape elements
        drawTarget.globalAlpha = element.opacity;
        drawTarget.strokeStyle = element.color;
        drawTarget.fillStyle = element.color;
        drawTarget.lineWidth = element.strokeWidth;
        drawTarget.lineCap = "round";
        drawTarget.lineJoin = "round";

        if (element.kind === "line" || element.kind === "arrow") {
            drawTarget.beginPath();
            drawTarget.moveTo(element.start.x, element.start.y);
            drawTarget.lineTo(element.end.x, element.end.y);
            drawTarget.stroke();

            if (element.kind === "arrow") {
                const headLength = Math.max(12, element.strokeWidth * 3.5);
                const [left, right] = computeArrowHeadPoints(
                    element.start,
                    element.end,
                    headLength,
                );
                drawTarget.beginPath();
                drawTarget.moveTo(left.x, left.y);
                drawTarget.lineTo(element.end.x, element.end.y);
                drawTarget.lineTo(right.x, right.y);
                drawTarget.stroke();
            }
        } else if (element.kind === "rect") {
            const rect = normalizeRect(element.start, element.end);
            if (element.filled) {
                drawTarget.fillRect(rect.x, rect.y, rect.width, rect.height);
            } else {
                drawTarget.strokeRect(rect.x, rect.y, rect.width, rect.height);
            }
        } else if (element.kind === "ellipse") {
            const rect = normalizeRect(element.start, element.end);
            const cx = rect.x + rect.width / 2;
            const cy = rect.y + rect.height / 2;
            drawTarget.beginPath();
            drawTarget.ellipse(
                cx,
                cy,
                Math.max(1, rect.width / 2),
                Math.max(1, rect.height / 2),
                0,
                0,
                Math.PI * 2,
            );
            if (element.filled) {
                drawTarget.fill();
            } else {
                drawTarget.stroke();
            }
        }

        drawTarget.restore();
    }

    flushLayer();

    // Paint preview checkerboard behind the rendered image so pixelate/eraser never touch it.
    if (background === "transparent" && !forExport) {
        ctx.save();
        ctx.globalCompositeOperation = "destination-over";
        drawCheckerboard(ctx, width, height);
        ctx.restore();
    }
}

function escapeXml(text: string): string {
    return text
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;")
        .replace(/'/g, "&apos;");
}

function fmt(value: number): string {
    return Number(value.toFixed(2)).toString();
}

/**
 * Serializes vector sketch elements to a standalone SVG string.
 * Optional baseImageDataUrl embeds an uploaded screenshot beneath the annotations.
 */
export function serializeSketchToSvg(
    elements: readonly SketchElement[],
    width: number,
    height: number,
    background: SketchBackground,
    baseImageDataUrl?: string | null,
): string {
    const parts: string[] = [
        `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">`,
    ];

    if (background === "white" || background === "grid") {
        parts.push(`<rect width="100%" height="100%" fill="#ffffff" />`);
    } else if (background === "dark") {
        parts.push(`<rect width="100%" height="100%" fill="#1a1b1e" />`);
    }

    if (background === "grid") {
        const lines: string[] = [];
        for (let x = 24; x < width; x += 24) {
            lines.push(`M${x} 0V${height}`);
        }
        for (let y = 24; y < height; y += 24) {
            lines.push(`M0 ${y}H${width}`);
        }
        if (lines.length > 0) {
            parts.push(
                `<path d="${lines.join(" ")}" stroke="#e9ecef" stroke-width="1" fill="none" />`,
            );
        }
    }

    if (baseImageDataUrl) {
        parts.push(
            `<image href="${escapeXml(baseImageDataUrl)}" x="0" y="0" width="${width}" height="${height}" />`,
        );
    }

    for (const element of elements) {
        if (element.kind === "pixelate") {
            const rect = normalizeRect(element.start, element.end);
            parts.push(
                `<rect x="${fmt(rect.x)}" y="${fmt(rect.y)}" width="${fmt(rect.width)}" height="${fmt(rect.height)}" fill="#212529" />`,
            );
            continue;
        }

        if (element.kind === "pen" || element.kind === "highlighter" || element.kind === "eraser") {
            if (element.points.length === 0) {
                continue;
            }
            const d =
                element.points.length === 1
                    ? `M${fmt(element.points[0].x)} ${fmt(element.points[0].y)} L${fmt(element.points[0].x + 0.01)} ${fmt(element.points[0].y + 0.01)}`
                    : element.points
                          .map((pt, index) => `${index === 0 ? "M" : "L"}${fmt(pt.x)} ${fmt(pt.y)}`)
                          .join(" ");
            const strokeColor =
                element.kind === "eraser" ? backgroundFillForEraser(background) : element.color;
            const opacity =
                element.kind === "highlighter" ? Math.min(0.45, element.opacity) : element.opacity;
            parts.push(
                `<path d="${d}" stroke="${escapeXml(strokeColor)}" stroke-width="${fmt(element.strokeWidth)}" stroke-opacity="${fmt(opacity)}" fill="none" stroke-linecap="round" stroke-linejoin="round" />`,
            );
            continue;
        }

        if (element.kind === "text") {
            const lines = element.text.split("\n");
            lines.forEach((line, index) => {
                const y = element.position.y + element.fontSize + index * element.fontSize * 1.25;
                parts.push(
                    `<text x="${fmt(element.position.x)}" y="${fmt(y)}" fill="${escapeXml(element.color)}" fill-opacity="${fmt(element.opacity)}" font-family="system-ui, -apple-system, sans-serif" font-size="${fmt(element.fontSize)}" font-weight="600">${escapeXml(line)}</text>`,
                );
            });
            continue;
        }

        if (element.kind === "line" || element.kind === "arrow") {
            parts.push(
                `<line x1="${fmt(element.start.x)}" y1="${fmt(element.start.y)}" x2="${fmt(element.end.x)}" y2="${fmt(element.end.y)}" stroke="${escapeXml(element.color)}" stroke-width="${fmt(element.strokeWidth)}" stroke-opacity="${fmt(element.opacity)}" stroke-linecap="round" />`,
            );
            if (element.kind === "arrow") {
                const headLength = Math.max(12, element.strokeWidth * 3.5);
                const [left, right] = computeArrowHeadPoints(
                    element.start,
                    element.end,
                    headLength,
                );
                parts.push(
                    `<path d="M${fmt(left.x)} ${fmt(left.y)} L${fmt(element.end.x)} ${fmt(element.end.y)} L${fmt(right.x)} ${fmt(right.y)}" stroke="${escapeXml(element.color)}" stroke-width="${fmt(element.strokeWidth)}" stroke-opacity="${fmt(element.opacity)}" fill="none" stroke-linecap="round" stroke-linejoin="round" />`,
                );
            }
            continue;
        }

        if (element.kind === "rect") {
            const rect = normalizeRect(element.start, element.end);
            const fill = element.filled ? escapeXml(element.color) : "none";
            const stroke = element.filled ? "none" : escapeXml(element.color);
            parts.push(
                `<rect x="${fmt(rect.x)}" y="${fmt(rect.y)}" width="${fmt(rect.width)}" height="${fmt(rect.height)}" fill="${fill}" stroke="${stroke}" stroke-width="${fmt(element.strokeWidth)}" opacity="${fmt(element.opacity)}" />`,
            );
            continue;
        }

        if (element.kind === "ellipse") {
            const rect = normalizeRect(element.start, element.end);
            const cx = rect.x + rect.width / 2;
            const cy = rect.y + rect.height / 2;
            const fill = element.filled ? escapeXml(element.color) : "none";
            const stroke = element.filled ? "none" : escapeXml(element.color);
            parts.push(
                `<ellipse cx="${fmt(cx)}" cy="${fmt(cy)}" rx="${fmt(rect.width / 2)}" ry="${fmt(rect.height / 2)}" fill="${fill}" stroke="${stroke}" stroke-width="${fmt(element.strokeWidth)}" opacity="${fmt(element.opacity)}" />`,
            );
        }
    }

    parts.push("</svg>");
    return parts.join("\n");
}
