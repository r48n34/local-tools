import "@mantine/core/styles.css";
import "@mantine/dropzone/styles.css";
import "@mantine/carousel/styles.css";
import "@mantine/spotlight/styles.css";
import "@gfazioli/mantine-qr-code/styles.css";

import { HelmetProvider } from "react-helmet-async";

import { lazy, Suspense } from "react";
import { createBrowserRouter, RouterProvider } from "react-router-dom";

import { MantineProvider } from "@mantine/core";
import { ErrorBoundary } from "react-error-boundary";
import { Toaster } from "react-hot-toast";

import ErrorComp from "./components/common/ErrorComp";
import LoadingPage from "./components/common/LoadingPage";
import Layout from "./components/common/Layout";
// import PercentEncoding from './pages/tools/PercentEncoding';

const HomePage = lazy(() => import("./pages/HomePage"));
const LegalPage = lazy(() => import("./pages/LegalPage"));
const AudioCombiner = lazy(() => import("./pages/tools/AudioCombiner"));
const AudioConverter = lazy(() => import("./pages/tools/AudioConverter"));
const AudioCutter = lazy(() => import("./pages/tools/AudioCutter"));
const AudioEnhancer = lazy(() => import("./pages/tools/AudioEnhancer"));
const AudioExtractor = lazy(() => import("./pages/tools/AudioExtractor"));
const GifMaker = lazy(() => import("./pages/tools/GifMaker"));
const ImageConvert = lazy(() => import("./pages/tools/ImageConvert"));
const ImageConvertPDF = lazy(() => import("./pages/tools/ImageConvertPDF"));
const ImageToText = lazy(() => import("./pages/tools/ImageToText"));
const CompressImage = lazy(() => import("./pages/tools/CompressImage"));
const CropImage = lazy(() => import("./pages/tools/CropImage"));
const WatermarkImage = lazy(() => import("./pages/tools/WatermarkImage"));
const RemoveImageMetadata = lazy(() => import("./pages/tools/RemoveImageMetadata"));
const Sketchpad = lazy(() => import("./pages/tools/Sketchpad"));
const LuckyDraw = lazy(() => import("./pages/tools/LuckyDraw"));
const PasswordGenerator = lazy(() => import("./pages/tools/PasswordGenerator"));
const HashChecksum = lazy(() => import("./pages/tools/HashChecksum"));
const FileEncryptor = lazy(() => import("./pages/tools/FileEncryptor"));
const TotpVerifier = lazy(() => import("./pages/tools/TotpVerifier"));
const UnitConverter = lazy(() => import("./pages/tools/UnitConverter"));
const WordCounter = lazy(() => import("./pages/tools/WordCounter"));
const FocusTimer = lazy(() => import("./pages/tools/FocusTimer"));
const PdfConvertImage = lazy(() => import("./pages/tools/PdfConvertImage"));
const PdfOrganizer = lazy(() => import("./pages/tools/PdfOrganizer"));
const PdfProtect = lazy(() => import("./pages/tools/PdfProtect"));
const QuickTrim = lazy(() => import("./pages/tools/QuickTrim"));
const VideoCompress = lazy(() => import("./pages/tools/VideoCompress"));
const VideoEditor = lazy(() => import("./pages/tools/VideoEditor"));
const VideoToImages = lazy(() => import("./pages/tools/VideoToImages"));
const VoiceRecorder = lazy(() => import("./pages/tools/VoiceRecorder"));
const ScreenRecorder = lazy(() => import("./pages/tools/ScreenRecorder"));
const SubtitleEditor = lazy(() => import("./pages/tools/SubtitleEditor"));
const PodcastVideo = lazy(() => import("./pages/tools/PodcastVideo"));
const ScanQR = lazy(() => import("./pages/tools/ScanQR"));
const CameraQR = lazy(() => import("./pages/tools/CameraQR"));
const QRmaker = lazy(() => import("./pages/tools/QRmaker"));
// const ScanDocs = lazy(() => import("./pages/tools/ScanDocs"));

const PercentEncoding = lazy(() => import("./pages/tools/PercentEncoding"));
const TextConvert = lazy(() => import("./pages/tools/TextConvert"));
const TextDiff = lazy(() => import("./pages/tools/TextDiff"));

const GenerateTypes = lazy(() => import("./pages/tools/GenerateTypes"));

export const mainRouteObj = [
    {
        path: "/",
        element: <Layout />,
        children: [
            {
                path: "/",
                element: <HomePage />,
            },
            {
                path: "/legal",
                element: <LegalPage />,
            },
            {
                path: "/imageConvert",
                element: <ImageConvert />,
            },
            {
                path: "/imageConvertPDF",
                element: <ImageConvertPDF />,
            },
            {
                path: "/imageToText",
                element: <ImageToText />,
            },
            {
                path: "/imageCompress",
                element: <CompressImage />,
            },
            {
                path: "/imageCrop",
                element: <CropImage />,
            },
            {
                path: "/imageWatermark",
                element: <WatermarkImage />,
            },
            {
                path: "/imageMetadata",
                element: <RemoveImageMetadata />,
            },
            {
                path: "/sketchpad",
                element: <Sketchpad />,
            },
            {
                path: "/luckyDraw",
                element: <LuckyDraw />,
            },
            {
                path: "/passwordGenerator",
                element: <PasswordGenerator />,
            },
            {
                path: "/hashChecksum",
                element: <HashChecksum />,
            },
            {
                path: "/fileEncryptor",
                element: <FileEncryptor />,
            },
            {
                path: "/totpVerifier",
                element: <TotpVerifier />,
            },
            {
                path: "/unitConverter",
                element: <UnitConverter />,
            },
            {
                path: "/wordCounter",
                element: <WordCounter />,
            },
            {
                path: "/focusTimer",
                element: <FocusTimer />,
            },
            {
                path: "/pdfConvertImages",
                element: <PdfConvertImage />,
            },
            {
                path: "/pdfOrganizer",
                element: <PdfOrganizer />,
            },
            {
                path: "/pdfProtect",
                element: <PdfProtect />,
            },
            {
                path: "/videoEditor",
                element: <VideoEditor />,
            },
            {
                path: "/audioExtractor",
                element: <AudioExtractor />,
            },
            {
                path: "/audioCombiner",
                element: <AudioCombiner />,
            },
            {
                path: "/voiceRecorder",
                element: <VoiceRecorder />,
            },
            {
                path: "/videoTrim",
                element: <QuickTrim />,
            },
            {
                path: "/gifMaker",
                element: <GifMaker />,
            },
            {
                path: "/videoToImages",
                element: <VideoToImages />,
            },
            {
                path: "/videoCompress",
                element: <VideoCompress />,
            },
            {
                path: "/audioConverter",
                element: <AudioConverter />,
            },
            {
                path: "/audioCutter",
                element: <AudioCutter />,
            },
            {
                path: "/audioEnhancer",
                element: <AudioEnhancer />,
            },
            {
                path: "/screenRecorder",
                element: <ScreenRecorder />,
            },
            {
                path: "/subtitleEditor",
                element: <SubtitleEditor />,
            },
            {
                path: "/podcastVideo",
                element: <PodcastVideo />,
            },
            {
                path: "/scanQR",
                element: <ScanQR />,
            },
            {
                path: "/cameraQR",
                element: <CameraQR />,
            },
            // {
            //     path: "/scanDocs",
            //     element: <ScanDocs />,
            // },
            {
                path: "/makeQR",
                element: <QRmaker />,
            },
            {
                path: "/types",
                element: <GenerateTypes />,
            },
            {
                path: "/percentEncoding",
                element: <PercentEncoding />,
            },
            {
                path: "/textConvert",
                element: <TextConvert />,
            },
            {
                path: "/textDiff",
                element: <TextDiff />,
            },
        ],
    },
];

const router = createBrowserRouter(mainRouteObj);

function App() {
    return (
        <HelmetProvider>
            <MantineProvider>
                <Toaster position="top-right" />
                <ErrorBoundary fallback={<ErrorComp />}>
                    <Suspense fallback={<LoadingPage />}>
                        <RouterProvider router={router} />
                    </Suspense>
                </ErrorBoundary>
            </MantineProvider>
        </HelmetProvider>
    );
}

export default App;
