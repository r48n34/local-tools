/**
 * Builders for the payloads a QR code can carry.
 *
 * Everything here is pure so it can be unit tested without a DOM, and so each
 * content type can be validated by simply reading the produced string.
 */

export type QRContentType = "text" | "wifi" | "email" | "phone" | "vcard";

export type QRWifiEncryption = "WPA" | "WEP" | "nopass";

/** Payload families a scanned code can belong to. */
export type QRPayloadKind = "url" | "wifi" | "vcard" | "email" | "phone" | "sms" | "geo" | "text";

export type QRPayloadInfo = {
    kind: QRPayloadKind;
    /** Short human readable label for badges. */
    label: string;
    /** Safe link target, only set for plain http(s) URLs. */
    href: string | null;
};

export type QRPayloadFields = {
    text: string;
    wifiSsid: string;
    wifiPassword: string;
    wifiEncryption: QRWifiEncryption;
    wifiHidden: boolean;
    emailTo: string;
    emailSubject: string;
    emailBody: string;
    phone: string;
    vcardName: string;
    vcardOrg: string;
    vcardTitle: string;
    vcardPhone: string;
    vcardEmail: string;
    vcardUrl: string;
};

export const defaultQRPayloadFields: QRPayloadFields = {
    text: "https://github.com/r48n34/local-tools",
    wifiSsid: "",
    wifiPassword: "",
    wifiEncryption: "WPA",
    wifiHidden: false,
    emailTo: "",
    emailSubject: "",
    emailBody: "",
    phone: "",
    vcardName: "",
    vcardOrg: "",
    vcardTitle: "",
    vcardPhone: "",
    vcardEmail: "",
    vcardUrl: "",
};

/** The Wi-Fi payload uses `;`, `,`, `:` and `\` as separators, so they must be escaped. */
export function escapeWifiValue(value: string): string {
    return value.replace(/([\\;,:"])/g, "\\$1");
}

/** vCard values must not contain raw line breaks or unescaped separators. */
function escapeVcardValue(value: string): string {
    return value
        .replace(/\r?\n/g, " ")
        .replace(/([\\;,])/g, "\\$1")
        .trim();
}

export function buildWifiPayload(
    ssid: string,
    password: string,
    encryption: QRWifiEncryption = "WPA",
    hidden = false,
): string {
    const parts = [`T:${encryption}`, `S:${escapeWifiValue(ssid.trim())}`];

    if (encryption !== "nopass" && password !== "") {
        parts.push(`P:${escapeWifiValue(password)}`);
    }

    if (hidden) {
        parts.push("H:true");
    }

    return `WIFI:${parts.join(";")};;`;
}

export function buildEmailPayload(to: string, subject: string, body: string): string {
    const recipient = to.trim();

    if (recipient === "") {
        return "";
    }

    const query: string[] = [];

    if (subject.trim() !== "") {
        query.push(`subject=${encodeURIComponent(subject.trim())}`);
    }

    if (body.trim() !== "") {
        query.push(`body=${encodeURIComponent(body.trim())}`);
    }

    return query.length > 0 ? `mailto:${recipient}?${query.join("&")}` : `mailto:${recipient}`;
}

export function buildPhonePayload(phone: string): string {
    const cleaned = phone.trim().replace(/[^\d+*#]/g, "");

    return cleaned === "" ? "" : `tel:${cleaned}`;
}

export function buildVcardPayload(fields: QRPayloadFields): string {
    const lines = ["BEGIN:VCARD", "VERSION:3.0"];

    const addLine = (prefix: string, value: string) => {
        const escaped = escapeVcardValue(value);

        if (escaped !== "") {
            lines.push(`${prefix}${escaped}`);
        }
    };

    addLine("FN:", fields.vcardName);
    addLine("ORG:", fields.vcardOrg);
    addLine("TITLE:", fields.vcardTitle);
    addLine("TEL;TYPE=CELL:", fields.vcardPhone);
    addLine("EMAIL:", fields.vcardEmail);
    addLine("URL:", fields.vcardUrl);

    lines.push("END:VCARD");

    return lines.join("\n");
}

export function buildQRPayload(type: QRContentType, fields: QRPayloadFields): string {
    switch (type) {
        case "wifi":
            return fields.wifiSsid.trim() === ""
                ? ""
                : buildWifiPayload(
                      fields.wifiSsid,
                      fields.wifiPassword,
                      fields.wifiEncryption,
                      fields.wifiHidden,
                  );
        case "email":
            return buildEmailPayload(fields.emailTo, fields.emailSubject, fields.emailBody);
        case "phone":
            return buildPhonePayload(fields.phone);
        case "vcard":
            return buildVcardPayload(fields);
        case "text":
        default:
            return fields.text;
    }
}

/**
 * Identifies what a scanned payload is, so the scanner can label it and only
 * turn real http(s) URLs into links.
 */
export function describeQrPayload(data: string): QRPayloadInfo {
    const value = data.trim();
    const lower = value.toLowerCase();

    if (lower.startsWith("http://") || lower.startsWith("https://")) {
        try {
            const url = new URL(value);

            if (url.protocol === "http:" || url.protocol === "https:") {
                return { kind: "url", label: "Link", href: value };
            }
        } catch {
            // Fall through: it only looks like a URL.
        }
    }

    if (lower.startsWith("wifi:")) {
        return { kind: "wifi", label: "Wi-Fi", href: null };
    }

    if (lower.startsWith("begin:vcard")) {
        return { kind: "vcard", label: "Contact", href: null };
    }

    if (lower.startsWith("mailto:")) {
        return { kind: "email", label: "Email", href: null };
    }

    if (lower.startsWith("tel:")) {
        return { kind: "phone", label: "Phone", href: null };
    }

    if (lower.startsWith("sms:") || lower.startsWith("smsto:")) {
        return { kind: "sms", label: "SMS", href: null };
    }

    if (lower.startsWith("geo:")) {
        return { kind: "geo", label: "Location", href: null };
    }

    return { kind: "text", label: "Text", href: null };
}

/** Suggested download name for each content type. */
export function suggestQRFileName(type: QRContentType, fields: QRPayloadFields): string {
    const slug = (value: string) =>
        value
            .trim()
            .toLowerCase()
            .replace(/^https?:\/\//, "")
            .replace(/[^a-z0-9]+/g, "-")
            .replace(/^-+|-+$/g, "")
            .slice(0, 40);

    switch (type) {
        case "wifi":
            return slug(fields.wifiSsid) !== "" ? `wifi-${slug(fields.wifiSsid)}` : "wifi-qr";
        case "email":
            return slug(fields.emailTo) !== "" ? `email-${slug(fields.emailTo)}` : "email-qr";
        case "phone":
            return slug(fields.phone) !== "" ? `phone-${slug(fields.phone)}` : "phone-qr";
        case "vcard":
            return slug(fields.vcardName) !== "" ? `vcard-${slug(fields.vcardName)}` : "vcard-qr";
        case "text":
        default:
            return slug(fields.text) !== "" ? slug(fields.text) : "text-qr";
    }
}
