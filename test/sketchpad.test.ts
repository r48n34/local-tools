import assert from "node:assert/strict";
import { describe, test } from "vitest";
import type { SketchElement } from "../src/types/sketchpad.ts";
import {
    computeArrowHeadPoints,
    createSketchHistory,
    MAX_SKETCH_HISTORY,
    normalizeRect,
    pushSketchHistory,
    redoSketchHistory,
    serializeSketchToSvg,
    undoSketchHistory,
} from "../src/utils/sketchpadUtils.ts";

const sampleLine: SketchElement = {
    id: "line-1",
    kind: "line",
    color: "#fa5252",
    strokeWidth: 4,
    opacity: 1,
    start: { x: 10, y: 20 },
    end: { x: 110, y: 20 },
    filled: false,
};

const sampleText: SketchElement = {
    id: "text-1",
    kind: "text",
    color: "#228be6",
    fontSize: 20,
    opacity: 1,
    position: { x: 30, y: 40 },
    text: "Hello <World> & Friends",
};

describe("sketchpadUtils", () => {
    test("undo/redo history tracks edits and clears future on new push", () => {
        let state = createSketchHistory();
        assert.equal(state.present.length, 0);

        state = pushSketchHistory(state, [sampleLine]);
        state = pushSketchHistory(state, [sampleLine, sampleText]);
        assert.equal(state.present.length, 2);

        state = undoSketchHistory(state);
        assert.equal(state.present.length, 1);
        assert.equal(state.future.length, 1);

        state = redoSketchHistory(state);
        assert.equal(state.present.length, 2);

        state = undoSketchHistory(state);
        state = pushSketchHistory(state, [sampleText]);
        assert.equal(state.future.length, 0);
        assert.deepEqual(state.present, [sampleText]);
    });

    test("history past stack caps at MAX_SKETCH_HISTORY", () => {
        let state = createSketchHistory();
        for (let i = 0; i < MAX_SKETCH_HISTORY + 15; i += 1) {
            state = pushSketchHistory(state, [sampleLine]);
        }
        assert.equal(state.past.length, MAX_SKETCH_HISTORY);
    });

    test("normalizeRect handles reversed drag coordinates", () => {
        assert.deepEqual(normalizeRect({ x: 100, y: 80 }, { x: 40, y: 20 }), {
            x: 40,
            y: 20,
            width: 60,
            height: 60,
        });
    });

    test("computeArrowHeadPoints returns two symmetric wings behind the tip", () => {
        const [left, right] = computeArrowHeadPoints({ x: 0, y: 0 }, { x: 100, y: 0 }, 20);
        assert.ok(left.x < 100);
        assert.ok(right.x < 100);
        assert.ok(Math.abs(left.x - right.x) < 1e-6);
        assert.ok(Math.abs(left.y + right.y) < 1e-6);
    });

    test("serializeSketchToSvg emits valid XML and escapes text entities", () => {
        const svg = serializeSketchToSvg([sampleLine, sampleText], 800, 600, "grid");
        assert.ok(
            svg.startsWith('<svg xmlns="http://www.w3.org/2000/svg" width="800" height="600"'),
        );
        assert.ok(svg.includes('<line x1="10" y1="20" x2="110" y2="20"'));
        assert.ok(svg.includes("Hello &lt;World&gt; &amp; Friends"));
        assert.ok(svg.endsWith("</svg>"));

        const singleDot: SketchElement = {
            id: "dot-1",
            kind: "pen",
            color: "#000000",
            strokeWidth: 4,
            opacity: 1,
            points: [{ x: 50, y: 60 }],
        };
        const dotSvg = serializeSketchToSvg([singleDot], 200, 200, "white");
        assert.ok(dotSvg.includes('d="M50 60 L50.01 60.01"'));
    });
});
