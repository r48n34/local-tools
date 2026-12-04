import { Group, Text } from "@mantine/core";
import { Dropzone, type FileRejection, type FileWithPath } from "@mantine/dropzone";
import { IconUpload, IconVideo, IconX } from "@tabler/icons-react";
import type { ReactNode } from "react";
import toast from "react-hot-toast";
import { formatFileSize } from "../../../utils/audioExtractorUtils";
import { MAX_MEDIA_FILE_SIZE } from "../../../utils/mediaFiles";

interface MediaDropZoneProps {
    onFiles: (files: FileWithPath[]) => void;
    accept?: string[];
    maxFiles?: number;
    disabled?: boolean;
    title?: string;
    subtitle?: string;
    icon?: ReactNode;
}

const DEFAULT_ACCEPT = ["video/*"];

function rejectionMessage(rejections: FileRejection[]) {
    const error = rejections[0]?.errors?.[0];
    if (error?.code === "file-too-large") {
        return "Choose a video file under 2 GB.";
    }
    if (error?.code === "file-invalid-type") {
        return "Use a video file such as MP4, WebM, MOV, or MKV.";
    }
    if (error?.code === "too-many-files") {
        return "Only one video can be processed at a time.";
    }
    return error?.message ?? "Some files were rejected. Use a video file.";
}

function MediaDropZone({
    onFiles,
    accept = DEFAULT_ACCEPT,
    maxFiles,
    disabled,
    title = "Drag a video here or click to choose a file",
    subtitle,
    icon,
}: MediaDropZoneProps) {
    return (
        <Dropzone
            onDrop={(files) => {
                onFiles(files);
                toast.success(`Added ${files.length} file${files.length === 1 ? "" : "s"}`);
            }}
            onReject={(rejections: FileRejection[]) => {
                toast.error(rejectionMessage(rejections));
            }}
            maxSize={MAX_MEDIA_FILE_SIZE}
            maxFiles={maxFiles}
            accept={accept}
            disabled={disabled}
            loading={disabled}
        >
            <Group justify="center" gap="xl" mih={200} style={{ pointerEvents: "none" }}>
                <Dropzone.Accept>
                    <IconUpload size={48} color="var(--mantine-color-blue-6)" stroke={1.5} />
                </Dropzone.Accept>
                <Dropzone.Reject>
                    <IconX size={48} color="var(--mantine-color-red-6)" stroke={1.5} />
                </Dropzone.Reject>
                <Dropzone.Idle>
                    {icon ?? (
                        <IconVideo size={48} color="var(--mantine-color-dimmed)" stroke={1.5} />
                    )}
                </Dropzone.Idle>

                <div>
                    <Text size="xl" inline>
                        {title}
                    </Text>
                    <Text size="md" c="dimmed" inline mt={7}>
                        {subtitle ?? "MP4, WebM, MOV, and MKV are supported"}
                    </Text>
                    <Text size="sm" c="dimmed" inline mt={12}>
                        Up to {formatFileSize(MAX_MEDIA_FILE_SIZE)} · processed in your browser
                    </Text>
                </div>
            </Group>
        </Dropzone>
    );
}

export default MediaDropZone;
