import {
    Accordion,
    Alert,
    Button,
    Card,
    ColorInput,
    FileInput,
    Grid,
    Group,
    NumberInput,
    PasswordInput,
    SegmentedControl,
    Select,
    SimpleGrid,
    Slider,
    Stack,
    Switch,
    Text,
    Textarea,
    TextInput,
    useMantineTheme,
} from "@mantine/core";
import type {
    QRCodeCornerStyle,
    QRCodeDotStyle,
    QRCodeErrorCorrectionLevel,
} from "@gfazioli/mantine-qr-code";
import { IconAlertCircle, IconPalette, IconPhoto, IconTag } from "@tabler/icons-react";
import { useEffect, useMemo, useState } from "react";

import QRPreview from "../../common/QRPreview";
import {
    defaultQRDesign,
    qrPresets,
    type QRDesign,
    type QRPresetName,
} from "../../../types/qrCode";
import {
    buildQRPayload,
    defaultQRPayloadFields,
    suggestQRFileName,
    type QRContentType,
    type QRPayloadFields,
} from "../../../utils/qrPayload";

const presetLabels: Record<QRPresetName, string> = {
    classic: "Classic",
    rounded: "Rounded",
    dots: "Dots",
    brand: "Brand",
};

const contentTypeData = [
    { value: "text", label: "Text" },
    { value: "wifi", label: "Wi-Fi" },
    { value: "email", label: "Email" },
    { value: "phone", label: "Phone" },
    { value: "vcard", label: "vCard" },
];

const errorCorrectionData = [
    { value: "L", label: "L · recovers 7%" },
    { value: "M", label: "M · recovers 15%" },
    { value: "Q", label: "Q · recovers 25%" },
    { value: "H", label: "H · recovers 30%" },
];

const imageRadiusData = [
    { value: "sm", label: "Small" },
    { value: "md", label: "Medium" },
    { value: "lg", label: "Large" },
    { value: "xl", label: "Circle" },
];

function QRMakingComp() {
    const theme = useMantineTheme();

    const [contentType, setContentType] = useState<QRContentType>("text");
    const [fields, setFields] = useState<QRPayloadFields>(defaultQRPayloadFields);
    const [design, setDesign] = useState<QRDesign>(defaultQRDesign);
    const [fileName, setFileName] = useState<string>("");
    const [logoFile, setLogoFile] = useState<File | null>(null);
    const [logoUrl, setLogoUrl] = useState<string>("");

    useEffect(() => {
        if (!logoFile) {
            setLogoUrl("");

            return;
        }

        const objectUrl = URL.createObjectURL(logoFile);
        setLogoUrl(objectUrl);

        return () => URL.revokeObjectURL(objectUrl);
    }, [logoFile]);

    const payload = useMemo(() => buildQRPayload(contentType, fields), [contentType, fields]);

    const downloadName = useMemo(() => {
        const typed = fileName.trim();

        return typed !== "" ? typed : suggestQRFileName(contentType, fields);
    }, [contentType, fields, fileName]);

    const swatches = useMemo(
        () => Object.values(theme.colors).map((shades) => shades[6]),
        [theme.colors],
    );

    function updateField<K extends keyof QRPayloadFields>(key: K, value: QRPayloadFields[K]) {
        setFields((prev) => ({ ...prev, [key]: value }));
    }

    function updateDesign<K extends keyof QRDesign>(key: K, value: QRDesign[K]) {
        setDesign((prev) => ({ ...prev, [key]: value }));
    }

    function applyPreset(preset: QRPresetName) {
        setDesign((prev) => ({ ...prev, ...qrPresets[preset] }));
    }

    const isPresetActive = (preset: QRPresetName) =>
        design.dotStyle === qrPresets[preset].dotStyle &&
        design.cornerStyle === qrPresets[preset].cornerStyle;

    const renderContentFields = () => {
        switch (contentType) {
            case "wifi":
                return (
                    <Stack gap="sm">
                        <TextInput
                            label="Network name (SSID)"
                            placeholder="My home network"
                            value={fields.wifiSsid}
                            onChange={(event) => updateField("wifiSsid", event.currentTarget.value)}
                        />

                        <PasswordInput
                            label="Password"
                            placeholder="Network password"
                            disabled={fields.wifiEncryption === "nopass"}
                            value={fields.wifiPassword}
                            onChange={(event) =>
                                updateField("wifiPassword", event.currentTarget.value)
                            }
                        />

                        <Select
                            label="Security"
                            data={[
                                { value: "WPA", label: "WPA / WPA2 / WPA3" },
                                { value: "WEP", label: "WEP" },
                                { value: "nopass", label: "None (open network)" },
                            ]}
                            value={fields.wifiEncryption}
                            allowDeselect={false}
                            onChange={(value) =>
                                updateField(
                                    "wifiEncryption",
                                    (value ?? "WPA") as QRPayloadFields["wifiEncryption"],
                                )
                            }
                        />

                        <Switch
                            label="Hidden network"
                            description="Include the H:true flag in the payload"
                            checked={fields.wifiHidden}
                            onChange={(event) =>
                                updateField("wifiHidden", event.currentTarget.checked)
                            }
                        />
                    </Stack>
                );
            case "email":
                return (
                    <Stack gap="sm">
                        <TextInput
                            label="Recipient"
                            placeholder="hello@example.com"
                            value={fields.emailTo}
                            onChange={(event) => updateField("emailTo", event.currentTarget.value)}
                        />

                        <TextInput
                            label="Subject"
                            placeholder="Subject line"
                            value={fields.emailSubject}
                            onChange={(event) =>
                                updateField("emailSubject", event.currentTarget.value)
                            }
                        />

                        <Textarea
                            label="Message"
                            placeholder="Message body"
                            autosize
                            minRows={3}
                            maxRows={6}
                            value={fields.emailBody}
                            onChange={(event) =>
                                updateField("emailBody", event.currentTarget.value)
                            }
                        />
                    </Stack>
                );
            case "phone":
                return (
                    <TextInput
                        label="Phone number"
                        description="Spaces, dashes and brackets are removed from the payload"
                        placeholder="+852 1234 5678"
                        value={fields.phone}
                        onChange={(event) => updateField("phone", event.currentTarget.value)}
                    />
                );
            case "vcard":
                return (
                    <SimpleGrid cols={{ base: 1, sm: 2 }} spacing="sm">
                        <TextInput
                            label="Full name"
                            placeholder="Ada Lovelace"
                            value={fields.vcardName}
                            onChange={(event) =>
                                updateField("vcardName", event.currentTarget.value)
                            }
                        />

                        <TextInput
                            label="Organisation"
                            placeholder="Analytical Engines Ltd"
                            value={fields.vcardOrg}
                            onChange={(event) => updateField("vcardOrg", event.currentTarget.value)}
                        />

                        <TextInput
                            label="Job title"
                            placeholder="Mathematician"
                            value={fields.vcardTitle}
                            onChange={(event) =>
                                updateField("vcardTitle", event.currentTarget.value)
                            }
                        />

                        <TextInput
                            label="Phone"
                            placeholder="+852 1234 5678"
                            value={fields.vcardPhone}
                            onChange={(event) =>
                                updateField("vcardPhone", event.currentTarget.value)
                            }
                        />

                        <TextInput
                            label="Email"
                            placeholder="ada@example.com"
                            value={fields.vcardEmail}
                            onChange={(event) =>
                                updateField("vcardEmail", event.currentTarget.value)
                            }
                        />

                        <TextInput
                            label="Website"
                            placeholder="https://example.com"
                            value={fields.vcardUrl}
                            onChange={(event) => updateField("vcardUrl", event.currentTarget.value)}
                        />
                    </SimpleGrid>
                );
            case "text":
            default:
                return (
                    <Textarea
                        label="Content"
                        description="Any text, link or serialized data"
                        placeholder="https://example.com"
                        autosize
                        minRows={4}
                        maxRows={8}
                        value={fields.text}
                        onChange={(event) => updateField("text", event.currentTarget.value)}
                    />
                );
        }
    };

    return (
        <Grid>
            <Grid.Col span={{ base: 12, md: 6 }}>
                <SegmentedControl
                    fullWidth
                    size="xs"
                    data={contentTypeData}
                    value={contentType}
                    onChange={(value) => setContentType(value as QRContentType)}
                />

                <Stack gap="sm" mt="md">
                    {renderContentFields()}

                    <TextInput
                        leftSection={<IconTag size={18} />}
                        label="File name"
                        description="Used when downloading, the extension is added automatically"
                        placeholder={suggestQRFileName(contentType, fields)}
                        value={fileName}
                        onChange={(event) => setFileName(event.currentTarget.value)}
                    />
                </Stack>

                <Accordion variant="separated" multiple defaultValue={["design"]} mt="md">
                    <Accordion.Item value="design">
                        <Accordion.Control icon={<IconPalette size={18} />}>
                            Design
                        </Accordion.Control>

                        <Accordion.Panel>
                            <Group gap="xs">
                                {(Object.keys(qrPresets) as QRPresetName[]).map((preset) => (
                                    <Button
                                        key={preset}
                                        size="compact-sm"
                                        variant={isPresetActive(preset) ? "filled" : "light"}
                                        onClick={() => applyPreset(preset)}
                                    >
                                        {presetLabels[preset]}
                                    </Button>
                                ))}
                            </Group>

                            <SimpleGrid cols={{ base: 1, sm: 2 }} spacing="sm" mt="md">
                                <Stack gap={4}>
                                    <Text fz="sm" fw={500}>
                                        Dot style
                                    </Text>

                                    <SegmentedControl
                                        fullWidth
                                        size="xs"
                                        data={[
                                            { value: "square", label: "Square" },
                                            { value: "rounded", label: "Rounded" },
                                            { value: "dots", label: "Dots" },
                                        ]}
                                        value={design.dotStyle}
                                        onChange={(value) =>
                                            updateDesign("dotStyle", value as QRCodeDotStyle)
                                        }
                                    />
                                </Stack>

                                <Stack gap={4}>
                                    <Text fz="sm" fw={500}>
                                        Corner style
                                    </Text>

                                    <SegmentedControl
                                        fullWidth
                                        size="xs"
                                        data={[
                                            { value: "square", label: "Square" },
                                            { value: "rounded", label: "Rounded" },
                                            { value: "dots", label: "Dots" },
                                        ]}
                                        value={design.cornerStyle}
                                        onChange={(value) =>
                                            updateDesign("cornerStyle", value as QRCodeCornerStyle)
                                        }
                                    />
                                </Stack>
                            </SimpleGrid>

                            <SimpleGrid cols={{ base: 1, sm: 2 }} spacing="sm" mt="md">
                                <ColorInput
                                    label="Foreground"
                                    description="Module color"
                                    format="hex"
                                    swatches={swatches}
                                    value={design.color}
                                    onChange={(value) => updateDesign("color", value)}
                                />

                                <ColorInput
                                    label="Background"
                                    description="Background color"
                                    format="hex"
                                    swatches={swatches}
                                    value={design.background}
                                    disabled={design.transparentBackground}
                                    onChange={(value) => updateDesign("background", value)}
                                />
                            </SimpleGrid>

                            <Switch
                                mt="sm"
                                label="Transparent background"
                                description="PNG, WebP and SVG keep the transparency"
                                checked={design.transparentBackground}
                                onChange={(event) =>
                                    updateDesign(
                                        "transparentBackground",
                                        event.currentTarget.checked,
                                    )
                                }
                            />

                            <SimpleGrid cols={{ base: 1, sm: 2 }} spacing="sm" mt="md">
                                <Select
                                    label="Error correction"
                                    description="How much damage the code survives"
                                    data={errorCorrectionData}
                                    value={design.errorCorrectionLevel}
                                    allowDeselect={false}
                                    onChange={(value) =>
                                        updateDesign(
                                            "errorCorrectionLevel",
                                            (value ?? "M") as QRCodeErrorCorrectionLevel,
                                        )
                                    }
                                />

                                <NumberInput
                                    label="Quiet zone"
                                    description="Empty modules around the code"
                                    min={0}
                                    max={4}
                                    step={1}
                                    allowDecimal={false}
                                    clampBehavior="strict"
                                    value={design.quietZone}
                                    onChange={(value) =>
                                        updateDesign(
                                            "quietZone",
                                            typeof value === "number" ? value : 0,
                                        )
                                    }
                                />
                            </SimpleGrid>
                        </Accordion.Panel>
                    </Accordion.Item>

                    <Accordion.Item value="logo">
                        <Accordion.Control icon={<IconPhoto size={18} />}>
                            Center logo
                        </Accordion.Control>

                        <Accordion.Panel>
                            <FileInput
                                clearable
                                accept="image/png,image/jpeg,image/webp,image/svg+xml"
                                label="Image"
                                placeholder="Upload an image"
                                description="Kept in your browser, never uploaded anywhere"
                                leftSection={<IconPhoto size={18} />}
                                value={logoFile}
                                onChange={setLogoFile}
                            />

                            <Stack gap="sm" mt="md">
                                <div>
                                    <Text fz="sm" fw={500}>
                                        Image size
                                    </Text>
                                    <Slider
                                        min={0.1}
                                        max={0.4}
                                        step={0.05}
                                        label={(value) => `${Math.round(value * 100)}%`}
                                        disabled={logoUrl === ""}
                                        value={design.imageSize}
                                        onChange={(value) => updateDesign("imageSize", value)}
                                    />
                                </div>

                                <div>
                                    <Text fz="sm" fw={500}>
                                        Image padding
                                    </Text>
                                    <Slider
                                        min={0}
                                        max={4}
                                        step={1}
                                        disabled={logoUrl === ""}
                                        value={design.imagePadding}
                                        onChange={(value) => updateDesign("imagePadding", value)}
                                    />
                                </div>

                                <SimpleGrid cols={{ base: 1, sm: 2 }} spacing="sm">
                                    <Select
                                        label="Image radius"
                                        data={imageRadiusData}
                                        value={design.imageRadius}
                                        allowDeselect={false}
                                        disabled={logoUrl === ""}
                                        onChange={(value) =>
                                            updateDesign("imageRadius", value ?? "md")
                                        }
                                    />

                                    <Switch
                                        mt={24}
                                        label="Clear modules behind the image"
                                        checked={design.imageExcavate}
                                        disabled={logoUrl === ""}
                                        onChange={(event) =>
                                            updateDesign(
                                                "imageExcavate",
                                                event.currentTarget.checked,
                                            )
                                        }
                                    />
                                </SimpleGrid>

                                {logoUrl !== "" && design.errorCorrectionLevel !== "H" && (
                                    <Alert
                                        color="orange"
                                        variant="light"
                                        icon={<IconAlertCircle size={18} />}
                                        p="xs"
                                    >
                                        <Text fz="xs">
                                            Set the error correction to H when using a logo, the
                                            image hides modules.
                                        </Text>
                                    </Alert>
                                )}
                            </Stack>
                        </Accordion.Panel>
                    </Accordion.Item>
                </Accordion>
            </Grid.Col>

            <Grid.Col span={{ base: 12, md: 6 }}>
                <Card shadow="sm" padding="lg" radius="md" withBorder>
                    <QRPreview
                        value={payload}
                        design={{ ...design, image: logoUrl }}
                        fileName={downloadName}
                        maxSize={340}
                    />

                    {/* <Group justify="center" mt="md" gap="xs">
                        <Text fz="xs" c="dimmed">
                            {payload.length} characters encoded
                        </Text>

                        <Text fz="xs" c="dimmed">
                            · {downloadName}
                        </Text>
                    </Group> */}
                </Card>
            </Grid.Col>
        </Grid>
    );
}

export default QRMakingComp;
