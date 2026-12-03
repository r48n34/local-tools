import { Box, Grid, Select, Slider, Switch, Text } from "@mantine/core";
import type { LuckyDrawPalette, LuckyDrawSettings } from "../../../types/luckyDraw";

const PALETTE_OPTIONS = [
    { value: "festival", label: "Festival" },
    { value: "ocean", label: "Ocean" },
    { value: "sunset", label: "Sunset" },
    { value: "mono", label: "Monochrome" },
];

type LuckyDrawSettingsPanelProps = {
    settings: LuckyDrawSettings;
    saveEnabled: boolean;
    disabled: boolean;
    onSettingsChange: (patch: Partial<LuckyDrawSettings>) => void;
    onSaveEnabledChange: (enabled: boolean) => void;
};

function LuckyDrawSettingsPanel({
    settings,
    saveEnabled,
    disabled,
    onSettingsChange,
    onSaveEnabledChange,
}: LuckyDrawSettingsPanelProps) {
    return (
        <Box>
            <Grid>
                <Grid.Col span={{ base: 12, md: 6, lg: 4 }}>
                    <Text fw={500} fz={14}>
                        Spin duration
                    </Text>
                    <Text c="dimmed" fz={12}>
                        {settings.durationSeconds} seconds per spin
                    </Text>
                    <Slider
                        mt={12}
                        min={2}
                        max={10}
                        step={1}
                        value={settings.durationSeconds}
                        onChange={(durationSeconds) => onSettingsChange({ durationSeconds })}
                        disabled={disabled}
                        marks={[
                            { value: 2, label: "2s" },
                            { value: 6, label: "6s" },
                            { value: 10, label: "10s" },
                        ]}
                    />
                </Grid.Col>

                <Grid.Col span={{ base: 12, md: 6, lg: 4 }}>
                    <Select
                        label="Wheel palette"
                        description="Colors used on the wheel"
                        data={PALETTE_OPTIONS}
                        value={settings.palette}
                        onChange={(value) =>
                            value && onSettingsChange({ palette: value as LuckyDrawPalette })
                        }
                        allowDeselect={false}
                        disabled={disabled}
                    />
                </Grid.Col>
            </Grid>

            <Grid mt={12}>
                <Grid.Col span={{ base: 12, md: 6 }}>
                    <Switch
                        label="Allow repeat winners"
                        description="When off, winners leave the eligible pool."
                        checked={settings.allowRepeats}
                        onChange={(event) =>
                            onSettingsChange({ allowRepeats: event.currentTarget.checked })
                        }
                        disabled={disabled}
                    />
                </Grid.Col>

                <Grid.Col span={{ base: 12, md: 6 }}>
                    <Switch
                        label="Winner sound"
                        description="Play locally generated draw effects."
                        checked={settings.sound}
                        onChange={(event) =>
                            onSettingsChange({ sound: event.currentTarget.checked })
                        }
                        disabled={disabled}
                    />
                </Grid.Col>

                <Grid.Col span={{ base: 12, md: 6 }}>
                    <Switch
                        label="Confetti"
                        description="Celebrate each winner on screen."
                        checked={settings.confetti}
                        onChange={(event) =>
                            onSettingsChange({ confetti: event.currentTarget.checked })
                        }
                        disabled={disabled}
                    />
                </Grid.Col>

                <Grid.Col span={{ base: 12, md: 6 }}>
                    <Switch
                        label="Save this event on this device"
                        description="Stores normalized entries and results, never the workbook."
                        checked={saveEnabled}
                        onChange={(event) => onSaveEnabledChange(event.currentTarget.checked)}
                    />
                </Grid.Col>
            </Grid>

            <Text c="dimmed" fz={12} mt={12}>
                Sound and confetti are generated in this browser, participants never leave this
                device.
            </Text>
        </Box>
    );
}

export default LuckyDrawSettingsPanel;
