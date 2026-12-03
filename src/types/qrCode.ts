import type {
    QRCodeCornerStyle,
    QRCodeDotStyle,
    QRCodeErrorCorrectionLevel,
} from "@gfazioli/mantine-qr-code";

/**
 * Visual configuration shared by every QR code rendered in the app.
 * It maps 1:1 to the props of `@gfazioli/mantine-qr-code`'s `<QRCode />`.
 */
export type QRDesign = {
    dotStyle: QRCodeDotStyle;
    cornerStyle: QRCodeCornerStyle;
    color: string;
    background: string;
    transparentBackground: boolean;
    errorCorrectionLevel: QRCodeErrorCorrectionLevel;
    quietZone: number;
    /** Object URL or remote URL of the logo drawn at the centre of the code */
    image?: string;
    imageSize: number;
    imagePadding: number;
    imageRadius: string;
    imageExcavate: boolean;
};

export const defaultQRDesign: QRDesign = {
    dotStyle: "square",
    cornerStyle: "square",
    color: "#000000",
    background: "#FFFFFF",
    transparentBackground: false,
    errorCorrectionLevel: "M",
    quietZone: 1,
    imageSize: 0.2,
    imagePadding: 1,
    imageRadius: "md",
    imageExcavate: true,
};

/** Ready to use looks offered in the QR maker. */
export type QRPresetName = "classic" | "rounded" | "dots" | "brand";

export const qrPresets: Record<QRPresetName, Pick<QRDesign, "dotStyle" | "cornerStyle">> = {
    classic: { dotStyle: "square", cornerStyle: "square" },
    rounded: { dotStyle: "rounded", cornerStyle: "rounded" },
    dots: { dotStyle: "dots", cornerStyle: "dots" },
    brand: { dotStyle: "rounded", cornerStyle: "dots" },
};
