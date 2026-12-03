import assert from "node:assert/strict";
import { test } from "vitest";

import {
    buildEmailPayload,
    buildPhonePayload,
    buildQRPayload,
    buildVcardPayload,
    buildWifiPayload,
    defaultQRPayloadFields,
    describeQrPayload,
    escapeWifiValue,
    suggestQRFileName,
    type QRPayloadFields,
} from "../src/utils/qrPayload.ts";

function fields(overrides: Partial<QRPayloadFields> = {}): QRPayloadFields {
    return { ...defaultQRPayloadFields, ...overrides };
}

test("escapeWifiValue escapes the WIFI payload separators", () => {
    assert.equal(escapeWifiValue("my;net,work"), "my\\;net\\,work");
    assert.equal(escapeWifiValue('back\\slash"quote:colon'), 'back\\\\slash\\"quote\\:colon');
    assert.equal(escapeWifiValue("plain ssid"), "plain ssid");
});

test("buildWifiPayload builds a WPA payload with the password", () => {
    assert.equal(
        buildWifiPayload("Home Net", "p@ss;word", "WPA"),
        "WIFI:T:WPA;S:Home Net;P:p@ss\\;word;;",
    );
});

test("buildWifiPayload omits the password for open networks", () => {
    assert.equal(buildWifiPayload("Cafe", "ignored", "nopass"), "WIFI:T:nopass;S:Cafe;;");
});

test("buildWifiPayload flags hidden networks", () => {
    assert.equal(
        buildWifiPayload("Office", "secret", "WPA", true),
        "WIFI:T:WPA;S:Office;P:secret;H:true;;",
    );
});

test("buildEmailPayload encodes the subject and the body", () => {
    assert.equal(
        buildEmailPayload("hello@example.com", "Hi there", "Line 1\nLine 2"),
        "mailto:hello@example.com?subject=Hi%20there&body=Line%201%0ALine%202",
    );
});

test("buildEmailPayload returns an empty string without a recipient", () => {
    assert.equal(buildEmailPayload("   ", "Subject", "Body"), "");
});

test("buildPhonePayload strips formatting and keeps the dial characters", () => {
    assert.equal(buildPhonePayload("+852 1234-5678"), "tel:+85212345678");
    assert.equal(buildPhonePayload("  "), "");
});

test("buildVcardPayload writes only the filled fields", () => {
    const payload = buildVcardPayload(
        fields({
            vcardName: "Ada Lovelace",
            vcardOrg: "Analytical Engines",
            vcardPhone: "+852 1234 5678",
            vcardEmail: "ada@example.com",
        }),
    );

    assert.equal(
        payload,
        [
            "BEGIN:VCARD",
            "VERSION:3.0",
            "FN:Ada Lovelace",
            "ORG:Analytical Engines",
            "TEL;TYPE=CELL:+852 1234 5678",
            "EMAIL:ada@example.com",
            "END:VCARD",
        ].join("\n"),
    );
});

test("buildVcardPayload escapes separators and new lines", () => {
    const payload = buildVcardPayload(fields({ vcardName: "Doe, John; Jr", vcardOrg: "A\nB" }));

    assert.match(payload, /^FN:Doe\\, John\\; Jr$/m);
    assert.match(payload, /^ORG:A B$/m);
});

test("buildQRPayload switches on the content type", () => {
    const values = fields({
        text: "https://example.com",
        wifiSsid: "Net",
        wifiPassword: "pw",
        emailTo: "a@b.c",
        phone: "+1 555 0100",
        vcardName: "Ada",
    });

    assert.equal(buildQRPayload("text", values), "https://example.com");
    assert.equal(buildQRPayload("wifi", values), "WIFI:T:WPA;S:Net;P:pw;;");
    assert.equal(buildQRPayload("email", values), "mailto:a@b.c");
    assert.equal(buildQRPayload("phone", values), "tel:+15550100");
    assert.match(buildQRPayload("vcard", values), /^BEGIN:VCARD\nVERSION:3.0\nFN:Ada\nEND:VCARD$/);
});

test("an empty Wi-Fi SSID produces no payload", () => {
    assert.equal(buildQRPayload("wifi", fields()), "");
});

test("suggestQRFileName derives a readable file name from the content", () => {
    assert.equal(
        suggestQRFileName("text", fields({ text: "https://github.com/r48n34/local-tools" })),
        "github-com-r48n34-local-tools",
    );
    assert.equal(suggestQRFileName("wifi", fields({ wifiSsid: "Home 5G" })), "wifi-home-5g");
    assert.equal(
        suggestQRFileName("vcard", fields({ vcardName: "Ada Lovelace" })),
        "vcard-ada-lovelace",
    );
    assert.equal(suggestQRFileName("phone", fields()), "phone-qr");
});

test("describeQrPayload labels http and https links", () => {
    assert.deepEqual(describeQrPayload("https://example.com/path?q=1"), {
        kind: "url",
        label: "Link",
        href: "https://example.com/path?q=1",
    });
    assert.equal(describeQrPayload("  http://example.com  ").kind, "url");
});

test("describeQrPayload only links safe http(s) URLs", () => {
    assert.equal(describeQrPayload("javascript:alert(1)").kind, "text");
    assert.equal(describeQrPayload("https://").kind, "text");
    assert.equal(describeQrPayload("file:///etc/passwd").kind, "text");
    assert.equal(describeQrPayload("www.example.com").href, null);
});

test("describeQrPayload recognises the common payload families", () => {
    assert.equal(describeQrPayload("WIFI:T:WPA;S:Net;P:pw;;").label, "Wi-Fi");
    assert.equal(describeQrPayload("BEGIN:VCARD\nVERSION:3.0\nEND:VCARD").label, "Contact");
    assert.equal(describeQrPayload("mailto:a@b.c").label, "Email");
    assert.equal(describeQrPayload("tel:+15550100").label, "Phone");
    assert.equal(describeQrPayload("sms:+15550100").label, "SMS");
    assert.equal(describeQrPayload("SMSTO:+15550100:Hi").kind, "sms");
    assert.equal(describeQrPayload("geo:22.28,114.16").label, "Location");
});

test("describeQrPayload falls back to plain text", () => {
    assert.deepEqual(describeQrPayload("just some text"), {
        kind: "text",
        label: "Text",
        href: null,
    });
    assert.equal(describeQrPayload("").kind, "text");
});
