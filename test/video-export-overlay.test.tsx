import assert from "node:assert/strict";
import { afterEach, test, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MantineProvider } from "@mantine/core";
import VideoExportOverlay from "../src/components/tools/VideoEditor/VideoExportOverlay.tsx";
import type { VideoExportPhase, VideoExportProgress } from "../src/types/videoEditor.ts";

afterEach(() => {
    cleanup();
});

function renderOverlay(phase: VideoExportPhase, progress: VideoExportProgress | null) {
    const onCancel = vi.fn();
    render(
        <MantineProvider>
            <VideoExportOverlay phase={phase} progress={progress} onCancel={onCancel} />
        </MantineProvider>,
    );
    return { onCancel };
}

test("shows the encoding phase with live progress and the keep-tab-open hint", () => {
    renderOverlay("encoding", { ratio: 0.42, preparedClips: 3, totalClips: 3 });

    const dialog = screen.getByRole("dialog");
    assert.ok(dialog.getAttribute("aria-labelledby"), "the dialog is labelled by its title");
    assert.ok(screen.getByText("Encoding MP4…"));
    assert.ok(screen.getByText(/Keep this tab open until export finishes\./));
    assert.ok(screen.getByText("42%"));
    assert.ok(screen.getByText("42% of the timeline encoded"));
});

test("counts the prepared clips before encoding starts", () => {
    renderOverlay("preparing", { ratio: 0.4, preparedClips: 2, totalClips: 5 });

    assert.ok(screen.getByText("Preparing clips…"));
    assert.ok(screen.getByText("2 of 5 clips ready"));
    assert.ok(screen.getByText("40%"));
});

test("hides the percentage while the engine loads", () => {
    renderOverlay("loading", null);

    assert.ok(screen.getByText("Loading the local video engine…"));
    assert.equal(screen.queryByText(/%$/), null);
    assert.ok(screen.getByText("Starting the bundled encoder"));
});

test("minimizes into a floating pill and expands again", async () => {
    const user = userEvent.setup();
    renderOverlay("encoding", { ratio: 0.3, preparedClips: 2, totalClips: 3 });

    await user.click(screen.getByRole("button", { name: "Minimize" }));

    assert.equal(screen.queryByRole("dialog"), null);
    assert.ok(screen.getByRole("complementary", { name: "Video export in progress" }));
    assert.ok(screen.getByText("Encoding MP4…"));
    assert.ok(screen.getByRole("button", { name: "Cancel export" }));

    await user.click(screen.getByRole("button", { name: "Show export progress" }));

    assert.ok(screen.getByRole("dialog"));
    assert.ok(screen.getByRole("button", { name: "Minimize" }));
});

test("asks the page to cancel the running export", async () => {
    const user = userEvent.setup();
    const { onCancel } = renderOverlay("finishing", {
        ratio: 1,
        preparedClips: 1,
        totalClips: 1,
    });

    assert.ok(screen.getByText("Writing your MP4 file…"));
    await user.click(screen.getByRole("button", { name: "Cancel export" }));

    assert.equal(onCancel.mock.calls.length, 1);
});
