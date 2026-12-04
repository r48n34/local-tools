import { ActionIcon, Box, Button, FocusTrap, Loader, Progress, RingProgress } from "@mantine/core";
import { IconCheck, IconChevronDown, IconChevronUp, IconMovie, IconX } from "@tabler/icons-react";
import { useEffect, useId, useRef, useState } from "react";
import type { VideoExportPhase, VideoExportProgress } from "../../../types/videoEditor";
import classes from "./VideoExportOverlay.module.css";

const STEPS: { phase: VideoExportPhase; label: string }[] = [
    { phase: "loading", label: "Engine" },
    { phase: "preparing", label: "Clips" },
    { phase: "encoding", label: "Encode" },
    { phase: "finishing", label: "Save" },
];

const PHASE_COPY: Record<VideoExportPhase, { label: string; hint: string }> = {
    loading: {
        label: "Loading the local video engine…",
        hint: "The encoder is bundled with this site, so it is cached after the first run.",
    },
    preparing: {
        label: "Preparing clips…",
        hint: "Checking each clip for an audio track before encoding.",
    },
    encoding: {
        label: "Encoding MP4…",
        hint: "Keep this tab open until export finishes.",
    },
    finishing: {
        label: "Writing your MP4 file…",
        hint: "Keep this tab open until export finishes.",
    },
};

function clock(milliseconds: number) {
    const totalSeconds = Math.max(0, Math.floor(milliseconds / 1000));
    const hours = Math.floor(totalSeconds / 3600);
    const minutes = Math.floor((totalSeconds % 3600) / 60);
    const seconds = totalSeconds % 60;
    const pad = (value: number) => String(value).padStart(2, "0");
    return hours > 0 ? `${hours}:${pad(minutes)}:${pad(seconds)}` : `${minutes}:${pad(seconds)}`;
}

function remainingLabel(milliseconds: number) {
    const minutes = Math.round(milliseconds / 60_000);
    if (minutes <= 1) {
        return "less than a minute left";
    }
    if (minutes < 60) {
        return `about ${minutes} min left`;
    }

    const hours = Math.floor(minutes / 60);
    const rest = minutes % 60;
    return rest === 0 ? `about ${hours} h left` : `about ${hours} h ${rest} min left`;
}

interface VideoExportOverlayProps {
    phase: VideoExportPhase;
    progress: VideoExportProgress | null;
    /** Aborts the running export. */
    onCancel: () => void;
}

/**
 * Full-screen "export in progress" screen with an animated engine orb, a phase
 * stepper and real progress. It can be minimized into a floating pill so the
 * timeline stays usable during long encodes.
 */
function VideoExportOverlay({ phase, progress, onCancel }: VideoExportOverlayProps) {
    const [minimized, setMinimized] = useState(false);
    const [elapsedMs, setElapsedMs] = useState(0);
    const startedAt = useRef(Date.now());
    const titleId = useId();
    const hintId = useId();

    useEffect(() => {
        const timer = window.setInterval(() => {
            setElapsedMs(Date.now() - startedAt.current);
        }, 1000);

        return () => window.clearInterval(timer);
    }, []);

    useEffect(() => {
        if (minimized) {
            return;
        }

        const previous = document.body.style.overflow;
        document.body.style.overflow = "hidden";

        return () => {
            document.body.style.overflow = previous;
        };
    }, [minimized]);

    const copy = PHASE_COPY[phase];
    const activeIndex = STEPS.findIndex((step) => step.phase === phase);
    const totalClips = progress?.totalClips ?? 0;
    const preparedClips = Math.min(progress?.preparedClips ?? 0, totalClips);
    const ratio = Math.min(1, Math.max(0, progress?.ratio ?? 0));
    const percent = Math.round(ratio * 100);
    // Loading the engine and packaging the result have no measurable ratio.
    const determinate = phase === "preparing" || phase === "encoding";

    const detail =
        phase === "loading"
            ? "Starting the bundled encoder"
            : phase === "preparing"
              ? totalClips > 0
                  ? `${preparedClips} of ${totalClips} clip${totalClips === 1 ? "" : "s"} ready`
                  : "Reading the clips"
              : phase === "encoding"
                ? `${percent}% of the timeline encoded`
                : "Packaging the final MP4";

    const eta =
        phase === "encoding" && ratio >= 0.05 && elapsedMs > 3000
            ? remainingLabel((elapsedMs * (1 - ratio)) / ratio)
            : null;

    const elapsed = clock(elapsedMs);

    if (minimized) {
        return (
            <aside className={classes.pill} aria-label="Video export in progress">
                {determinate ? (
                    <RingProgress
                        size={40}
                        thickness={4}
                        roundCaps
                        sections={[{ value: percent, color: "blue" }]}
                    />
                ) : (
                    <Box className={classes.pillLoader}>
                        <Loader size="sm" type="dots" color="blue" />
                    </Box>
                )}

                <div className={classes.pillText}>
                    <span className={classes.pillTitle}>{copy.label}</span>
                    <span className={classes.pillMeta}>
                        {determinate ? `${percent}% · ` : ""}
                        {elapsed} elapsed
                    </span>
                </div>

                <ActionIcon
                    variant="subtle"
                    color="gray"
                    aria-label="Show export progress"
                    onClick={() => setMinimized(false)}
                >
                    <IconChevronUp size={18} />
                </ActionIcon>
                <ActionIcon
                    variant="subtle"
                    color="red"
                    aria-label="Cancel export"
                    onClick={onCancel}
                >
                    <IconX size={18} />
                </ActionIcon>
            </aside>
        );
    }

    return (
        <div className={classes.backdrop}>
            <FocusTrap active>
                <section
                    role="dialog"
                    aria-labelledby={titleId}
                    aria-describedby={hintId}
                    className={classes.card}
                    tabIndex={-1}
                >
                    <FocusTrap.InitialFocus />
                    <div className={classes.orbStage} aria-hidden="true">
                        <span className={classes.orbHalo} />
                        <span className={classes.orbSweep} />
                        <span className={classes.orbRingOuter} />
                        <span className={classes.orbRingInner} />
                        <span className={classes.orbCore}>
                            <IconMovie size={28} stroke={1.6} />
                        </span>
                    </div>

                    <div className={classes.live} role="status">
                        <p className={classes.title} id={titleId}>
                            {copy.label}
                        </p>
                        <p className={classes.hint} id={hintId}>
                            {copy.hint}
                        </p>
                    </div>

                    <div className={classes.steps} aria-hidden="true">
                        {STEPS.map((step, index) => (
                            <div
                                key={step.phase}
                                className={classes.step}
                                data-state={
                                    index < activeIndex
                                        ? "done"
                                        : index === activeIndex
                                          ? "active"
                                          : "pending"
                                }
                            >
                                <span className={classes.dot}>
                                    {index < activeIndex ? (
                                        <IconCheck size={13} stroke={3} />
                                    ) : (
                                        <span className={classes.dotCore} />
                                    )}
                                </span>
                                <span className={classes.stepLabel}>{step.label}</span>
                            </div>
                        ))}
                    </div>

                    <div className={classes.progressRow}>
                        <Progress.Root className={classes.track} radius="xl" size="lg">
                            <Progress.Section
                                animated
                                striped
                                className={classes.section}
                                color={determinate ? "blue" : "blue.4"}
                                value={determinate ? percent : 100}
                            />
                        </Progress.Root>

                        {determinate ? (
                            <span className={classes.counter}>{percent}%</span>
                        ) : (
                            <span className={classes.ticks} aria-hidden="true">
                                <span className={classes.tick} />
                                <span className={classes.tick} />
                                <span className={classes.tick} />
                            </span>
                        )}
                    </div>

                    <div className={classes.meta}>
                        <span>{detail}</span>
                        <span className={classes.metaRight}>
                            {elapsed} elapsed
                            {eta ? ` · ${eta}` : ""}
                        </span>
                    </div>

                    <div className={classes.actions}>
                        <Button
                            variant="subtle"
                            color="gray"
                            size="compact-sm"
                            leftSection={<IconChevronDown size={16} />}
                            onClick={() => setMinimized(true)}
                        >
                            Minimize
                        </Button>
                        <Button
                            color="red"
                            variant="light"
                            size="compact-sm"
                            leftSection={<IconX size={16} />}
                            onClick={onCancel}
                        >
                            Cancel export
                        </Button>
                    </div>
                </section>
            </FocusTrap>
        </div>
    );
}

export default VideoExportOverlay;
