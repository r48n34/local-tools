import { Group, Text, rem } from "@mantine/core";
import { Dropzone, type FileRejection } from "@mantine/dropzone";
import { IconFileTypePdf, IconUpload, IconX } from "@tabler/icons-react";
import toast from "react-hot-toast";

const MAX_FILE_SIZE = 100 * 1024 ** 2;

type PdfDropZoneProps = {
    onPick: (file: File) => void;
    disabled?: boolean;
    loading?: boolean;
};

function handleReject(rejections: FileRejection[]) {
    const code = rejections[0]?.errors[0]?.code;
    if (code === "file-too-large") {
        toast.error("Choose a PDF that is 100 MB or smaller.");
        return;
    }
    if (code === "file-invalid-type") {
        toast.error("Only PDF files can be protected.");
        return;
    }
    if (code === "too-many-files") {
        toast.error("Choose one PDF at a time.");
        return;
    }
    toast.error("Some files were rejected. Choose one PDF up to 100 MB.");
}

function PdfDropZone({ onPick, disabled, loading }: PdfDropZoneProps) {
    return (
        <Dropzone
            onDrop={(files) => {
                const file = files[0];
                if (file) {
                    onPick(file);
                }
            }}
            onReject={handleReject}
            maxSize={MAX_FILE_SIZE}
            maxFiles={1}
            multiple={false}
            accept={{ "application/pdf": [".pdf"] }}
            disabled={disabled}
            loading={loading}
        >
            <Group justify="center" gap="xl" mih={220} style={{ pointerEvents: "none" }}>
                <Dropzone.Accept>
                    <IconUpload
                        style={{
                            width: rem(52),
                            height: rem(52),
                            color: "var(--mantine-color-blue-6)",
                        }}
                        stroke={1.5}
                    />
                </Dropzone.Accept>
                <Dropzone.Reject>
                    <IconX
                        style={{
                            width: rem(52),
                            height: rem(52),
                            color: "var(--mantine-color-red-6)",
                        }}
                        stroke={1.5}
                    />
                </Dropzone.Reject>
                <Dropzone.Idle>
                    <IconFileTypePdf
                        style={{
                            width: rem(52),
                            height: rem(52),
                            color: "var(--mantine-color-dimmed)",
                        }}
                        stroke={1.5}
                    />
                </Dropzone.Idle>

                <div>
                    <Text size="xl" inline>
                        Drag a PDF here or click to select a file
                    </Text>
                    <Text size="md" c="dimmed" inline mt={7}>
                        One PDF only, up to 100 MB
                    </Text>
                    <Text size="sm" c="dimmed" inline mt={12}>
                        The password never leaves this browser
                    </Text>
                </div>
            </Group>
        </Dropzone>
    );
}

export default PdfDropZone;
