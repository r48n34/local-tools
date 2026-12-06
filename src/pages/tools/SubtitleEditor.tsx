import {
    Alert,
    Badge,
    Box,
    Button,
    Card,
    Container,
    FileButton,
    Grid,
    Group,
    NumberInput,
    Select,
    Stack,
    Switch,
    Text,
    Textarea,
    TextInput,
    Title,
} from "@mantine/core";
import {
    IconAlertTriangle,
    IconBadgeCc,
    IconClock,
    IconDownload,
    IconFileText,
    IconMovie,
    IconPlus,
    IconReplace,
    IconShieldCheck,
    IconUpload,
    IconWand,
} from "@tabler/icons-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Helmet } from "react-helmet-async";
import toast from "react-hot-toast";
import MediaProgress from "../../components/tools/media/MediaProgress";
import CueRow from "../../components/tools/SubtitleEditor/CueRow";
import type {
    EmbeddedSubtitleTrack,
    SubtitleCue,
    SubtitleFfmpegPhase,
    SubtitleFormat,
    SubtitleIssue,
    SubtitleMuxContainer,
} from "../../types/subtitleEditor";
import { downloadBlob } from "../../utils/downloadFile";
import {
    extractVideoSubtitle,
    muxSubtitleIntoVideo,
    probeVideoSubtitles,
} from "../../utils/subtitleFfmpeg";
import {
    analyzeSubtitleIssues,
    findActiveCues,
    fixSubtitleOverlaps,
    getSubtitleFileName,
    parseSubtitles,
    replaceInCues,
    scaleCues,
    serializeAss,
    serializeSrt,
    serializeTranscript,
    serializeVtt,
    shiftCues,
} from "../../utils/subtitleParser";

const FFMPEG_PHASE_LABELS: Record<SubtitleFfmpegPhase, string> = {
    loading: "Loading the local media engine…",
    probing: "Inspecting video subtitle tracks…",
    processing: "Processing subtitles…",
    finishing: "Preparing output…",
};

const FPS_PRESETS = [
    { value: String(25 / 23.976), label: "23.976 fps → 25 fps (PAL speedup)" },
    { value: String(23.976 / 25), label: "25 fps → 23.976 fps (NTSC film)" },
    { value: String(24 / 23.976), label: "23.976 fps → 24 fps" },
    { value: String(23.976 / 24), label: "24 fps → 23.976 fps" },
];

const SAMPLE_SRT = `1
00:00:00,500 --> 00:00:03,200
Welcome to Local Tools Subtitle Editor.

2
00:00:03,500 --> 00:00:07,000
Edit timings, convert SRT / VTT / ASS, or sync with a local video.`;

function SubtitleEditor() {
    const [fileName, setFileName] = useState("subtitles.srt");
    const [cues, setCues] = useState<SubtitleCue[]>([]);
    const [pasteOpen, setPasteOpen] = useState(false);
    const [pasteDraft, setPasteDraft] = useState("");

    // Video preview & FFmpeg extract/mux
    const [videoFile, setVideoFile] = useState<File | null>(null);
    const [videoUrl, setVideoUrl] = useState<string | null>(null);
    const [videoTimeMs, setVideoTimeMs] = useState(0);
    const [embeddedTracks, setEmbeddedTracks] = useState<EmbeddedSubtitleTrack[]>([]);
    const [selectedTrackIdx, setSelectedTrackIdx] = useState<string>("");
    const [muxContainer, setMuxContainer] = useState<SubtitleMuxContainer>("mkv");

    // Timing & search controls
    const [shiftMs, setShiftMs] = useState<number | string>(0);
    const [scaleFactor, setScaleFactor] = useState<string>(FPS_PRESETS[0].value);
    const [searchText, setSearchText] = useState("");
    const [replaceText, setReplaceText] = useState("");
    const [transcriptTimestamps, setTranscriptTimestamps] = useState(false);

    // FFmpeg state
    const [phase, setPhase] = useState<SubtitleFfmpegPhase | null>(null);
    const [progress, setProgress] = useState(0);
    const [detail, setDetail] = useState<string | undefined>(undefined);
    const [error, setError] = useState<string | null>(null);

    const videoRef = useRef<HTMLVideoElement | null>(null);
    const videoUrlRef = useRef<string | null>(null);
    const abortRef = useRef<AbortController | null>(null);

    const isWorking = phase !== null;

    useEffect(() => {
        videoUrlRef.current = videoUrl;
    }, [videoUrl]);

    useEffect(() => {
        return () => {
            abortRef.current?.abort();
            if (videoUrlRef.current) {
                URL.revokeObjectURL(videoUrlRef.current);
            }
        };
    }, []);

    const issues = useMemo(() => analyzeSubtitleIssues(cues), [cues]);
    const issuesByCueId = useMemo(() => {
        const map = new Map<string, SubtitleIssue[]>();
        for (const issue of issues) {
            const list = map.get(issue.cueId) ?? [];
            list.push(issue);
            map.set(issue.cueId, list);
        }
        return map;
    }, [issues]);

    const activeCues = useMemo(
        () => (videoUrl ? findActiveCues(cues, videoTimeMs) : []),
        [cues, videoTimeMs, videoUrl],
    );
    const activeCueIds = useMemo(() => new Set(activeCues.map((c) => c.id)), [activeCues]);

    const overlapCount = useMemo(
        () => issues.filter((i) => i.kind === "overlap" || i.kind === "invalid-range").length,
        [issues],
    );

    const handleSubtitleFile = async (picked: File | null) => {
        if (!picked) {
            return;
        }
        try {
            const text = await picked.text();
            const parsed = parseSubtitles(text, undefined, picked.name);
            if (parsed.cues.length === 0) {
                toast.error("No valid SRT, VTT, or ASS cues found in this file.");
                return;
            }
            setCues(parsed.cues);
            setFileName(picked.name);
            setError(null);
            toast.success(
                `Loaded ${parsed.cues.length} cue${parsed.cues.length === 1 ? "" : "s"} (${parsed.format.toUpperCase()})`,
            );
        } catch {
            toast.error("Could not read the selected subtitle file.");
        }
    };

    const handleImportPaste = () => {
        const parsed = parseSubtitles(pasteDraft);
        if (parsed.cues.length === 0) {
            toast.error("No valid SRT, VTT, or ASS cues found in pasted text.");
            return;
        }
        setCues(parsed.cues);
        setPasteOpen(false);
        setPasteDraft("");
        toast.success(`Imported ${parsed.cues.length} cues (${parsed.format.toUpperCase()})`);
    };

    const handleVideoFile = async (picked: File | null) => {
        if (!picked) {
            return;
        }
        abortRef.current?.abort();
        if (videoUrl) {
            URL.revokeObjectURL(videoUrl);
        }
        const nextUrl = URL.createObjectURL(picked);
        setVideoFile(picked);
        setVideoUrl(nextUrl);
        setVideoTimeMs(0);
        setEmbeddedTracks([]);
        setSelectedTrackIdx("");
        setError(null);
        toast.success(`Loaded preview video: ${picked.name}`);
    };

    const handleProbeSubtitles = async () => {
        if (!videoFile || isWorking) {
            return;
        }
        abortRef.current?.abort();
        const controller = new AbortController();
        abortRef.current = controller;
        setError(null);
        setPhase("loading");
        setProgress(0);

        try {
            const tracks = await probeVideoSubtitles(
                videoFile,
                { onPhase: setPhase, onProgress: setProgress, onDetail: setDetail },
                controller.signal,
            );
            setEmbeddedTracks(tracks);
            if (tracks.length > 0) {
                setSelectedTrackIdx(String(tracks[0].streamIndex));
                toast.success(
                    `Found ${tracks.length} embedded subtitle track${tracks.length === 1 ? "" : "s"}`,
                );
            } else {
                toast("No embedded subtitle tracks found in this video.");
            }
        } catch (err) {
            if (err instanceof DOMException && err.name === "AbortError") {
                toast("Scan cancelled");
            } else {
                const msg = err instanceof Error ? err.message : "Could not inspect video.";
                setError(msg);
                toast.error(msg);
            }
        } finally {
            setPhase(null);
            setDetail(undefined);
        }
    };

    const handleExtractSubtitle = async () => {
        if (!videoFile || !selectedTrackIdx || isWorking) {
            return;
        }
        abortRef.current?.abort();
        const controller = new AbortController();
        abortRef.current = controller;
        setError(null);
        setPhase("loading");
        setProgress(0);

        try {
            const srtText = await extractVideoSubtitle(
                videoFile,
                Number(selectedTrackIdx),
                { onPhase: setPhase, onProgress: setProgress, onDetail: setDetail },
                controller.signal,
            );
            const parsed = parseSubtitles(srtText, "srt");
            setCues(parsed.cues);
            setFileName(getSubtitleFileName(videoFile.name, "srt"));
            toast.success(`Extracted ${parsed.cues.length} subtitle cues`);
        } catch (err) {
            if (err instanceof DOMException && err.name === "AbortError") {
                toast("Extraction cancelled");
            } else {
                const msg = err instanceof Error ? err.message : "Subtitle extraction failed.";
                setError(msg);
                toast.error(msg);
            }
        } finally {
            setPhase(null);
            setDetail(undefined);
        }
    };

    const handleMuxVideo = async () => {
        if (!videoFile || cues.length === 0 || isWorking) {
            return;
        }
        abortRef.current?.abort();
        const controller = new AbortController();
        abortRef.current = controller;
        setError(null);
        setPhase("loading");
        setProgress(0);

        try {
            const muxed = await muxSubtitleIntoVideo(
                videoFile,
                cues,
                muxContainer,
                { onPhase: setPhase, onProgress: setProgress, onDetail: setDetail },
                controller.signal,
            );
            downloadBlob(muxed.blob, muxed.fileName);
            toast.success(`Exported subtitled ${muxContainer.toUpperCase()}`);
        } catch (err) {
            if (err instanceof DOMException && err.name === "AbortError") {
                toast("Muxing cancelled");
            } else {
                const msg = err instanceof Error ? err.message : "Could not embed subtitles.";
                setError(msg);
                toast.error(msg);
            }
        } finally {
            setPhase(null);
            setDetail(undefined);
        }
    };

    const handleUpdateCue = useCallback(
        (id: string, patch: Partial<Pick<SubtitleCue, "startMs" | "endMs" | "text">>) => {
            setCues((curr) => curr.map((c) => (c.id === id ? { ...c, ...patch } : c)));
        },
        [],
    );

    const handleDeleteCue = useCallback((id: string) => {
        setCues((curr) => curr.filter((c) => c.id !== id));
    }, []);

    const handleInsertAfter = useCallback((id: string) => {
        setCues((curr) => {
            const idx = curr.findIndex((c) => c.id === id);
            if (idx === -1) {
                return curr;
            }
            const prev = curr[idx];
            const nextCue: SubtitleCue = {
                id: crypto.randomUUID(),
                startMs: prev.endMs + 100,
                endMs: prev.endMs + 2500,
                text: "",
            };
            const copy = [...curr];
            copy.splice(idx + 1, 0, nextCue);
            return copy;
        });
    }, []);

    const handleAddCueAtEnd = () => {
        const lastEnd = cues.length > 0 ? cues[cues.length - 1].endMs : 0;
        const startMs = videoRef.current
            ? Math.round(videoRef.current.currentTime * 1000)
            : lastEnd + 200;
        setCues((curr) => [
            ...curr,
            {
                id: crypto.randomUUID(),
                startMs,
                endMs: startMs + 2500,
                text: "New subtitle line",
            },
        ]);
    };

    const handleSeekVideo = useCallback((seconds: number) => {
        if (videoRef.current) {
            videoRef.current.currentTime = seconds;
            setVideoTimeMs(Math.round(seconds * 1000));
        }
    }, []);

    const handleCaptureVideoTime = useCallback((id: string, field: "startMs" | "endMs") => {
        if (!videoRef.current) {
            return;
        }
        const currentMs = Math.round(videoRef.current.currentTime * 1000);
        setCues((curr) => curr.map((c) => (c.id === id ? { ...c, [field]: currentMs } : c)));
    }, []);

    const handleDownloadFormat = (format: SubtitleFormat) => {
        if (cues.length === 0) {
            toast.error("Add or import subtitles first.");
            return;
        }

        let content: string;
        let mime: string;
        switch (format) {
            case "srt":
                content = serializeSrt(cues);
                mime = "application/x-subrip;charset=utf-8";
                break;
            case "vtt":
                content = serializeVtt(cues);
                mime = "text/vtt;charset=utf-8";
                break;
            case "ass":
                content = serializeAss(cues);
                mime = "text/plain;charset=utf-8";
                break;
            case "txt":
                content = serializeTranscript(cues, transcriptTimestamps);
                mime = "text/plain;charset=utf-8";
                break;
        }

        downloadBlob(new Blob([content], { type: mime }), getSubtitleFileName(fileName, format));
        toast.success(`Downloaded ${format.toUpperCase()}`);
    };

    const numericShiftMs =
        typeof shiftMs === "number" ? shiftMs : shiftMs.trim() === "" ? 0 : Number(shiftMs);

    const handleApplyShift = () => {
        if (!Number.isFinite(numericShiftMs) || numericShiftMs === 0 || cues.length === 0) {
            return;
        }
        setCues((curr) => shiftCues(curr, numericShiftMs));
        toast.success(
            `Shifted all cues by ${numericShiftMs > 0 ? `+${numericShiftMs}` : numericShiftMs} ms`,
        );
    };

    const handleApplyScale = () => {
        const factor = Number(scaleFactor);
        if (!Number.isFinite(factor) || factor <= 0 || cues.length === 0) {
            return;
        }
        setCues((curr) => scaleCues(curr, factor));
        toast.success("Applied FPS timing stretch");
    };

    const handleReplaceAll = () => {
        if (!searchText || cues.length === 0) {
            return;
        }
        const { cues: updated, count } = replaceInCues(cues, searchText, replaceText);
        setCues(updated);
        toast.success(`Replaced ${count} occurrence${count === 1 ? "" : "s"}`);
    };

    return (
        <Container size="lg" py="md">
            <Helmet>
                <title>Subtitle Editor &amp; Converter (SRT / VTT / ASS) — Local Tools</title>
                <meta
                    name="description"
                    content="Edit, shift, sync, convert SRT/VTT/ASS subtitles, extract subtitle tracks, and mux soft subtitles into MKV or MP4 locally."
                />
            </Helmet>

            <Stack gap="lg">
                <Group justify="space-between" align="flex-start" wrap="wrap">
                    <div>
                        <Title order={2}>Subtitle Editor &amp; Converter</Title>
                        <Text c="dimmed" size="sm" mt={4}>
                            Convert SRT, VTT, ASS, and plain transcripts, shift/sync timings,
                            preview over local video, and extract or embed soft subtitles.
                        </Text>
                    </div>
                    <Badge
                        variant="light"
                        color="teal"
                        size="lg"
                        leftSection={<IconShieldCheck size={14} />}
                    >
                        100% Local · No Upload
                    </Badge>
                </Group>

                {/* Import & Video bar */}
                <Card withBorder radius="md" p="md">
                    <Group justify="space-between" wrap="wrap" gap="sm">
                        <Group gap="xs" wrap="wrap">
                            <FileButton
                                onChange={(f) => void handleSubtitleFile(f)}
                                accept=".srt,.vtt,.ass,.ssa,text/plain,text/vtt"
                            >
                                {(props) => (
                                    <Button
                                        {...props}
                                        size="xs"
                                        leftSection={<IconUpload size={14} />}
                                    >
                                        Open SRT / VTT / ASS
                                    </Button>
                                )}
                            </FileButton>
                            <Button
                                size="xs"
                                variant="light"
                                leftSection={<IconFileText size={14} />}
                                onClick={() => setPasteOpen((open) => !open)}
                            >
                                Paste text
                            </Button>
                            <FileButton onChange={(f) => void handleVideoFile(f)} accept="video/*">
                                {(props) => (
                                    <Button
                                        {...props}
                                        size="xs"
                                        variant="light"
                                        color="violet"
                                        leftSection={<IconMovie size={14} />}
                                    >
                                        {videoFile ? "Change preview video" : "Load local video"}
                                    </Button>
                                )}
                            </FileButton>
                            <Button
                                size="xs"
                                variant="subtle"
                                onClick={() => {
                                    const parsed = parseSubtitles(SAMPLE_SRT, "srt");
                                    setCues(parsed.cues);
                                    setFileName("sample.srt");
                                }}
                            >
                                Load sample
                            </Button>
                        </Group>

                        <Group gap="xs">
                            <Badge variant="light">{cues.length} cues</Badge>
                            {issues.length > 0 && (
                                <Badge variant="light" color={overlapCount > 0 ? "red" : "yellow"}>
                                    {issues.length} issue{issues.length === 1 ? "" : "s"}
                                </Badge>
                            )}
                        </Group>
                    </Group>

                    {pasteOpen && (
                        <Stack gap="xs" mt="md">
                            <Textarea
                                label="Paste SRT, WebVTT, or ASS content"
                                minRows={5}
                                autosize
                                value={pasteDraft}
                                onChange={(e) => setPasteDraft(e.currentTarget.value)}
                                placeholder="Paste raw subtitle text here…"
                            />
                            <Group justify="flex-end">
                                <Button
                                    size="xs"
                                    variant="subtle"
                                    onClick={() => setPasteOpen(false)}
                                >
                                    Cancel
                                </Button>
                                <Button size="xs" onClick={handleImportPaste}>
                                    Import pasted subtitles
                                </Button>
                            </Group>
                        </Stack>
                    )}
                </Card>

                {error && (
                    <Alert
                        color="red"
                        icon={<IconAlertTriangle size={18} />}
                        title="Subtitle engine error"
                        withCloseButton
                        onClose={() => setError(null)}
                    >
                        {error}
                    </Alert>
                )}

                {phase && (
                    <MediaProgress
                        label={FFMPEG_PHASE_LABELS[phase]}
                        value={progress}
                        detail={detail}
                        onCancel={() => abortRef.current?.abort()}
                    />
                )}

                {/* Optional local video preview + embedded subtitle tools */}
                {videoUrl && videoFile && (
                    <Card withBorder radius="md" p="md">
                        <Stack gap="sm">
                            <Group justify="space-between" wrap="wrap">
                                <Text fw={600} size="sm">
                                    Video preview — {videoFile.name}
                                </Text>
                                <Group gap="xs">
                                    <Button
                                        size="xs"
                                        variant="light"
                                        onClick={handleProbeSubtitles}
                                        disabled={isWorking}
                                    >
                                        Scan embedded subtitle tracks
                                    </Button>
                                </Group>
                            </Group>

                            <Box
                                style={{
                                    position: "relative",
                                    background: "#000",
                                    borderRadius: "var(--mantine-radius-sm)",
                                    overflow: "hidden",
                                }}
                            >
                                <video
                                    ref={videoRef}
                                    controls
                                    src={videoUrl}
                                    onTimeUpdate={(e) =>
                                        setVideoTimeMs(
                                            Math.round(e.currentTarget.currentTime * 1000),
                                        )
                                    }
                                    style={{ width: "100%", maxHeight: 340, display: "block" }}
                                />
                                {activeCues.length > 0 && (
                                    <Box
                                        style={{
                                            position: "absolute",
                                            left: "50%",
                                            bottom: 52,
                                            transform: "translateX(-50%)",
                                            maxWidth: "88%",
                                            background: "rgba(0,0,0,0.75)",
                                            color: "#fff",
                                            padding: "6px 14px",
                                            borderRadius: 6,
                                            textAlign: "center",
                                            pointerEvents: "none",
                                            whiteSpace: "pre-line",
                                            fontSize: 16,
                                            lineHeight: 1.35,
                                        }}
                                    >
                                        {activeCues.map((c) => c.text).join("\n")}
                                    </Box>
                                )}
                            </Box>

                            {embeddedTracks.length > 0 && (
                                <Group align="flex-end" wrap="wrap">
                                    <Select
                                        size="xs"
                                        label="Embedded subtitle track"
                                        value={selectedTrackIdx}
                                        onChange={(val) => val && setSelectedTrackIdx(val)}
                                        data={embeddedTracks.map((t) => ({
                                            value: String(t.streamIndex),
                                            label: t.label,
                                        }))}
                                        style={{ flex: 1, minWidth: 220 }}
                                    />
                                    <Button
                                        size="xs"
                                        onClick={handleExtractSubtitle}
                                        disabled={isWorking || !selectedTrackIdx}
                                    >
                                        Extract track into editor
                                    </Button>
                                </Group>
                            )}
                        </Stack>
                    </Card>
                )}

                <Grid>
                    <Grid.Col span={{ base: 12, md: 4 }}>
                        <Stack gap="md">
                            <Card withBorder radius="md" p="md">
                                <Stack gap="sm">
                                    <Text fw={600} size="sm">
                                        Timing &amp; Sync
                                    </Text>

                                    <Group align="flex-end" gap="xs">
                                        <NumberInput
                                            size="xs"
                                            label="Shift all cues (ms)"
                                            description="e.g. +1500 or -500"
                                            value={shiftMs}
                                            onChange={setShiftMs}
                                            step={100}
                                            style={{ flex: 1 }}
                                        />
                                        <Button
                                            size="xs"
                                            variant="light"
                                            leftSection={<IconClock size={14} />}
                                            onClick={handleApplyShift}
                                            disabled={
                                                cues.length === 0 ||
                                                !Number.isFinite(numericShiftMs) ||
                                                numericShiftMs === 0
                                            }
                                        >
                                            Shift
                                        </Button>
                                    </Group>

                                    <Group align="flex-end" gap="xs">
                                        <Select
                                            size="xs"
                                            label="FPS sync stretch"
                                            value={scaleFactor}
                                            onChange={(val) => val && setScaleFactor(val)}
                                            data={FPS_PRESETS}
                                            style={{ flex: 1 }}
                                            allowDeselect={false}
                                        />
                                        <Button
                                            size="xs"
                                            variant="light"
                                            onClick={handleApplyScale}
                                            disabled={cues.length === 0}
                                        >
                                            Apply
                                        </Button>
                                    </Group>

                                    <Button
                                        size="xs"
                                        variant="light"
                                        color="yellow"
                                        leftSection={<IconWand size={14} />}
                                        onClick={() => {
                                            setCues((curr) => fixSubtitleOverlaps(curr));
                                            toast.success("Fixed overlaps and sorted cues");
                                        }}
                                        disabled={cues.length === 0}
                                    >
                                        Fix overlaps &amp; sort ({overlapCount})
                                    </Button>
                                </Stack>
                            </Card>

                            <Card withBorder radius="md" p="md">
                                <Stack gap="xs">
                                    <Text fw={600} size="sm">
                                        Search &amp; Replace
                                    </Text>
                                    <TextInput
                                        size="xs"
                                        placeholder="Find text…"
                                        value={searchText}
                                        onChange={(e) => setSearchText(e.currentTarget.value)}
                                    />
                                    <TextInput
                                        size="xs"
                                        placeholder="Replace with…"
                                        value={replaceText}
                                        onChange={(e) => setReplaceText(e.currentTarget.value)}
                                    />
                                    <Button
                                        size="xs"
                                        variant="light"
                                        leftSection={<IconReplace size={14} />}
                                        onClick={handleReplaceAll}
                                        disabled={!searchText || cues.length === 0}
                                    >
                                        Replace all
                                    </Button>
                                </Stack>
                            </Card>

                            <Card withBorder radius="md" p="md">
                                <Stack gap="sm">
                                    <Text fw={600} size="sm">
                                        Export Subtitles
                                    </Text>
                                    <TextInput
                                        size="xs"
                                        label="Base filename"
                                        value={fileName}
                                        onChange={(e) => setFileName(e.currentTarget.value)}
                                    />

                                    <Group grow gap="xs">
                                        <Button
                                            size="xs"
                                            leftSection={<IconDownload size={14} />}
                                            onClick={() => handleDownloadFormat("srt")}
                                            disabled={cues.length === 0}
                                        >
                                            .SRT
                                        </Button>
                                        <Button
                                            size="xs"
                                            variant="light"
                                            leftSection={<IconDownload size={14} />}
                                            onClick={() => handleDownloadFormat("vtt")}
                                            disabled={cues.length === 0}
                                        >
                                            .VTT
                                        </Button>
                                        <Button
                                            size="xs"
                                            variant="light"
                                            leftSection={<IconDownload size={14} />}
                                            onClick={() => handleDownloadFormat("ass")}
                                            disabled={cues.length === 0}
                                        >
                                            .ASS
                                        </Button>
                                    </Group>

                                    <Switch
                                        size="xs"
                                        label="Include timestamps in TXT transcript"
                                        checked={transcriptTimestamps}
                                        onChange={(e) =>
                                            setTranscriptTimestamps(e.currentTarget.checked)
                                        }
                                    />
                                    <Button
                                        size="xs"
                                        variant="subtle"
                                        leftSection={<IconFileText size={14} />}
                                        onClick={() => handleDownloadFormat("txt")}
                                        disabled={cues.length === 0}
                                    >
                                        Download plain transcript (.TXT)
                                    </Button>

                                    {videoFile && (
                                        <Stack
                                            gap="xs"
                                            pt="xs"
                                            style={{
                                                borderTop:
                                                    "1px solid var(--mantine-color-default-border)",
                                            }}
                                        >
                                            <Text size="xs" fw={600}>
                                                Embed soft subtitles into video (lossless)
                                            </Text>
                                            <Group align="flex-end" gap="xs">
                                                <Select
                                                    size="xs"
                                                    value={muxContainer}
                                                    onChange={(val) =>
                                                        val &&
                                                        setMuxContainer(val as SubtitleMuxContainer)
                                                    }
                                                    data={[
                                                        { value: "mkv", label: "MKV (SRT)" },
                                                        { value: "mp4", label: "MP4 (mov_text)" },
                                                    ]}
                                                    style={{ flex: 1 }}
                                                    allowDeselect={false}
                                                />
                                                <Button
                                                    size="xs"
                                                    color="violet"
                                                    leftSection={<IconBadgeCc size={14} />}
                                                    onClick={handleMuxVideo}
                                                    disabled={cues.length === 0 || isWorking}
                                                    loading={isWorking}
                                                >
                                                    Mux video
                                                </Button>
                                            </Group>
                                        </Stack>
                                    )}
                                </Stack>
                            </Card>
                        </Stack>
                    </Grid.Col>

                    <Grid.Col span={{ base: 12, md: 8 }}>
                        <Card withBorder radius="md" p="md">
                            <Stack gap="sm">
                                <Group justify="space-between">
                                    <Text fw={600}>Subtitle cues</Text>
                                    <Button
                                        size="xs"
                                        variant="light"
                                        leftSection={<IconPlus size={14} />}
                                        onClick={handleAddCueAtEnd}
                                    >
                                        Add cue
                                    </Button>
                                </Group>

                                {cues.length === 0 ? (
                                    <Text size="sm" c="dimmed" py="xl" ta="center">
                                        Open an .srt, .vtt, or .ass file, extract subtitles from a
                                        video, or click &ldquo;Add cue&rdquo; to start from scratch.
                                    </Text>
                                ) : (
                                    <Stack gap="xs" mah={640} style={{ overflowY: "auto" }}>
                                        {cues.map((cue, index) => (
                                            <CueRow
                                                key={cue.id}
                                                cue={cue}
                                                index={index}
                                                isActive={activeCueIds.has(cue.id)}
                                                issues={issuesByCueId.get(cue.id) ?? []}
                                                hasVideo={videoUrl !== null}
                                                onUpdate={handleUpdateCue}
                                                onDelete={handleDeleteCue}
                                                onInsertAfter={handleInsertAfter}
                                                onSeekVideo={handleSeekVideo}
                                                onCaptureVideoTime={handleCaptureVideoTime}
                                            />
                                        ))}
                                    </Stack>
                                )}
                            </Stack>
                        </Card>
                    </Grid.Col>
                </Grid>
            </Stack>
        </Container>
    );
}

export default SubtitleEditor;
