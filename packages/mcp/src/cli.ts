#!/usr/bin/env node
import path from 'node:path';
import { MarkJMcpEngine, startStdioMcpServer } from './server.js';

async function runDemo(): Promise<void> {
  const demoScene = path.resolve(process.cwd(), 'scenes/gap_verification.markj.json');
  const engine = await MarkJMcpEngine.fromFile(demoScene, { useScultaCli: false });
  // Keep demo non-destructive on disk
  const memEngine = new MarkJMcpEngine(engine.world.toJSON(), { scenePath: null });

  console.log('\n=== MarkJ Headless Agent Verification Demo ===\n');

  const t1 = await memEngine.handleToolCall('sim_step', {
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
  console.log('[Turn 1 · sim_step baseline]', JSON.stringify(t1, null, 2));

  const t2 = await memEngine.handleToolCall('sim_inspect', {
    entityId: 'player',
    measureGap: ['start_pad', 'goal_pad']
  });
  console.log('\n[Turn 2 · sim_inspect gap]', JSON.stringify(t2, null, 2));

  const t3 = await memEngine.handleToolCall('scene_tx', {
    ops: [
      {
        op: 'upsert',
        entity: {
          id: 'bridge_pad',
          tag: 'ground',
          body: 'static',
          pos: [0.6, 0.35, 0],
          scultaPipe: 'box(3.2, 0.42, 2.5) | union(box(3.3, 0.1, 2.6, at=(0,0.22,0)))'
        }
      }
    ]
  });
  console.log('\n[Turn 3 · scene_tx bridge]', JSON.stringify(t3, null, 2));

  const t4 = await memEngine.handleToolCall('sim_step', {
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
  console.log('\n[Turn 4 · sim_step verified]', JSON.stringify(t4, null, 2));
}

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  if (args.includes('--demo')) {
    await runDemo();
    return;
  }

  const sceneIdx = args.indexOf('--scene');
  const scenePath = sceneIdx >= 0 && args[sceneIdx + 1]
    ? path.resolve(process.cwd(), args[sceneIdx + 1])
    : null;
  const projectIdx = args.indexOf('--project');
  const projectRoot = projectIdx >= 0 && args[projectIdx + 1]
    ? path.resolve(process.cwd(), args[projectIdx + 1])
    : null;
  const useScultaCli = args.includes('--sculta-cli') || process.env.MARKJ_SCULTA_CLI === '1';

  const engine = scenePath
    ? await MarkJMcpEngine.fromFile(scenePath, { useScultaCli })
    : await MarkJMcpEngine.fromProject(projectRoot ?? process.cwd(), { useScultaCli });

  startStdioMcpServer(engine);
}

main().catch(err => {
  console.error('[markj-mcp] Fatal:', err);
  process.exit(1);
});
