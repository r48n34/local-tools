import {
    Accordion,
    Badge,
    Box,
    Button,
    Container,
    Group,
    Modal,
    Paper,
    Text,
    Title,
} from "@mantine/core";
import { useMediaQuery } from "@mantine/hooks";
import { IconConfetti, IconTrash, IconTrophy } from "@tabler/icons-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { Helmet } from "react-helmet-async";
import toast from "react-hot-toast";
import LuckyDrawConfetti from "../../components/tools/LuckyDraw/LuckyDrawConfetti";
import LuckyDrawHistory from "../../components/tools/LuckyDraw/LuckyDrawHistory";
import LuckyDrawImport from "../../components/tools/LuckyDraw/LuckyDrawImport";
import LuckyDrawParticipantsPanel from "../../components/tools/LuckyDraw/LuckyDrawParticipantsPanel";
import LuckyDrawPrizeRounds from "../../components/tools/LuckyDraw/LuckyDrawPrizeRounds";
import LuckyDrawSettingsPanel from "../../components/tools/LuckyDraw/LuckyDrawSettingsPanel";
import LuckyDrawStage from "../../components/tools/LuckyDraw/LuckyDrawStage";
import type {
    DrawResult,
    LuckyDrawParticipant,
    LuckyDrawSettings,
    PrizeRound,
    SavedLuckyDrawEvent,
} from "../../types/luckyDraw";
import { downloadBlob } from "../../utils/downloadFile";
import { playSpinSound, playWinnerSound } from "../../utils/luckyDrawAudio";
import {
    calculateTargetRotation,
    createLuckyDrawId,
    createWheelSegments,
    createWinnerCsv,
    cryptoRandomFloat,
    DEFAULT_PRIZES,
    getCurrentPrize,
    getEligibleParticipants,
    PRIZE_COLORS,
    selectWeightedParticipant,
} from "../../utils/luckyDrawUtils";
import {
    clearSavedLuckyDraw,
    loadSavedLuckyDraw,
    saveLuckyDraw,
} from "../../utils/luckyDrawStorage";
import classes from "./LuckyDraw.module.css";

const DEFAULT_SETTINGS: LuckyDrawSettings = {
    allowRepeats: false,
    durationSeconds: 6,
    sound: false,
    confetti: true,
    palette: "festival",
};

function cloneDefaultPrizes() {
    return DEFAULT_PRIZES.map((prize) => ({ ...prize }));
}

function LuckyDraw() {
    const pageRef = useRef<HTMLDivElement>(null);
    const spinTimerRef = useRef<number | null>(null);
    const confettiTimerRef = useRef<number | null>(null);
    const reducedMotion = useMediaQuery("(prefers-reduced-motion: reduce)") ?? false;

    const [participants, setParticipants] = useState<LuckyDrawParticipant[]>([]);
    const [prizes, setPrizes] = useState<PrizeRound[]>(cloneDefaultPrizes);
    const [results, setResults] = useState<DrawResult[]>([]);
    const [settings, setSettings] = useState<LuckyDrawSettings>(DEFAULT_SETTINGS);
    const [rotation, setRotation] = useState(0);
    const [spinning, setSpinning] = useState(false);
    const [lastWinner, setLastWinner] = useState<DrawResult | null>(null);
    const [winnerModalOpen, setWinnerModalOpen] = useState(false);
    const [resetModalOpen, setResetModalOpen] = useState(false);
    const [showConfetti, setShowConfetti] = useState(false);
    const [saveEnabled, setSaveEnabled] = useState(false);
    const [savedEvent, setSavedEvent] = useState<SavedLuckyDrawEvent | null>(null);
    const [recoveryModalOpen, setRecoveryModalOpen] = useState(false);
    const [fullscreen, setFullscreen] = useState(false);
    const [view, setView] = useState<"import" | "draw">("import");

    const eligibleParticipants = useMemo(
        () => getEligibleParticipants(participants, results, settings.allowRepeats),
        [participants, results, settings.allowRepeats],
    );
    const currentPrize = useMemo(() => getCurrentPrize(prizes, results), [prizes, results]);
    const enabledParticipantCount = participants.filter(
        (participant) => participant.enabled,
    ).length;

    useEffect(() => {
        const event = loadSavedLuckyDraw();
        if (event) {
            setSavedEvent(event);
            setRecoveryModalOpen(true);
        }

        const handleFullscreen = () => setFullscreen(Boolean(document.fullscreenElement));
        document.addEventListener("fullscreenchange", handleFullscreen);
        return () => document.removeEventListener("fullscreenchange", handleFullscreen);
    }, []);

    useEffect(() => {
        if (!saveEnabled) {
            return;
        }
        try {
            saveLuckyDraw({
                version: 1,
                savedAt: new Date().toISOString(),
                participants,
                prizes,
                results,
                settings,
            });
        } catch {
            setSaveEnabled(false);
            toast.error("This browser could not save the event. The draw will continue in memory.");
        }
    }, [participants, prizes, results, saveEnabled, settings]);

    useEffect(
        () => () => {
            if (spinTimerRef.current !== null) {
                window.clearTimeout(spinTimerRef.current);
            }
            if (confettiTimerRef.current !== null) {
                window.clearTimeout(confettiTimerRef.current);
            }
        },
        [],
    );

    function replaceParticipantList(nextParticipants: LuckyDrawParticipant[], source: string) {
        setParticipants(nextParticipants);
        setResults([]);
        setLastWinner(null);
        setRotation(0);
        setView("draw");
        toast.success(`Added ${nextParticipants.length} participants from ${source}.`);
    }

    function setParticipantEnabled(ids: string[], enabled: boolean) {
        const idSet = new Set(ids);
        setParticipants((current) =>
            current.map((participant) =>
                idSet.has(participant.id) ? { ...participant, enabled } : participant,
            ),
        );
    }

    function updatePrize(id: string, patch: Partial<PrizeRound>) {
        setPrizes((current) =>
            current.map((prize) => (prize.id === id ? { ...prize, ...patch } : prize)),
        );
    }

    function addPrize() {
        const index = prizes.length + 1;
        setPrizes((current) => [
            ...current,
            {
                id: createLuckyDrawId("prize"),
                name: `Prize ${index}`,
                color: PRIZE_COLORS[index % PRIZE_COLORS.length],
                winnerCount: 1,
            },
        ]);
    }

    function removePrize(id: string) {
        setPrizes((current) => current.filter((prize) => prize.id !== id));
    }

    function finishSpin(winner: LuckyDrawParticipant, prize: PrizeRound) {
        const result: DrawResult = {
            id: createLuckyDrawId("result"),
            participantId: winner.id,
            participantName: winner.name,
            participantExternalId: winner.externalId,
            participantWeight: winner.weight,
            prizeId: prize.id,
            prizeName: prize.name,
            prizeColor: prize.color,
            sourceSheet: winner.sourceSheet,
            sourceRow: winner.sourceRow,
            drawnAt: new Date().toISOString(),
        };
        setResults((current) => [...current, result]);
        setLastWinner(result);
        setWinnerModalOpen(true);
        setSpinning(false);
        if (settings.sound) {
            playWinnerSound();
        }
        if (settings.confetti) {
            setShowConfetti(true);
            confettiTimerRef.current = window.setTimeout(() => setShowConfetti(false), 2800);
        }
    }

    function spin() {
        if (spinning || !currentPrize || eligibleParticipants.length === 0) {
            return;
        }
        const winner = selectWeightedParticipant(eligibleParticipants);
        const segment = createWheelSegments(eligibleParticipants).find(
            (item) => item.participant.id === winner.id,
        );
        if (!segment) {
            return;
        }
        if (settings.sound) {
            playSpinSound();
        }

        const targetRotation = calculateTargetRotation(
            rotation,
            segment,
            6,
            0.2 + cryptoRandomFloat() * 0.6,
        );
        const duration = reducedMotion ? 350 : settings.durationSeconds * 1000;
        setSpinning(true);
        window.requestAnimationFrame(() =>
            window.requestAnimationFrame(() => setRotation(targetRotation)),
        );
        spinTimerRef.current = window.setTimeout(() => finishSpin(winner, currentPrize), duration);
    }

    function exportHistory() {
        if (results.length === 0) {
            toast.error("Draw at least one winner before exporting.");
            return;
        }
        downloadBlob(
            new Blob([createWinnerCsv(results)], { type: "text/csv;charset=utf-8" }),
            "lucky-draw-winners.csv",
        );
        toast.success("Winner history downloaded.");
    }

    function resetEvent() {
        setParticipants([]);
        setResults([]);
        setPrizes(cloneDefaultPrizes());
        setSettings(DEFAULT_SETTINGS);
        setView("import");
        setRotation(0);
        setLastWinner(null);
        setSaveEnabled(false);
        clearSavedLuckyDraw();
        setResetModalOpen(false);
        toast.success("Lucky draw reset.");
    }

    function resumeSavedEvent() {
        if (!savedEvent) {
            return;
        }
        setParticipants(savedEvent.participants);
        setPrizes(savedEvent.prizes);
        setResults(savedEvent.results);
        setSettings(savedEvent.settings);
        setSaveEnabled(true);
        setView("draw");
        setRecoveryModalOpen(false);
        toast.success("Saved lucky draw restored.");
    }

    function deleteSavedEvent() {
        clearSavedLuckyDraw();
        setSavedEvent(null);
        setRecoveryModalOpen(false);
    }

    async function toggleFullscreen() {
        try {
            if (document.fullscreenElement) {
                await document.exitFullscreen();
            } else {
                await pageRef.current?.requestFullscreen();
            }
        } catch {
            toast.error("Fullscreen mode is not available in this browser.");
        }
    }

    const showDrawView = view === "draw" && participants.length > 0;

    return (
        <>
            <Helmet>
                <title>Lucky Draw | Local Tools</title>
                <meta
                    name="description"
                    content="Import an XLSX file or enter a name list and run a private, local lucky draw spin wheel."
                />
            </Helmet>

            <Container size="lg">
                <Text ta="center" fz={38} fw={300} mb={32} mt={12}>
                    <IconConfetti size={30} /> Lucky Draw
                </Text>

                <Text ta="center" fz={22} fw={300} mt={-34} c="dimmed">
                    Run a presentation-ready spin wheel from a spreadsheet, no server upload
                    required
                </Text>

                <Box mx="auto" mt={32}>
                    {showDrawView ? (
                        <Box ref={pageRef} className={fullscreen ? classes.fullscreen : undefined}>
                            {showConfetti && <LuckyDrawConfetti />}

                            <LuckyDrawStage
                                participants={participants}
                                eligibleParticipants={eligibleParticipants}
                                prizes={prizes}
                                results={results}
                                currentPrize={currentPrize}
                                rotation={rotation}
                                spinning={spinning}
                                settings={settings}
                                reducedMotion={reducedMotion}
                                fullscreen={fullscreen}
                                onChangeParticipants={() => setView("import")}
                                onToggleFullscreen={() => void toggleFullscreen()}
                                onResetRequest={() => setResetModalOpen(true)}
                                onSpin={spin}
                            />

                            <LuckyDrawHistory results={results} onExport={exportHistory} />

                            <Accordion defaultValue="prizes" mt={12}>
                                <Accordion.Item value="prizes">
                                    <Accordion.Control>
                                        <Group gap="xs">
                                            <Text fw={500}>Prize rounds</Text>
                                            <Badge variant="light" size="sm">
                                                {prizes.length}
                                            </Badge>
                                        </Group>
                                    </Accordion.Control>
                                    <Accordion.Panel>
                                        <LuckyDrawPrizeRounds
                                            prizes={prizes}
                                            results={results}
                                            disabled={spinning}
                                            onUpdate={updatePrize}
                                            onAdd={addPrize}
                                            onRemove={removePrize}
                                        />
                                    </Accordion.Panel>
                                </Accordion.Item>

                                <Accordion.Item value="participants">
                                    <Accordion.Control>
                                        <Group gap="xs">
                                            <Text fw={500}>Participants</Text>
                                            <Badge variant="light" size="sm">
                                                {enabledParticipantCount}/{participants.length}
                                            </Badge>
                                        </Group>
                                    </Accordion.Control>
                                    <Accordion.Panel>
                                        <LuckyDrawParticipantsPanel
                                            participants={participants}
                                            disabled={spinning}
                                            onSetEnabled={setParticipantEnabled}
                                        />
                                    </Accordion.Panel>
                                </Accordion.Item>

                                <Accordion.Item value="settings">
                                    <Accordion.Control>
                                        <Text fw={500}>Event settings</Text>
                                    </Accordion.Control>
                                    <Accordion.Panel>
                                        <LuckyDrawSettingsPanel
                                            settings={settings}
                                            saveEnabled={saveEnabled}
                                            disabled={spinning}
                                            onSettingsChange={(patch) =>
                                                setSettings((current) => ({
                                                    ...current,
                                                    ...patch,
                                                }))
                                            }
                                            onSaveEnabledChange={(enabled) => {
                                                setSaveEnabled(enabled);
                                                if (!enabled) {
                                                    clearSavedLuckyDraw();
                                                }
                                            }}
                                        />
                                    </Accordion.Panel>
                                </Accordion.Item>
                            </Accordion>
                        </Box>
                    ) : (
                        <LuckyDrawImport
                            onImport={replaceParticipantList}
                            canReturnToDraw={participants.length > 0}
                            onReturnToDraw={() => setView("draw")}
                        />
                    )}
                </Box>
            </Container>

            <Modal
                opened={winnerModalOpen}
                onClose={() => setWinnerModalOpen(false)}
                centered
                size="lg"
                title="We have a winner!"
            >
                {lastWinner && (
                    <Paper className={classes.resultCard} withBorder p="xl" radius="lg" ta="center">
                        <IconTrophy
                            size={58}
                            color={`var(--mantine-color-${lastWinner.prizeColor}-6)`}
                        />
                        <Title
                            className={classes.winnerName}
                            order={2}
                            fz={{ base: 34, sm: 48 }}
                            mt="md"
                        >
                            {lastWinner.participantName}
                        </Title>
                        {lastWinner.participantExternalId && (
                            <Text c="dimmed" mt="xs">
                                ID: {lastWinner.participantExternalId}
                            </Text>
                        )}
                        <Button mt="xl" onClick={() => setWinnerModalOpen(false)}>
                            Continue
                        </Button>
                    </Paper>
                )}
            </Modal>

            <Modal
                opened={resetModalOpen}
                onClose={() => setResetModalOpen(false)}
                centered
                title="Reset lucky draw?"
            >
                <Text>
                    This removes participants, prizes, results, and any event saved on this device.
                </Text>
                <Group justify="flex-end" mt="lg">
                    <Button variant="default" onClick={() => setResetModalOpen(false)}>
                        Cancel
                    </Button>
                    <Button color="red" leftSection={<IconTrash size={17} />} onClick={resetEvent}>
                        Reset everything
                    </Button>
                </Group>
            </Modal>

            <Modal
                opened={recoveryModalOpen}
                onClose={() => setRecoveryModalOpen(false)}
                centered
                closeOnClickOutside={false}
                title="Resume your saved lucky draw?"
            >
                <Text>
                    A draw saved on{" "}
                    {savedEvent ? new Date(savedEvent.savedAt).toLocaleString() : "this device"} is
                    available.
                </Text>
                <Text size="sm" c="dimmed" mt="xs">
                    {savedEvent?.participants.length ?? 0} participants and{" "}
                    {savedEvent?.results.length ?? 0} results
                </Text>
                <Group justify="space-between" mt="lg">
                    <Button variant="subtle" color="red" onClick={deleteSavedEvent}>
                        Delete saved event
                    </Button>
                    <Button onClick={resumeSavedEvent}>Resume event</Button>
                </Group>
            </Modal>
        </>
    );
}

export default LuckyDraw;
