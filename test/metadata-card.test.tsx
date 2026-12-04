import { MantineProvider } from "@mantine/core";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, test } from "vitest";

import MetadataFileCard from "../src/components/tools/ImageMetadata/MetadataFileCard";
import type { ImageMetadataReport, MetadataItem } from "../src/types/imageMetadata";

afterEach(() => {
    cleanup();
});

function makeReport(patch: Partial<ImageMetadataReport> = {}): ImageMetadataReport {
    return {
        format: "jpeg",
        width: 4032,
        height: 3024,
        fields: [
            { group: "camera", label: "Camera make", value: "Canon" },
            { group: "dates", label: "Original date", value: "2024:11:18 17:42:05" },
            {
                group: "location",
                label: "GPS coordinates",
                value: "22.301500, 114.166667",
            },
            { group: "software", label: "Software", value: "Adobe Lightroom 13.2" },
        ],
        hasExif: true,
        hasXmp: false,
        hasGps: true,
        hasIcc: true,
        hasText: false,
        hasComment: false,
        hasIptc: false,
        animated: false,
        truncated: false,
        byteLength: 39_329,
        ...patch,
    };
}

function renderCard(item: MetadataItem, previewUrl?: string) {
    return render(
        <MantineProvider>
            <MetadataFileCard
                item={item}
                previewUrl={previewUrl}
                onClean={() => undefined}
                onRemove={() => undefined}
            />
        </MantineProvider>,
    );
}

function photo(name = "beach-sunset.jpg"): File {
    return new File([new Uint8Array(39_329)], name, { type: "image/jpeg" });
}

describe("MetadataFileCard", () => {
    test("summarizes exposed metadata and offers cleaning", () => {
        renderCard({
            id: "1",
            file: photo(),
            status: "ready",
            report: makeReport(),
        });

        expect(screen.getByText("Exposed")).toBeDefined();
        expect(screen.getByText("Location")).toBeDefined();
        expect(screen.getByText("Camera")).toBeDefined();
        expect(screen.getByText("Dates")).toBeDefined();
        expect(screen.getByText("Blocks found: EXIF · GPS · ICC")).toBeDefined();
        expect(screen.getByRole("button", { name: "Clean metadata" })).toBeDefined();
    });

    test("marks an image without metadata as safe and hides the cleaner", () => {
        renderCard({
            id: "2",
            file: photo("profile.png"),
            status: "ready",
            report: makeReport({
                format: "png",
                fields: [],
                hasExif: false,
                hasGps: false,
                hasIcc: false,
            }),
        });

        expect(screen.getByText("Safe")).toBeDefined();
        expect(screen.queryByRole("button", { name: "Clean metadata" })).toBeNull();
        expect(screen.getByText(/Already safe to share/)).toBeDefined();
    });

    test("shows the clean download once metadata was removed", () => {
        renderCard({
            id: "3",
            file: photo(),
            status: "cleaned",
            report: makeReport(),
            stripped: {
                blob: new Blob(["clean"], { type: "image/jpeg" }),
                fileName: "beach-sunset-clean.jpeg",
                format: "jpeg",
                width: 4032,
                height: 3024,
                size: 900,
                sourceSize: 39_329,
            },
        });

        expect(screen.getByText("Cleaned")).toBeDefined();
        expect(screen.getByText("Metadata removed")).toBeDefined();
        expect(screen.getByRole("button", { name: "Download clean image" })).toBeDefined();
        expect(screen.queryByRole("button", { name: "Clean metadata" })).toBeNull();
    });

    test("shows a checking state while the report is being read", () => {
        renderCard({
            id: "4",
            file: photo(),
            status: "analyzing",
        });

        expect(screen.getByText("Checking")).toBeDefined();
        expect(screen.getByText("Reading metadata…")).toBeDefined();
    });
});
