import { Group, Text, rem } from "@mantine/core";
import { Dropzone, FileRejection, FileWithPath } from "@mantine/dropzone";
import { IconFileMusic, IconUpload, IconX } from "@tabler/icons-react";
import toast from "react-hot-toast";

const MAX_FILE_SIZE = 2 * 1024 ** 3 - 1;

type DropZoneCompProps = {
    setFilesCb: (files: FileWithPath[]) => void;
    acceptedTypesList: string[];
    disabled?: boolean;
};

function DropZoneComp({ setFilesCb, acceptedTypesList, disabled, ...props }: DropZoneCompProps) {
    return (
        <Dropzone
            onDrop={(files) => {
                setFilesCb(files);
                toast.success(`Added ${files.length} file${files.length === 1 ? "" : "s"}`);
            }}
            onReject={(rejections: FileRejection[]) => {
                const error = rejections[0]?.errors?.[0];
                if (error?.code === "file-too-large") {
                    toast.error("Choose a video or audio file under 2 GB.");
                    return;
                }
                toast.error(
                    error?.message ?? "Some files were rejected. Use a video or audio file.",
                );
            }}
            maxSize={MAX_FILE_SIZE}
            accept={acceptedTypesList}
            disabled={disabled}
            loading={disabled}
            {...props}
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
                    <IconFileMusic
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
                        Drag videos or audio files here or click to select files
                    </Text>
                    <Text size="md" c="dimmed" inline mt={7}>
                        Accepted: mp4, mov, webm, mkv, mp3, wav, ogg, flac
                    </Text>
                    <Text size="sm" c="dimmed" inline mt={12}>
                        Attach as many files as you like, up to 2 GB each
                    </Text>
                </div>
            </Group>
        </Dropzone>
    );
}

export default DropZoneComp;
