import "@testing-library/jest-dom/vitest";
import { vi } from "vitest";

// ---------------------------------------------------------------------------
// jsdom polyfills for browser APIs that Mantine (and some tools) rely on.
// Keep these minimal: they only make components renderable in tests.
// ---------------------------------------------------------------------------

if (typeof window !== "undefined" && !window.matchMedia) {
    Object.defineProperty(window, "matchMedia", {
        writable: true,
        value: (query: string) => ({
            matches: false,
            media: query,
            onchange: null,
            addListener: vi.fn(),
            removeListener: vi.fn(),
            addEventListener: vi.fn(),
            removeEventListener: vi.fn(),
            dispatchEvent: vi.fn(),
        }),
    });
}

class ResizeObserverMock implements ResizeObserver {
    observe(): void {}
    unobserve(): void {}
    disconnect(): void {}
}

class IntersectionObserverMock implements IntersectionObserver {
    readonly root = null;
    readonly rootMargin = "";
    readonly thresholds: ReadonlyArray<number> = [];
    observe(): void {}
    unobserve(): void {}
    disconnect(): void {}
    takeRecords(): IntersectionObserverEntry[] {
        return [];
    }
}

if (typeof globalThis.ResizeObserver === "undefined") {
    globalThis.ResizeObserver = ResizeObserverMock as unknown as typeof ResizeObserver;
}

if (typeof globalThis.IntersectionObserver === "undefined") {
    globalThis.IntersectionObserver =
        IntersectionObserverMock as unknown as typeof IntersectionObserver;
}

if (typeof URL.createObjectURL === "undefined") {
    const objectUrls = new Map<string, Blob>();
    let objectUrlCounter = 0;

    Object.defineProperty(URL, "createObjectURL", {
        writable: true,
        value: (blob: Blob) => {
            objectUrlCounter += 1;
            const url = `blob:vitest-object-url-${objectUrlCounter}`;
            objectUrls.set(url, blob);
            return url;
        },
    });

    Object.defineProperty(URL, "revokeObjectURL", {
        writable: true,
        value: (url: string) => {
            objectUrls.delete(url);
        },
    });
}

// jsdom does not implement the CSS Font Loading API, which Mantine's Textarea
// autosize hook listens to. A no-op FontFaceSet keeps those components usable.
if (typeof document !== "undefined" && !document.fonts) {
    Object.defineProperty(document, "fonts", {
        configurable: true,
        value: {
            addEventListener: () => undefined,
            removeEventListener: () => undefined,
            ready: Promise.resolve(),
        },
    });
}
