import {
    ActionIcon,
    Badge,
    Button,
    Group,
    NumberInput,
    Paper,
    Progress,
    Select,
    SimpleGrid,
    Stack,
    Text,
    TextInput,
    Tooltip,
} from "@mantine/core";
import { IconPlus, IconTrash } from "@tabler/icons-react";
import type { DrawResult, PrizeRound } from "../../../types/luckyDraw";
import { PRIZE_COLORS } from "../../../utils/luckyDrawUtils";

type LuckyDrawPrizeRoundsProps = {
    prizes: PrizeRound[];
    results: DrawResult[];
    disabled: boolean;
    onUpdate: (id: string, patch: Partial<PrizeRound>) => void;
    onAdd: () => void;
    onRemove: (id: string) => void;
};

function LuckyDrawPrizeRounds({
    prizes,
    results,
    disabled,
    onUpdate,
    onAdd,
    onRemove,
}: LuckyDrawPrizeRoundsProps) {
    return (
        <Stack gap="sm">
            {prizes.map((prize, index) => {
                const drawnCount = results.filter((result) => result.prizeId === prize.id).length;
                const complete = drawnCount >= prize.winnerCount;

                return (
                    <Paper key={prize.id} withBorder p="md" radius="md">
                        <Group justify="space-between" mb="xs" gap="xs">
                            <Group gap="xs">
                                <Badge color={prize.color} variant="light">
                                    Round {index + 1}
                                </Badge>
                                <Text fz={12} c="dimmed">
                                    {drawnCount} of {prize.winnerCount} drawn
                                    {complete ? " · complete" : ""}
                                </Text>
                            </Group>

                            <Tooltip label="Remove this round">
                                <ActionIcon
                                    variant="subtle"
                                    color="red"
                                    aria-label={`Remove ${prize.name}`}
                                    disabled={prizes.length === 1 || drawnCount > 0 || disabled}
                                    onClick={() => onRemove(prize.id)}
                                >
                                    <IconTrash size={17} />
                                </ActionIcon>
                            </Tooltip>
                        </Group>

                        <TextInput
                            label="Prize name"
                            value={prize.name}
                            onChange={(event) =>
                                onUpdate(prize.id, { name: event.currentTarget.value })
                            }
                            disabled={disabled || drawnCount > 0}
                        />

                        <SimpleGrid cols={{ base: 1, xs: 2 }} mt="xs">
                            <NumberInput
                                label="Winners"
                                description="How many names this round gives out"
                                min={Math.max(1, drawnCount)}
                                value={prize.winnerCount}
                                onChange={(value) =>
                                    onUpdate(prize.id, {
                                        winnerCount: Math.max(1, Number(value) || 1),
                                    })
                                }
                                disabled={disabled}
                            />

                            <Select
                                label="Color"
                                description="Badge and wheel tone for this round"
                                data={PRIZE_COLORS}
                                value={prize.color}
                                onChange={(value) => value && onUpdate(prize.id, { color: value })}
                                allowDeselect={false}
                                disabled={disabled}
                            />
                        </SimpleGrid>

                        {drawnCount > 0 && (
                            <Progress
                                mt="sm"
                                value={(drawnCount / prize.winnerCount) * 100}
                                color={prize.color}
                            />
                        )}
                    </Paper>
                );
            })}

            <Group>
                <Button
                    variant="light"
                    leftSection={<IconPlus size={17} />}
                    onClick={onAdd}
                    disabled={disabled}
                >
                    Add prize round
                </Button>
            </Group>
        </Stack>
    );
}

export default LuckyDrawPrizeRounds;
