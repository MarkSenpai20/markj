import test from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import { mkdtemp, rm } from 'node:fs/promises';
import { MarkJMcpEngine } from './server.js';

test('MCP multi-scene workflow creates, switches, and simulates distinct scenes cleanly', async () => {
  const tmpRoot = await mkdtemp(path.join(os.tmpdir(), 'markj-mcp-'));
  try {
    const engine = await MarkJMcpEngine.fromProject(tmpRoot, { useScultaCli: false });

    // 1. Create a brand-new maze scene purely via scene_tx
    const createRes = await engine.handleToolCall('scene_tx', {
      scene: 'mini_maze',
      resetScene: true,
      gravity: -24,
      ops: [
        { op: 'upsert', entity: { id: 'floor', tag: 'ground', body: 'static', pos: [0, -0.5, 0], scultaPipe: 'box(12, 1, 12)' } },
        { op: 'upsert', entity: { id: 'player', tag: 'player', body: 'dynamic', pos: [-2, 0.7, 0], scultaPipe: 'box(0.8, 1.0, 0.8)', controller: { type: 'platformer', speed: 6.5, jumpForce: 10.5 } } },
        { op: 'upsert', entity: { id: 'trophy', tag: 'goal', body: 'trigger', pos: [2.2, 0.6, 0], scultaPipe: 'box(1.0, 1.0, 1.0)' } }
      ]
    });
    assert.equal(createRes.ok, true);
    assert.equal(createRes.scene, 'mini_maze.markj.json');
    assert.equal(createRes.entityCount, 3);

    // 2. Verify headless simulation passes on mini_maze
    const simRes = await engine.handleToolCall('sim_step', {
      scene: 'mini_maze',
      frames: 90,
      inputs: [{ from: 0, to: 85, keys: ['KeyD'] }],
      invariants: [
        { label: 'No fall', mode: 'always', check: 'y > -1.0' },
        { label: 'Reached trophy', mode: 'eventually', check: 'overlap:trophy' }
      ]
    });
    assert.equal(simRes.ok, true);
    assert.equal(simRes.scene, 'mini_maze.markj.json');

    // 3. Create a second independent scene
    const secondRes = await engine.handleToolCall('scene_tx', {
      scene: 'second_game',
      resetScene: true,
      ops: [
        { op: 'upsert', entity: { id: 'pad', tag: 'ground', body: 'static', pos: [0, 0, 0], scultaPipe: 'box(4, 1, 4)' } }
      ]
    });
    assert.equal(secondRes.scene, 'second_game.markj.json');
    assert.equal(secondRes.entityCount, 1);

    // 4. Switch back to mini_maze via sim_inspect and verify availableScenes lists both
    const inspectRes = await engine.handleToolCall('sim_inspect', { scene: 'mini_maze' });
    assert.equal(inspectRes.activeScene, 'mini_maze.markj.json');
    assert.equal(inspectRes.entityCount, 3);
    assert.deepEqual(inspectRes.availableScenes, ['mini_maze.markj.json', 'second_game.markj.json']);
  } finally {
    await rm(tmpRoot, { recursive: true, force: true });
  }
});
