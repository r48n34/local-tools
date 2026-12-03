import { Group, Text, rem } from "@mantine/core";
import { IconUpload, IconPhoto, IconX } from "@tabler/icons-react";
import { Dropzone, FileWithPath, FileRejection } from "@mantine/dropzone";
import toast from "react-hot-toast";

const MAX_FILE_SIZE = 500 * 1024 ** 2;

type DropZoneCompProps = {
    setFilesCb: (files: FileWithPath[]) => void; // Set the uploaded files to external CB functions
    acceptedTypesList: string[]; // e.g. ["image/png", "image/jpeg", "image/bmp"]
    disabled?: boolean;
};

function DropZoneComp({ setFilesCb, acceptedTypesList, disabled, ...props }: DropZoneCompProps) {
    return (
        <Dropzone
            onDrop={(files) => {
                setFilesCb(files);
                toast.success(`Added ${files.length} image${files.length === 1 ? "" : "s"}`);
            }}
            onReject={(rejections: FileRejection[]) => {
                const message = rejections[0]?.errors?.[0]?.message;
                toast.error(
                    message ?? "Some files were rejected. Use png, jpeg, bmp, tiff, gif or webp.",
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
                    <IconPhoto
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
                        Drag images here or click to select files
                    </Text>
                    <Text size="md" c="dimmed" inline mt={7}>
                        Accepted: png, jpeg, bmp, tiff, gif, webp
                    </Text>
                    <Text size="sm" c="dimmed" inline mt={12}>
                        Attach as many images as you like, up to 500 MB each
                    </Text>
                </div>
            </Group>
        </Dropzone>
    );
}

export default DropZoneComp;
