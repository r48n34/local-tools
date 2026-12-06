import { Badge, Group, Paper, RingProgress, Stack, Text } from "@mantine/core";

import type { TotpWindowCodes } from "../../../types/totp";
import { formatTotpCode } from "../../../utils/totp";
import CopyBtn from "../../common/CopyBtn";

type TotpCodeCardProps = {
    windowCodes: TotpWindowCodes;
    issuer?: string;
    account?: string;
};

function TotpCodeCard({ windowCodes, issuer, account }: TotpCodeCardProps) {
    const progressPercent = Math.round((windowCodes.remainingSeconds / windowCodes.period) * 100);
    const ringColor =
        windowCodes.remainingSeconds <= 5
            ? "red"
            : windowCodes.remainingSeconds <= 10
              ? "yellow"
              : "teal";

    return (
        <Paper withBorder radius="md" p="lg">
            <Stack gap="md">
                {(issuer || account) && (
                    <Group gap="xs" justify="center">
                        {issuer && (
                            <Badge variant="light" color="blue">
                                {issuer}
                            </Badge>
                        )}
                        {account && (
                            <Text size="sm" c="dimmed">
                                {account}
                            </Text>
                        )}
                    </Group>
                )}

                <Group justify="center" align="center" gap="xl" wrap="wrap">
                    <Group gap="sm" align="center">
                        <Text
                            fz={44}
                            fw={600}
                            style={{
                                fontFamily: "var(--mantine-font-family-monospace)",
                                letterSpacing: "0.08em",
                                fontVariantNumeric: "tabular-nums",
                            }}
                        >
                            {formatTotpCode(windowCodes.current)}
                        </Text>
                        <CopyBtn value={windowCodes.current} width={20} size="lg" />
                    </Group>

                    <RingProgress
                        size={74}
                        thickness={7}
                        roundCaps
                        sections={[{ value: progressPercent, color: ringColor }]}
                        label={
                            <Text
                                ta="center"
                                fz="sm"
                                fw={600}
                                style={{ fontVariantNumeric: "tabular-nums" }}
                            >
                                {windowCodes.remainingSeconds}s
                            </Text>
                        }
                    />
                </Group>

                <Group justify="center" gap="lg" wrap="wrap">
                    <Group gap={6}>
                        <Text size="xs" c="dimmed">
                            Previous:
                        </Text>
                        <Text
                            size="sm"
                            c="dimmed"
                            style={{
                                fontFamily: "var(--mantine-font-family-monospace)",
                                fontVariantNumeric: "tabular-nums",
                            }}
                        >
                            {formatTotpCode(windowCodes.previous)}
                        </Text>
                    </Group>

                    <Group gap={6}>
                        <Text size="xs" c="dimmed">
                            Next:
                        </Text>
                        <Text
                            size="sm"
                            c="dimmed"
                            style={{
                                fontFamily: "var(--mantine-font-family-monospace)",
                                fontVariantNumeric: "tabular-nums",
                            }}
                        >
                            {formatTotpCode(windowCodes.next)}
                        </Text>
                    </Group>

                    <Text size="xs" c="dimmed">
                        Time step #{windowCodes.counter}
                    </Text>
                </Group>
            </Stack>
        </Paper>
    );
}

export default TotpCodeCard;
