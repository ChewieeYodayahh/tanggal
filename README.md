# Tanggal

Free, offline background remover for photos and videos on Windows. *Tanggal* is Tagalog for "remove" or "peel off".

- `app/` is the Windows app: Rust, Tauri, ONNX Runtime and FFmpeg.
- `site/` is the landing page: Next.js on Vercel.

## Branches
`main` is the default. `dev` is for testing pull requests. Every module gets its own branch from `dev`, named `<type>/<platform>/<short-desc>`, and its own pull request.

Commits read `type(scope): summary`, where type is feat, fix, update, style, refactor, test, docs or chore.

## License
GPL-3.0. The video model, Robust Video Matting, is GPL-3.0, so the app is too.
