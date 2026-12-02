# markdown-live-server

![Vibe-Coded](https://img.shields.io/badge/Pure-vibe%20coded-FFD60A?style=for-the-badge&labelColor=222)

Live-preview server for Markdown, like `live-server` but for `.md` — built with **Bun**.

## Setup

```bash
cd markdown-live-server
bun install
bun link
# After link you can directly run globally
mdlive (From anywhere in the terminal)
```

## Run

```bash
# Serve current dir on port 3000
bun run server.ts

# Serve a specific dir + port (e.g. your notes/repo)
bun run server.ts ../fazle-rabbi-dev 3000

# Hot-restart server itself on edit
bun --hot run server.ts ../fazle-rabbi-dev 3000
```

Then open **http://localhost:3000**.

## What it does

- `GET /` → renders `README.md`/`index.md` if present, else directory listing
- `GET /*.md` → rendered HTML with GitHub-ish styling (light + dark)
- Any other file → served statically (so images linked from markdown work)
- File save → all browsers auto-reload via WebSocket (`/__reload`)
