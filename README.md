# MarkJ — Agent-Native 3D Game Engine

**MarkJ** is a lightweight, headless-first, deterministic TypeScript 3D game engine designed specifically for AI coding agents and built to pair directly with **Sculta 3D**.

![MarkJ](/screenshot.png "LIVE Viewer")


## Why MarkJ?

- **Zero-GUI, Pure-Text World State:** Flat, zero-GUID `.markj.json` levels you can `git diff` in a single context window.
- **1000x-Speed Headless Playtesting:** Deterministic 60Hz ECS & AABB physics with zero DOM dependencies—agents verify jumps, gaps, and invariants in ~1ms.
- **Semantic Vision:** Spatial raycasts, surface-gap queries, and contact telemetry as structured JSON so agents debug without burning VLM screenshot tokens.
- **Native Sculta 3D Bridge (MIT-Safe):** Invokes `sculta-3d` out-of-process over stdin and parses binary `.glb` bounds in pure TypeScript to auto-derive colliders—keeping MarkJ MIT-licensed.
- **Web & Mobile Ready:** Runs in the browser via Vite + Three.js with virtual touch controls and Capacitor config for iOS/Android builds.

## Architecture

```text
markj/
├── assets/            # Generated Sculta 3D .glb meshes (auto-hot-reloaded by Studio)
├── packages/
│   ├── core/          # @markj/core — Zero-DOM 60Hz deterministic ECS, AABB physics & playtester
│   ├── sculta-bridge/ # @markj/sculta-bridge — Out-of-process Sculta CLI (stdin) + GLB bounds parser
│   ├── mcp/           # @markj/mcp — 4-tool stdio MCP server (~800 token schema)
│   └── studio/        # @markj/studio — Vite + Three.js GLB Live-Sync + Mobile Touch + Capacitor
├── scenes/            # Flat, zero-GUID, git-diffable .markj.json levels
├── SKILL.md           # Concise rules for AI coding agents
└── AGENTS.md          # Repo conventions for autonomous agents
```

## Quick Start

```bash
npm install
npm test          # Runs deterministic ECS & GLB bounds unit tests
npm run mcp:demo  # Runs a 4-turn headless agent auto-fix loop in the terminal
npm run studio    # Launches 3D Studio with live hot-reload for scenes/ & assets/
```

## Pairing with Sculta 3D (Option 1 — Cross-Platform npm/WASM)

Install `sculta-3d` once globally (no Rust toolchain required):

```bash
npm install -g sculta-3d
```

Export any Sculta model into `markj/assets/` and reference `"glbPath": "assets/flange.glb"` in a scene (or drag & drop the `.glb` onto MarkJ Studio):

```bash
sculta-3d eval --strict --out assets/flange.glb <<'EOF'
flange = box(4, 2, 0.4) | mat("brushed_steel", color=(0.55, 0.68, 0.85), metallic=0.9, roughness=0.25)
EOF
```

## Connecting MarkJ + Sculta 3D to an AI Agent (MCP)

Add both servers to Claude Code, Cursor, Gemini CLI, or Antigravity:

```json
{
  "mcpServers": {
    "sculta": {
      "command": "npx",
      "args": ["-y", "-p", "sculta-3d", "sculta-mcp"]
    },
    "markj": {
      "command": "node",
      "args": [
        "./packages/mcp/dist/cli.js",
        "--project",
        ".",
        "--sculta-cli"
      ]
    }
  }
}
```

> Tip: Passing `--project <repo>` (or `--scene <file>`) lets the agent create and switch between any number of games inside `scenes/*.markj.json` by passing `"scene": "maze_puzzle"` to any MCP tool—no config edits required.

## Packaging for Mobile (iOS / Android via Capacitor)

```bash
npm run studio:build
cd packages/studio
npx cap add android
npx cap add ios
npx cap sync
```
