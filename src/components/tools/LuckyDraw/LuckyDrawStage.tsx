import { ActionIcon, Alert, Badge, Box, Button, Group, Text, Title, Tooltip } from "@mantine/core";
import {
    IconAlertTriangle,
    IconArrowsMaximize,
    IconArrowsMinimize,
    IconPlayerPlayFilled,
    IconRefresh,
    IconUsers,
} from "@tabler/icons-react";
import type {
    DrawResult,
    LuckyDrawParticipant,
    LuckyDrawSettings,
    PrizeRound,
} from "../../../types/luckyDraw";
import LuckyDrawWheel from "./LuckyDrawWheel";

type LuckyDrawStageProps = {
    participants: LuckyDrawParticipant[];
    eligibleParticipants: LuckyDrawParticipant[];
    prizes: PrizeRound[];
    results: DrawResult[];
    currentPrize: PrizeRound | undefined;
    rotation: number;
    spinning: boolean;
    settings: LuckyDrawSettings;
    reducedMotion: boolean;
    fullscreen: boolean;
    onChangeParticipants: () => void;
    onToggleFullscreen: () => void;
    onResetRequest: () => void;
    onSpin: () => void;
};

function LuckyDrawStage({
    participants,
    eligibleParticipants,
    prizes,
    results,
    currentPrize,
    rotation,
    spinning,
    settings,
    reducedMotion,
    fullscreen,
    onChangeParticipants,
    onToggleFullscreen,
    onResetRequest,
    onSpin,
}: LuckyDrawStageProps) {
    const remainingSlots = prizes.reduce((total, prize) => {
        const drawn = results.filter((result) => result.prizeId === prize.id).length;
        return total + Math.max(0, prize.winnerCount - drawn);
    }, 0);
    const currentPrizeWinnerCount = currentPrize
        ? results.filter((result) => result.prizeId === currentPrize.id).length
        : 0;
    const moreSlotsThanParticipants =
        !settings.allowRepeats && remainingSlots > eligibleParticipants.length;

    return (
        <Box>
            <Group justify="flex-end" gap={6}>
                <Button
                    variant="light"
                    leftSection={<IconUsers size={18} />}
                    onClick={onChangeParticipants}
                    disabled={spinning}
                >
                    Change participants
                </Button>
                <Tooltip label={fullscreen ? "Exit fullscreen" : "Presentation fullscreen"}>
                    <ActionIcon
                        variant="light"
                        size="lg"
                        aria-label={fullscreen ? "Exit fullscreen" : "Enter fullscreen"}
                        onClick={onToggleFullscreen}
                    >
                        {fullscreen ? (
                            <IconArrowsMinimize size={20} />
                        ) : (
                            <IconArrowsMaximize size={20} />
                        )}
                    </ActionIcon>
                </Tooltip>
                <Tooltip label="Reset the entire event">
                    <ActionIcon
                        variant="light"
                        color="red"
                        size="lg"
                        aria-label="Reset lucky draw"
                        onClick={onResetRequest}
                        disabled={spinning}
                    >
                        <IconRefresh size={20} />
                    </ActionIcon>
                </Tooltip>
            </Group>

            <Box ta="center" mt="md">
                <Text fz={14} c="dimmed">
                    Current round
                </Text>
                <Title
                    order={2}
                    fz={{ base: 28, sm: 34 }}
                    fw={500}
                    c={currentPrize?.color ?? "dimmed"}
                >
                    {currentPrize?.name ?? "All rounds complete"}
                </Title>
                {currentPrize && (
                    <Text fz={14} c="dimmed">
                        Winner {currentPrizeWinnerCount + 1} of {currentPrize.winnerCount}
                    </Text>
                )}
                <Group justify="center" gap="xs" mt="xs">
                    <Badge variant="light">{eligibleParticipants.length} eligible</Badge>
                    <Badge variant="outline">{remainingSlots} prize slots left</Badge>
                    <Badge variant="light" color="gray">
                        {results.length} drawn
                    </Badge>
                </Group>
            </Box>

            {moreSlotsThanParticipants && (
                <Alert
                    color="yellow"
                    variant="light"
                    icon={<IconAlertTriangle />}
                    title="More prize slots than participants"
                    mt="md"
                >
                    Add participants, reduce prize counts, or allow repeat winners to fill every
                    round.
                </Alert>
            )}

            <LuckyDrawWheel
                participants={eligibleParticipants}
                rotation={rotation}
                durationSeconds={settings.durationSeconds}
                spinning={spinning}
                palette={settings.palette}
                reducedMotion={reducedMotion}
            />

            <Group justify="center" mt="md">
                <Button
                    size="lg"
                    radius="xl"
                    variant="light"
                    color={currentPrize?.color ?? "gray"}
                    leftSection={<IconPlayerPlayFilled size={22} />}
                    onClick={onSpin}
                    loading={spinning}
                    disabled={!currentPrize || eligibleParticipants.length === 0}
                >
                    {spinning
                        ? "Spinning…"
                        : currentPrize
                          ? `Spin for ${currentPrize.name}`
                          : "Draw complete"}
                </Button>
            </Group>

            {reducedMotion && (
                <Text size="xs" c="dimmed" ta="center" mt="xs">
                    Reduced motion is enabled; results use a short reveal.
                </Text>
            )}

            <Text ta="right" mt={24} fz={18} fw={500} c="dimmed">
                {participants.length} participants · {eligibleParticipants.length} eligible ·{" "}
                {results.length} winner{results.length === 1 ? "" : "s"} drawn
            </Text>
        </Box>
    );
}

export default LuckyDrawStage;
