<p align="center">
  <img src="docs/images/banner.png" alt="Tanggal: peel the background off anything" width="100%">
</p>

<p align="center"><strong>Remove the background from photos and videos on your own PC. No upload, no account, no watermark.</strong></p>

<p align="center">
  <a href="https://github.com/ChewieeYodayahh/tanggal/releases/latest"><img alt="Latest release" src="https://img.shields.io/github/v/release/ChewieeYodayahh/tanggal?style=flat-square&color=D92A24"></a>
  <img alt="Platform: Windows 10 and 11" src="https://img.shields.io/badge/Windows-10%20and%2011-14213D?style=flat-square">
  <img alt="Built with Rust and Tauri" src="https://img.shields.io/badge/built%20with-Rust%20and%20Tauri-FFC72C?style=flat-square">
  <a href="LICENSE"><img alt="License: GPL-3.0" src="https://img.shields.io/badge/license-GPL--3.0-4A5876?style=flat-square"></a>
</p>

<p align="center">
  <a href="https://tanggal-sigma.vercel.app">Website</a> &nbsp;|&nbsp;
  <a href="https://github.com/ChewieeYodayahh/tanggal/releases/latest">Download</a> &nbsp;|&nbsp;
  <a href="#how-it-works">How it works</a> &nbsp;|&nbsp;
  <a href="#build-it-yourself">Build it</a> &nbsp;|&nbsp;
  <a href="#faq">FAQ</a>
</p>

*Tanggal* is Tagalog for "remove" or "peel off".

## Install

1. Download `Tanggal-Setup.exe` from the [latest release](https://github.com/ChewieeYodayahh/tanggal/releases/latest).
2. Open it and follow the steps. It does not need administrator rights.

> [!NOTE]
> The installer is not code-signed yet, so Windows may show "Windows protected your PC". Download Tanggal only from this page. Each release has a `.sha256` file you can use to check your copy.

## What it looks like

| Photos | Videos |
|---|---|
| ![A coffee cup cut out of its photo, with background and brush controls](docs/images/photo.png) | ![A video of the same cup, with subject and format choices](docs/images/video.png) |

## What you can do

- **Cut out photos** of people, products, pets and objects.
- **Cut out videos** and keep the sound.
- **Fix the edges** of a photo with Erase and Restore. You can undo every stroke.
- **Change the background** to a color, a picture or a blur.
- **Work in batches** with Save all.
- **Save** as PNG, transparent MOV, transparent WebM or MP4.

## How it works

```mermaid
flowchart LR
  A[Photo] --> B[IS-Net]
  C[Video] --> D[FFmpeg reads frames]
  D --> E{What is in it?}
  E -- People --> F[Robust Video Matting]
  E -- Anything else --> B
  B --> G[Clean the edge colors]
  F --> G
  G --> H[Preview and brushes]
  H --> I[PNG, MOV, WebM or MP4]
```

The models run through ONNX Runtime. Tanggal uses your graphics card when it can and your processor when it can't.

## Build it yourself

You need Windows, [Node.js](https://nodejs.org) 22, [Rust](https://rustup.rs) and the Visual Studio C++ build tools.

```bash
git clone -b feat/app/background-remover https://github.com/ChewieeYodayahh/tanggal
cd tanggal/app
npm ci
npm run vendor
npm run build
```

`npm run vendor` downloads the models, FFmpeg and ONNX Runtime. The installer appears in `src-tauri/target/release/bundle/nsis`.

The code is still on two branches until it is merged into `main`:

| Folder | What is in it | Branch |
|---|---|---|
| `app/ui` | The interface: plain HTML, CSS and JavaScript | [`feat/app/background-remover`](https://github.com/ChewieeYodayahh/tanggal/tree/feat/app/background-remover) |
| `app/src-tauri` | The engine and window: Rust | [`feat/app/background-remover`](https://github.com/ChewieeYodayahh/tanggal/tree/feat/app/background-remover) |
| `site` | The landing page: Next.js | [`feat/web/landing-page`](https://github.com/ChewieeYodayahh/tanggal/tree/feat/web/landing-page) |

## FAQ

**Are my files uploaded?** No. The app has no upload feature and works without internet.

**Is it free?** Yes, and the code is open.

**Why is my video slow?** Every frame is processed. Choose People when the video shows people, because the Anything setting takes much longer.

**Will it work on a Mac?** Not yet.

**Can I open HEIC photos?** Not yet. Convert them to JPG first.

## Contributing

Branch from `dev` as `<type>/<platform>/<short-desc>` and keep one module per pull request. Commits read `type(scope): summary`, where type is feat, fix, update, style, refactor, test, docs or chore. Fill in the pull request template.

## Credits

[IS-Net](https://github.com/xuebinqin/DIS), [Robust Video Matting](https://github.com/PeterL1n/RobustVideoMatting), [rembg](https://github.com/danielgatis/rembg) for the converted IS-Net model, [ONNX Runtime](https://onnxruntime.ai), [FFmpeg](https://ffmpeg.org) and [Tauri](https://tauri.app). Coffee photo by Rachel Michetti (CC0).

## License

[GPL-3.0](LICENSE), because the video model is. Built by [David Jamandre](https://davidjamandre.vercel.app).
