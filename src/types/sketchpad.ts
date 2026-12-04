export type SketchTool =
    | "pen"
    | "highlighter"
    | "line"
    | "arrow"
    | "rect"
    | "ellipse"
    | "text"
    | "pixelate"
    | "eraser";

export type SketchBackground = "white" | "transparent" | "dark" | "grid";

export type SketchExportFormat = "png" | "jpeg" | "webp" | "svg";

export interface SketchPoint {
    x: number;
    y: number;
}

export interface SketchPathElement {
    id: string;
    kind: "pen" | "highlighter" | "eraser";
    color: string;
    strokeWidth: number;
    opacity: number;
    points: SketchPoint[];
}

export interface SketchShapeElement {
    id: string;
    kind: "line" | "arrow" | "rect" | "ellipse";
    color: string;
    strokeWidth: number;
    opacity: number;
    start: SketchPoint;
    end: SketchPoint;
    filled: boolean;
}

export interface SketchTextElement {
    id: string;
    kind: "text";
    color: string;
    fontSize: number;
    opacity: number;
    position: SketchPoint;
    text: string;
}

export interface SketchPixelateElement {
    id: string;
    kind: "pixelate";
    start: SketchPoint;
    end: SketchPoint;
    blockSize: number;
}

export type SketchElement =
    | SketchPathElement
    | SketchShapeElement
    | SketchTextElement
    | SketchPixelateElement;

export interface SketchHistoryState {
    past: SketchElement[][];
    present: SketchElement[];
    future: SketchElement[][];
}

export interface SketchRect {
    x: number;
    y: number;
    width: number;
    height: number;
}

export interface SketchRenderOptions {
    width: number;
    height: number;
    background: SketchBackground;
    baseImage?: HTMLImageElement | null;
    /** When true, skips the checkerboard preview on transparent backgrounds (for export). */
    forExport?: boolean;
}
