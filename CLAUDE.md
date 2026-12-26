# Tanggal

Offline background remover for Windows, plus its landing page. Read `DESIGN.md` before changing any interface.

## Layout
- `app/ui`: plain HTML, CSS and JS. No build step. `app.js` talks to Rust with `invoke`.
- `app/src-tauri/src/engine.rs`: both models and all pixel work.
- `app/src-tauri/src/video.rs`: FFmpeg in, frames through the engine, FFmpeg out.
- `app/src-tauri/src/main.rs`: window, dialogs and commands.
- `site`: Next.js landing page on Vercel (project `tanggal`, root directory `site`).

## Commands
Run these in `app`:
- `npm ci && npm run vendor`: downloads models, FFmpeg and ONNX Runtime. They are not in git.
- `npm run dev`: opens the app.
- `npm test`: tests the engine.
- `npm run build && npm run test:window`: tests the real window. On Linux it needs `cargo install tauri-driver`.

Run these in `site`: `npm run dev`, `npm run build`.

## Rules
- Follow Syncra's GitHub rules: branch from `dev` as `<type>/<platform>/<short-desc>`, one module per branch and pull request, commits as `type(scope): summary`, and fill in the pull request template. Never commit to `main` or `dev` directly.
- No explanatory comments in code files.
- Ponytail: the smallest change that fully works. No new dependency for a few lines.
- Everything runs on the user's PC. Do not add uploads, accounts or tracking to the app.
- Never overwrite a user's original file. Unfinished videos are deleted.
- The license stays GPL-3.0 while `rvm.onnx` is used.
- Study competitors from their public pages only. No copied code, models, artwork or wording. See `docs/rea-canva.md`.

## Graphify
`graphify-out/GRAPH_REPORT.md` maps the code. Read it before exploring widely. Refresh it with `graphify update .` after larger changes.

## Release
Push a tag such as `v0.1.1`, or publish a pre-release with that tag on GitHub. GitHub Actions builds on Windows, installs the app, tests it, and publishes `Tanggal-Setup.exe`. Update the version in `Cargo.toml` and `tauri.conf.json` first.

## Known gaps
- The installer is not code-signed, so SmartScreen warns.
- "Anything" videos take seconds per frame without a graphics card.
- HEIC photos do not open.
- The brushes work on photos only.
