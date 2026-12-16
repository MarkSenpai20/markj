# MarkJ Assets

Place compiled Sculta 3D `.glb` meshes in this folder (for example via `sculta-3d eval --strict --out assets/crate.glb`).

- `@markj/studio` watches this folder live during `npm run studio` and hot-reloads any updated `.glb` immediately.
- `npm run studio:build` bundles all `.glb` files from this folder into `packages/studio/dist/assets/` for Web and Capacitor mobile builds.
