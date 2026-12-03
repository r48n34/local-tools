import { Group, Text, rem } from "@mantine/core";
import { Dropzone, type FileRejection } from "@mantine/dropzone";
import { IconFileSpreadsheet, IconUpload, IconX } from "@tabler/icons-react";
import toast from "react-hot-toast";

const MAX_FILE_SIZE = 20 * 1024 ** 2;

type LuckyDrawDropZoneProps = {
    onPick: (file: File) => void;
    disabled?: boolean;
    loading?: boolean;
};

function handleReject(rejections: FileRejection[]) {
    const code = rejections[0]?.errors[0]?.code;
    if (code === "file-too-large") {
        toast.error("Choose a workbook that is 20 MB or smaller.");
        return;
    }
    if (code === "file-invalid-type") {
        toast.error("Only .xlsx workbooks are supported.");
        return;
    }
    if (code === "too-many-files") {
        toast.error("Choose one workbook at a time.");
        return;
    }
    toast.error("Some files were rejected. Choose one .xlsx workbook up to 20 MB.");
}

function LuckyDrawDropZone({ onPick, disabled, loading }: LuckyDrawDropZoneProps) {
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
            accept={{
                "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": [".xlsx"],
            }}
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
                    <IconFileSpreadsheet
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
                        Drag a workbook here or click to select a file
                    </Text>
                    <Text size="md" c="dimmed" inline mt={7}>
                        One .xlsx workbook, up to 20 MB
                    </Text>
                    <Text size="sm" c="dimmed" inline mt={12}>
                        Names stay in this browser
                    </Text>
                </div>
            </Group>
        </Dropzone>
    );
}

export default LuckyDrawDropZone;
