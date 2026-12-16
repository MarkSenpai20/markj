# MarkJ Agent Skill Guide

You are operating **MarkJ**, a deterministic 60Hz headless 3D game engine paired with **Sculta 3D**.

## The 4-Tool Loop

1. **`sim_step`**: Run N headless 60Hz frames with scripted inputs and invariant assertions (`y > -2.0`, `overlap:goal_beacon`). Always verify gameplay headlessly before asking a human to play.
2. **`sim_inspect`**: Read exact entity coordinates, velocities, contacts, raycasts, surface-to-surface `measureGap` distances, and `availableScenes`. Never guess distances visually.
3. **`scene_tx`**: Apply declarative `upsert` / `remove` operations to `.markj.json`. Pass `scene: "my_game"` (and `resetScene: true` for a brand-new level) to create or switch scenes on the fly. Attach `scultaPipe` scripts (with `compileGlb: true` to invoke `sculta-3d`) or `glbPath` models; omit `halfExtents` to auto-derive exact AABB colliders.
4. **`sim_render`**: Request visual framing metadata or capture a frame only when checking aesthetics.

## Multi-Scene Workflow

- Every tool (`scene_tx`, `sim_step`, `sim_inspect`, `sim_render`) accepts an optional `scene` argument (e.g. `"maze_puzzle"` or `"maze_puzzle.markj.json"`) resolved inside `scenes/`.
- To create a brand-new game without editing MCP configs, call `scene_tx` with `{ "scene": "my_game", "resetScene": true, "ops": [...] }`. Studio will auto-detect and switch to the new scene live.

## Rules

- Keep scenes flat, readable, and free of opaque GUIDs.
- Use meters and Y-up coordinates (gravity default: `-24 m/s^2`).
- `scultaPipe` primitives use Y-up order: `box(width_X, height_Y, depth_Z)` matching `[halfExtents[0]*2, halfExtents[1]*2, halfExtents[2]*2]`.
- Physics colliders are axis-aligned (`halfExtents` in world X/Y/Z). When rotating a mesh 90° around Y, swap `halfExtents[0]` and `halfExtents[2]`.
- `patrol` preserves authored `rot` by default (pass `"faceVelocity": true` only for entities that should turn toward their velocity).
- Every gameplay change MUST be proven with a passing `sim_step` rollout.
