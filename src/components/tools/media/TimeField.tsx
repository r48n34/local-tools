import { TextInput } from "@mantine/core";
import { IconClock } from "@tabler/icons-react";
import { useEffect, useState } from "react";
import { formatAudioTimestamp, parseAudioTimestamp } from "../../../utils/audioExtractorUtils";

interface TimeFieldProps {
    label: string;
    value: number;
    min: number;
    max: number;
    disabled?: boolean;
    onChange: (value: number) => void;
}

function TimeField({ label, value, min, max, disabled = false, onChange }: TimeFieldProps) {
    const [draft, setDraft] = useState(() => formatAudioTimestamp(value));
    const [focused, setFocused] = useState(false);

    useEffect(() => {
        if (!focused) {
            setDraft(formatAudioTimestamp(value));
        }
    }, [value, focused]);

    function commit() {
        const parsed = parseAudioTimestamp(draft);
        if (parsed === null) {
            setDraft(formatAudioTimestamp(value));
            return;
        }
        const clamped = Math.min(Math.max(parsed, min), max);
        onChange(clamped);
        setDraft(formatAudioTimestamp(clamped));
    }

    return (
        <TextInput
            label={label}
            value={draft}
            onChange={(event) => setDraft(event.currentTarget.value)}
            onFocus={(event) => {
                setFocused(true);
                event.currentTarget.select();
            }}
            onBlur={() => {
                commit();
                setFocused(false);
            }}
            onKeyDown={(event) => {
                if (event.key === "Enter") {
                    event.currentTarget.blur();
                }
            }}
            leftSection={<IconClock size={16} />}
            placeholder="0:00.0"
            disabled={disabled}
            radius="md"
            size="md"
        />
    );
}

export default TimeField;
