import { Badge, Box, Button, Group, RangeSlider, SimpleGrid, Stack, Text } from "@mantine/core";
import { IconPlayerPause, IconPlayerPlay, IconRefresh } from "@tabler/icons-react";
import { useRef, useState } from "react";
import { formatAudioTimestamp } from "../../../utils/audioExtractorUtils";
import TimeField from "./TimeField";

interface VideoTrimControlsProps {
    src: string;
    duration: number;
    value: { start: number; end: number };
    onChange: (next: { start: number; end: number }) => void;
    disabled?: boolean;
}

function VideoTrimControls({ src, duration, value, onChange, disabled }: VideoTrimControlsProps) {
    const videoRef = useRef<HTMLVideoElement>(null);
    const [previewing, setPreviewing] = useState(false);

    const max = Math.max(duration, 0.1);
    const selected = Math.max(0, value.end - value.start);

    function handleTimeUpdate() {
        const video = videoRef.current;
        if (!video || !previewing) {
            return;
        }
        if (video.currentTime >= value.end) {
            video.pause();
            video.currentTime = Math.min(value.end, max);
            setPreviewing(false);
        }
    }

    function togglePreview() {
        const video = videoRef.current;
        if (!video) {
            return;
        }
        if (previewing) {
            video.pause();
            setPreviewing(false);
            return;
        }
        video.currentTime = value.start;
        void video
            .play()
            .then(() => setPreviewing(true))
            .catch(() => setPreviewing(false));
    }

    return (
        <Stack gap="md">
            <Box bg="black" p="xs" style={{ borderRadius: 8, overflow: "hidden" }}>
                <video
                    ref={videoRef}
                    src={src}
                    controls
                    preload="metadata"
                    onTimeUpdate={handleTimeUpdate}
                    onPause={() => setPreviewing(false)}
                    onEnded={() => setPreviewing(false)}
                    style={{ width: "100%", maxHeight: 380, display: "block" }}
                />
            </Box>

            <Group justify="space-between" align="center" gap="sm" wrap="wrap">
                <Text fw={600} size="sm">
                    Trim range
                </Text>
                <Group gap={8} wrap="nowrap">
                    <Badge variant="light" color="blue" radius="sm">
                        {formatAudioTimestamp(selected)}
                    </Badge>
                    <Button
                        size="compact-sm"
                        variant="subtle"
                        leftSection={
                            previewing ? (
                                <IconPlayerPause size={14} />
                            ) : (
                                <IconPlayerPlay size={14} />
                            )
                        }
                        onClick={togglePreview}
                        disabled={disabled || duration <= 0}
                    >
                        {previewing ? "Pause" : "Play selection"}
                    </Button>
                    <Button
                        size="compact-sm"
                        variant="subtle"
                        leftSection={<IconRefresh size={14} />}
                        onClick={() => onChange({ start: 0, end: duration })}
                        disabled={disabled || duration <= 0}
                    >
                        Full video
                    </Button>
                </Group>
            </Group>

            <RangeSlider
                min={0}
                max={max}
                step={0.1}
                minRange={0.1}
                size="lg"
                radius="xl"
                value={[Math.min(value.start, max), Math.min(value.end, max)]}
                onChange={(range) => onChange({ start: range[0], end: range[1] })}
                label={(timestamp) => formatAudioTimestamp(timestamp)}
                thumbFromLabel="Start time"
                thumbToLabel="End time"
                disabled={disabled || duration <= 0}
            />

            <SimpleGrid cols={{ base: 1, sm: 2 }} spacing="md">
                <TimeField
                    label="Start time"
                    value={value.start}
                    min={0}
                    max={Math.max(0, value.end - 0.1)}
                    disabled={disabled || duration <= 0}
                    onChange={(start) => onChange({ ...value, start })}
                />
                <TimeField
                    label="End time"
                    value={value.end}
                    min={Math.min(duration, value.start + 0.1)}
                    max={duration}
                    disabled={disabled || duration <= 0}
                    onChange={(end) => onChange({ ...value, end })}
                />
            </SimpleGrid>
        </Stack>
    );
}

export default VideoTrimControls;
