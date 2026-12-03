import { ActionIcon, Button, CopyButton, Popover, Stack, Text, Tooltip } from "@mantine/core";
import { useDisclosure } from "@mantine/hooks";
import { IconCheck, IconCopy, IconQrcode } from "@tabler/icons-react";
import { useLocation } from "react-router-dom";

import QRPreview from "./QRPreview";

/** Share the current page as a QR code, useful for opening a tool on a phone. */
function ShareQRBtn() {
    const location = useLocation();
    const [opened, { toggle, close }] = useDisclosure(false);

    const pageUrl = `${window.location.origin}${location.pathname}${location.search}${location.hash}`;

    return (
        <Popover
            opened={opened}
            onChange={(value) => !value && close()}
            position="bottom-end"
            shadow="md"
            width={300}
            radius="md"
            trapFocus
        >
            <Popover.Target>
                <Tooltip label="Share this page">
                    <ActionIcon
                        variant="light"
                        aria-label="Share this page as a QR code"
                        onClick={toggle}
                    >
                        <IconQrcode size={18} />
                    </ActionIcon>
                </Tooltip>
            </Popover.Target>

            <Popover.Dropdown p="md">
                <Stack align="center" gap="sm">
                    <Text fz="sm" fw={500}>
                        Scan to open this page
                    </Text>

                    <QRPreview
                        value={pageUrl}
                        fileName="tools-box-page"
                        maxSize={220}
                        showDownloads={false}
                        showCopy={false}
                    />

                    <Text fz="xs" c="dimmed" ta="center" style={{ wordBreak: "break-all" }}>
                        {pageUrl}
                    </Text>

                    <CopyButton value={pageUrl} timeout={2000}>
                        {({ copied, copy }) => (
                            <Button
                                size="compact-sm"
                                variant="light"
                                leftSection={
                                    copied ? <IconCheck size={16} /> : <IconCopy size={16} />
                                }
                                onClick={copy}
                            >
                                {copied ? "Copied" : "Copy link"}
                            </Button>
                        )}
                    </CopyButton>
                </Stack>
            </Popover.Dropdown>
        </Popover>
    );
}

export default ShareQRBtn;
