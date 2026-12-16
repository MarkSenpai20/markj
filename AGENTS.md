# MarkJ Repository Guidelines for Autonomous Agents

- **Pure Core Mandate:** `@markj/core` must NEVER import browser/DOM APIs or Three.js. It must remain 100% deterministic in Node.js and browsers.
- **License Isolation:** Keep `@markj/sculta-bridge` strictly out-of-process when invoking `sculta-3d` so MarkJ stays MIT-licensed alongside Sculta 3D's GPL-3.0 license.
- **Testing:** Run `npm test` after any change to `packages/core` or `packages/sculta-bridge`.
- **Verification:** Run `npm run mcp:demo` to verify the end-to-end 4-tool agent loop.
