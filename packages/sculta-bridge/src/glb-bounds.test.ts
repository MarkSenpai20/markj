import test from 'node:test';
import assert from 'node:assert/strict';
import { parseGlbBounds } from './glb-bounds.js';
import { estimateScultaPipeBounds } from './pipe-bounds.js';
import { compileScultaAsset } from './cli-bridge.js';

function createMockGlb(min: number[], max: number[], triCount: number): Uint8Array {
  const json = JSON.stringify({
    asset: { version: '2.0' },
    accessors: [
      { min, max, count: triCount * 3 }
    ],
    meshes: [
      { primitives: [{ attributes: { POSITION: 0 } }] }
    ]
  });
  const encoded = new TextEncoder().encode(json);
  const paddedLen = Math.ceil(encoded.byteLength / 4) * 4;
  const totalLen = 20 + paddedLen;
  const buf = new Uint8Array(totalLen);
  const view = new DataView(buf.buffer);

  view.setUint32(0, 0x46546c67, true); // 'glTF'
  view.setUint32(4, 2, true);          // version 2
  view.setUint32(8, totalLen, true);   // total length
  view.setUint32(12, paddedLen, true); // chunk0 length
  view.setUint32(16, 0x4e4f534a, true);// 'JSON'
  buf.set(encoded, 20);
  for (let i = 20 + encoded.byteLength; i < totalLen; i++) buf[i] = 0x20;
  return buf;
}

test('parseGlbBounds extracts exact AABB extents and triangles from binary GLB', () => {
  const glb = createMockGlb([-1.5, -0.5, -2.0], [1.5, 0.5, 2.0], 120);
  const bounds = parseGlbBounds(glb);
  assert.deepEqual(bounds.size, [3, 1, 4]);
  assert.deepEqual(bounds.halfExtents, [1.5, 0.5, 2]);
  assert.equal(bounds.triangles, 120);
});

test('estimateScultaPipeBounds computes compound union AABB bounds', () => {
  const bounds = estimateScultaPipeBounds(
    'box(3.2, 0.42, 2.5) | union(box(3.3, 0.1, 2.6, at=(0,0.22,0)))'
  );
  assert.equal(bounds.size[0], 3.3);
  assert.equal(bounds.size[2], 2.6);
  assert.equal(bounds.parts, 2);
});

test('compileScultaAsset gracefully falls back to pipe estimator when external CLI is unavailable', async () => {
  const res = await compileScultaAsset({
    script: 'box(2, 1, 3)',
    outGlbPath: './.cache/nonexistent_test.glb',
    useExternalCli: true,
    cliCommand: 'nonexistent-sculta-binary-xyz'
  });
  assert.equal(res.source, 'pipe-estimator');
  assert.deepEqual(res.bounds.halfExtents, [1, 0.5, 1.5]);
  assert.ok(res.note);
});
