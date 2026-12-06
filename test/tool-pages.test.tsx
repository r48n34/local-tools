import type { ComponentType } from "react";
import { afterEach, vi, test } from "vitest";
import { cleanup, render } from "@testing-library/react";
import { HelmetProvider } from "react-helmet-async";
import { MantineProvider } from "@mantine/core";
import { MemoryRouter } from "react-router-dom";

/**
 * Tool pages are mostly UI: their heavy work only starts on user interaction.
 * These smoke tests make sure every page module still loads and mounts without
 * crashing (no missing imports, no invalid hook usage, no render-time browser
 * API assumptions).
 */

function createFakeCanvasContext(canvas: HTMLCanvasElement): CanvasRenderingContext2D {
    const data = new Uint8ClampedArray(4);
    const state: Record<string, unknown> = {
        canvas,
        getImageData: (_x = 0, _y = 0, width = 1, height = 1) => ({
            data: new Uint8ClampedArray(Math.max(1, width * height * 4)),
            width,
            height,
        }),
        putImageData: () => undefined,
        createImageData: (width = 1, height = 1) => ({
            data: new Uint8ClampedArray(Math.max(1, width * height * 4)),
            width,
            height,
        }),
        measureText: (text: string) => ({ width: text.length * 8 }),
        createLinearGradient: () => ({ addColorStop: () => undefined }),
        createRadialGradient: () => ({ addColorStop: () => undefined }),
        createPattern: () => ({}),
        getLineDash: () => [],
        setLineDash: () => undefined,
        save: () => undefined,
        restore: () => undefined,
        clearRect: () => undefined,
        fillRect: () => undefined,
        strokeRect: () => undefined,
        drawImage: () => undefined,
        fillText: () => undefined,
        strokeText: () => undefined,
        beginPath: () => undefined,
        closePath: () => undefined,
        moveTo: () => undefined,
        lineTo: () => undefined,
        arc: () => undefined,
        fill: () => undefined,
        stroke: () => undefined,
        translate: () => undefined,
        rotate: () => undefined,
        scale: () => undefined,
        setTransform: () => undefined,
        resetTransform: () => undefined,
        data,
    };

    return new Proxy(state, {
        get(target, property) {
            if (property in target) {
                return target[property as string];
            }
            if (property === "then") {
                return undefined;
            }
            return () => undefined;
        },
        set(target, property, value) {
            target[property as string] = value;
            return true;
        },
    }) as unknown as CanvasRenderingContext2D;
}

vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation(function (
    this: HTMLCanvasElement,
    contextId: string,
) {
    if (contextId === "2d") {
        return createFakeCanvasContext(this);
    }
    return null;
} as typeof HTMLCanvasElement.prototype.getContext);

afterEach(() => {
    cleanup();
});

function renderPage(Page: ComponentType) {
    return render(
        <HelmetProvider>
            <MantineProvider>
                <MemoryRouter initialEntries={["/"]}>
                    <Page />
                </MemoryRouter>
            </MantineProvider>
        </HelmetProvider>,
    );
}

type PageCase = [name: string, loader: () => Promise<{ default: ComponentType }>];

const toolPages: PageCase[] = [
    ["AudioCombiner", () => import("../src/pages/tools/AudioCombiner.tsx")],
    ["AudioConverter", () => import("../src/pages/tools/AudioConverter.tsx")],
    ["AudioCutter", () => import("../src/pages/tools/AudioCutter.tsx")],
    ["AudioEnhancer", () => import("../src/pages/tools/AudioEnhancer.tsx")],
    ["AudioExtractor", () => import("../src/pages/tools/AudioExtractor.tsx")],
    ["CameraQR", () => import("../src/pages/tools/CameraQR.tsx")],
    ["GenerateTypes", () => import("../src/pages/tools/GenerateTypes.tsx")],
    ["ImageConvert", () => import("../src/pages/tools/ImageConvert.tsx")],
    ["ImageConvertPDF", () => import("../src/pages/tools/ImageConvertPDF.tsx")],
    ["ImageToText", () => import("../src/pages/tools/ImageToText.tsx")],
    ["CompressImage", () => import("../src/pages/tools/CompressImage.tsx")],
    ["CropImage", () => import("../src/pages/tools/CropImage.tsx")],
    ["WatermarkImage", () => import("../src/pages/tools/WatermarkImage.tsx")],
    ["RemoveImageMetadata", () => import("../src/pages/tools/RemoveImageMetadata.tsx")],
    ["Sketchpad", () => import("../src/pages/tools/Sketchpad.tsx")],
    ["LuckyDraw", () => import("../src/pages/tools/LuckyDraw.tsx")],
    ["PasswordGenerator", () => import("../src/pages/tools/PasswordGenerator.tsx")],
    ["HashChecksum", () => import("../src/pages/tools/HashChecksum.tsx")],
    ["FileEncryptor", () => import("../src/pages/tools/FileEncryptor.tsx")],
    ["TotpVerifier", () => import("../src/pages/tools/TotpVerifier.tsx")],
    ["UnitConverter", () => import("../src/pages/tools/UnitConverter.tsx")],
    ["WordCounter", () => import("../src/pages/tools/WordCounter.tsx")],
    ["FocusTimer", () => import("../src/pages/tools/FocusTimer.tsx")],
    ["PdfConvertImage", () => import("../src/pages/tools/PdfConvertImage.tsx")],
    ["PdfOrganizer", () => import("../src/pages/tools/PdfOrganizer.tsx")],
    ["PdfProtect", () => import("../src/pages/tools/PdfProtect.tsx")],
    ["PercentEncoding", () => import("../src/pages/tools/PercentEncoding.tsx")],
    ["PodcastVideo", () => import("../src/pages/tools/PodcastVideo.tsx")],
    ["QRmaker", () => import("../src/pages/tools/QRmaker.tsx")],
    ["ScanQR", () => import("../src/pages/tools/ScanQR.tsx")],
    ["ScreenRecorder", () => import("../src/pages/tools/ScreenRecorder.tsx")],
    ["SubtitleEditor", () => import("../src/pages/tools/SubtitleEditor.tsx")],
    ["TextConvert", () => import("../src/pages/tools/TextConvert.tsx")],
    ["TextDiff", () => import("../src/pages/tools/TextDiff.tsx")],
    ["VideoEditor", () => import("../src/pages/tools/VideoEditor.tsx")],
    ["VoiceRecorder", () => import("../src/pages/tools/VoiceRecorder.tsx")],
];

for (const [name, loader] of toolPages) {
    test(`${name} page mounts without crashing`, async () => {
        const { default: Page } = await loader();
        const { container } = renderPage(Page);

        assertNonEmpty(container);
    });
}

function assertNonEmpty(container: HTMLElement) {
    if (!(container instanceof HTMLElement) || container.childElementCount === 0) {
        throw new Error("page rendered no DOM");
    }
}
