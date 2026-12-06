import { Container, Stack, Tabs, Text } from "@mantine/core";
import { IconStopwatch } from "@tabler/icons-react";
import { useState } from "react";
import { Helmet } from "react-helmet-async";

import PomodoroPanel from "../../components/tools/FocusTimer/PomodoroPanel";
import StopwatchPanel from "../../components/tools/FocusTimer/StopwatchPanel";

function FocusTimer() {
    const [activeTab, setActiveTab] = useState<string | null>("pomodoro");
    const [activeTitle, setActiveTitle] = useState<string | null>(null);

    return (
        <>
            <Helmet>
                <title>
                    {activeTitle
                        ? `${activeTitle} | Local Tools`
                        : "Focus Timer & Stopwatch | Local Tools"}
                </title>
            </Helmet>

            <Container size="lg">
                <Text ta="center" fz={38} fw={300} mb={32} mt={12}>
                    <IconStopwatch size={30} /> Focus Timer & Stopwatch
                </Text>

                <Text ta="center" fz={22} fw={300} mt={-34} mb={24} c="dimmed">
                    Pomodoro timer, stopwatch with laps, chimes, and local session log
                </Text>

                <Stack gap="md">
                    <Tabs value={activeTab} onChange={setActiveTab} keepMounted>
                        <Tabs.List mb="md">
                            <Tabs.Tab value="pomodoro">Pomodoro</Tabs.Tab>
                            <Tabs.Tab value="stopwatch">Stopwatch</Tabs.Tab>
                        </Tabs.List>

                        <Tabs.Panel value="pomodoro">
                            <PomodoroPanel onActiveTitleChange={setActiveTitle} />
                        </Tabs.Panel>

                        <Tabs.Panel value="stopwatch">
                            <StopwatchPanel />
                        </Tabs.Panel>
                    </Tabs>
                </Stack>
            </Container>
        </>
    );
}

export default FocusTimer;
