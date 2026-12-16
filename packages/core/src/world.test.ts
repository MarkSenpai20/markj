import test from 'node:test';
import assert from 'node:assert/strict';
import { MarkJWorld } from './world.js';
import type { MarkJScene } from './types.js';

const GAP_SCENE: MarkJScene = {
  schemaVersion: 'markj/1.0',
  name: 'gap_test',
  gravity: -24,
  fixedHz: 60,
  entities: [
    { id: 'start_pad', tag: 'ground', body: 'static', pos: [-5.2, -0.4, 0], halfExtents: [2.45, 0.46, 1.65] },
    { id: 'goal_pad', tag: 'ground', body: 'static', pos: [6.4, -0.4, 0], halfExtents: [2.45, 0.46, 1.65] },
    {
      id: 'player',
      tag: 'player',
      body: 'dynamic',
      pos: [-6.0, 0.85, 0],
      halfExtents: [0.38, 0.53, 0.38],
      controller: { type: 'platformer', speed: 6.8, jumpForce: 11.4 }
    },
    { id: 'goal_beacon', tag: 'goal', body: 'trigger', pos: [7.2, 1.05, 0], halfExtents: [0.66, 0.9, 0.66] }
  ]
};

test('MarkJWorld simulation is bit-deterministic across identical rollouts', () => {
  const a = new MarkJWorld(GAP_SCENE);
  const b = new MarkJWorld(GAP_SCENE);

  const req = {
    frames: 150,
    inputs: [
      { from: 0, to: 140, keys: ['KeyD'] },
      { from: 20, to: 26, keys: ['Space'] }
    ]
  };

  const resA = a.runHeadlessPlaytest(req);
  const resB = b.runHeadlessPlaytest(req);

  assert.deepEqual(resA.finalState, resB.finalState);
  assert.deepEqual(resA.trajectory, resB.trajectory);
});

test('Agent loop: detects broken gap, measures semantically, patches bridge, and verifies pass', () => {
  const world = new MarkJWorld(GAP_SCENE);

  // 1. Baseline playtest fails because gap is 6.7m wide
  const baseline = world.runHeadlessPlaytest({
    frames: 160,
    inputs: [
      { from: 0, to: 155, keys: ['KeyD'] },
      { from: 26, to: 32, keys: ['Space'] }
    ],
    invariants: [
      { label: 'No void fall', mode: 'always', check: 'y > -2.0' },
      { label: 'Reached goal', mode: 'eventually', check: 'overlap:goal_beacon' }
    ]
  });
  assert.equal(baseline.ok, false);

  // 2. Semantic spatial gap measurement
  const gap = world.measureGap('start_pad', 'goal_pad');
  assert.ok('surfaceGap' in gap);
  assert.ok(gap.surfaceGap > 6.0);

  // 3. Agent patches a stepping bridge via scene_tx
  world.applyTx([
    {
      op: 'upsert',
      entity: {
        id: 'bridge_pad',
        tag: 'ground',
        body: 'static',
        pos: [0.6, 0.35, 0],
        halfExtents: [1.65, 0.27, 1.3]
      }
    }
  ]);

  // 4. Re-verify headlessly -> all invariants pass
  const verified = world.runHeadlessPlaytest({
    frames: 210,
    inputs: [
      { from: 0, to: 115, keys: ['KeyD'] },
      { from: 15, to: 20, keys: ['Space'] },
      { from: 70, to: 76, keys: ['Space'] }
    ],
    invariants: [
      { label: 'No void fall', mode: 'always', check: 'y > -2.0' },
      { label: 'Reached goal', mode: 'eventually', check: 'overlap:goal_beacon' }
    ]
  });
  assert.equal(verified.ok, true, JSON.stringify(verified.invariants));
});

test('Patrol controller preserves authored rotation unless faceVelocity is enabled', () => {
  const world = new MarkJWorld({
    entities: [
      {
        id: 'sliding_gate',
        tag: 'gate',
        body: 'kinematic',
        pos: [0, 1, 0],
        rot: [0, 1.5708, 0],
        halfExtents: [0.28, 1.0, 1.1],
        controller: { type: 'patrol', from: [0, 1, 0], to: [0, 1, 4], speed: 1.5 }
      }
    ]
  });

  for (let i = 0; i < 30; i++) world.step();
  const gate = world.entities.get('sliding_gate')!;
  assert.equal(gate.rot[1], 1.5708);
});
