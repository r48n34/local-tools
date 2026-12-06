# 🧰 Tools Box

Collections of web base tools, no server uploading, privacy, efficiency, free, open sources.

![https://media-local-tools.vercel.app/ ](/assert/banners.jpeg)

URL: https://media-local-tools.vercel.app/

<a href="https://www.producthunt.com/posts/local-tools?embed=true&utm_source=badge-featured&utm_medium=badge&utm_souce=badge-local&#0045;tools" target="_blank"><img src="https://api.producthunt.com/widgets/embed-image/v1/featured.svg?post_id=471229&theme=light" alt="Local&#0032;Tools - Collections&#0032;tools&#0044;&#0032;no&#0032;server&#0032;upload&#0044;&#0032;privacy&#0044;&#0032;efficiency | Product Hunt" style="width: 250px; height: 54px;" width="250" height="54" /></a>

## 🛠️ Features

1. 🌟 Free forever and open sources.
2. 🛠️ No server uplaod base tools, all process are in local devices (privacy).
3. 🌐 No internet upload require (efficiency).

## 🗺️ Roadmap

- ✅ Deploy
- ⬜️ i18n adapts in future

## ✅ Todo

- ✅ Images convert
- ✅ PDF to Images convert
- ✅ Images to PDF convert
- ✅ PDF password protection (AES-256)
- ✅ Images get QR
- ✅ Camera QR scanner
- ✅ QR maker
- ✅ Video editor
- ✅ Video to audio extractor (MP3, M4A, WAV, OGG, FLAC)
- ✅ Audio combiner / merger (reorder, trim, gap or crossfade, MP3/M4A/WAV/OGG/FLAC)
- ✅ Quick video trimmer (lossless stream copy)
- ✅ GIF / animated WebP maker
- ✅ Video to images (frames and contact sheets)
- ✅ Video compressor and converter
- ✅ Image compressor with target file size
- ✅ Crop, rotate, flip, and resize images
- ✅ Image watermarking (text, batch)
- ✅ EXIF / GPS metadata remover
- ✅ Voice recorder with live waveform, trim, and local export
- ✅ Sketchpad & image annotator (with privacy pixelate brush)
- ✅ Text diff & compare (side-by-side, unified, `.diff` export)
- ✅ File & text hash / checksum verifier (SHA, MD5, CRC32)
- ✅ File & text encryptor / decryptor (AES-256-GCM + PBKDF2)
- ✅ 2FA / TOTP backup verifier (RFC 6238, SHA-1/256/512, `otpauth://`)
- ✅ Unit & data size converter (SI vs IEC + transfer time estimator)
- ✅ Word counter, keyword density & text cleaner
- ✅ Focus / Pomodoro timer & stopwatch with laps and local session log
- ✅ Audio converter & batch compressor (MP3, M4A, Opus, OGG, WAV, FLAC + ZIP)
- ✅ Waveform audio cutter & splitter (trim, middle cut-out, fades, markers & silence split)
- ✅ Audio enhancer (volume, EBU R128 loudness, noise cleanup, EQ, silence trim & speed)
- ✅ Screen & webcam recorder (Screen, Webcam, PiP overlay, WebM & local MP4 export)
- ✅ Subtitle editor & converter (SRT, VTT, ASS, TXT, video sync, extract & soft-mux)
- ✅ Podcast / audio-to-video clip maker (cover art, titles & animated waveform/bars MP4)
- ⬜️ More images processing related utils
- ⬜️ More voice related utils
- ⬜️ More text related utils
- ⬜️ More drawing related utils

## 🏠 Self Hosting

May Install node-gyp
https://github.com/nodejs/node-gyp

```bash
# Install with yarn
yarn

# Start with dev
yarn dev

# Build to production
yarn build
```

## 🧪 Testing

Unit tests are powered by [Vitest](https://vitest.dev) with jsdom and browser API mocks.
The `test/` folder mirrors the source layout: one test file per utility module, plus smoke tests for every tool page.

```bash
# Run the whole test suite once
yarn test

# Watch mode while developing
yarn test:watch

# Coverage report (HTML output in coverage/)
yarn test:coverage

# Type-check source code and tests
yarn typecheck
yarn test:typecheck
```

## 🚗 License

Distributed under the `MIT License`.
