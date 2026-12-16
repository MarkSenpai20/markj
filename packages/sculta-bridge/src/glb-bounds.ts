export interface AssetBounds {
  min: [number, number, number];
  max: [number, number, number];
  size: [number, number, number];
  halfExtents: [number, number, number];
  triangles: number;
  parts: number;
}

interface GltfAccessor {
  min?: number[];
  max?: number[];
  count?: number;
}

interface GltfPrimitive {
  attributes?: Record<string, number>;
  indices?: number;
}

interface GltfJson {
  accessors?: GltfAccessor[];
  meshes?: Array<{ primitives?: GltfPrimitive[] }>;
}

function round4(n: number): number {
  return Math.round(n * 10000) / 10000;
}

/**
 * Pure TypeScript binary GLB header/JSON chunk parser.
 * Extracts exact AABB extents and triangle budgets directly from Sculta 3D .glb files
 * without requiring WebGL or Three.js in headless Node environments.
 */
export function parseGlbBounds(bytes: Uint8Array): AssetBounds {
  if (bytes.byteLength < 20) {
    throw new Error('Invalid GLB: file too small');
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const magic = view.getUint32(0, true);
  if (magic !== 0x46546c67) {
    throw new Error('Invalid GLB: bad magic header');
  }

  const chunk0Length = view.getUint32(12, true);
  const chunk0Type = view.getUint32(16, true);
  if (chunk0Type !== 0x4e4f534a) {
    throw new Error('Invalid GLB: first chunk is not JSON');
  }

  const jsonBytes = bytes.subarray(20, 20 + chunk0Length);
  const gltf = JSON.parse(new TextDecoder().decode(jsonBytes)) as GltfJson;

  const accessors = gltf.accessors ?? [];
  const meshes = gltf.meshes ?? [];

  const min: [number, number, number] = [Infinity, Infinity, Infinity];
  const max: [number, number, number] = [-Infinity, -Infinity, -Infinity];
  let triangles = 0;
  let parts = 0;

  for (const mesh of meshes) {
    for (const prim of mesh.primitives ?? []) {
      parts++;
      const posIdx = prim.attributes?.POSITION;
      if (posIdx !== undefined) {
        const acc = accessors[posIdx];
        if (acc?.min && acc.min.length >= 3 && acc.max && acc.max.length >= 3) {
          for (let i = 0; i < 3; i++) {
            min[i] = Math.min(min[i], acc.min[i]);
            max[i] = Math.max(max[i], acc.max[i]);
          }
        }
        if (prim.indices !== undefined && accessors[prim.indices]?.count) {
          triangles += Math.floor((accessors[prim.indices].count ?? 0) / 3);
        } else if (acc?.count) {
          triangles += Math.floor(acc.count / 3);
        }
      }
    }
  }

  if (!Number.isFinite(min[0])) {
    return {
      min: [-0.5, -0.5, -0.5],
      max: [0.5, 0.5, 0.5],
      size: [1, 1, 1],
      halfExtents: [0.5, 0.5, 0.5],
      triangles,
      parts
    };
  }

  const size: [number, number, number] = [
    round4(Math.max(0.01, max[0] - min[0])),
    round4(Math.max(0.01, max[1] - min[1])),
    round4(Math.max(0.01, max[2] - min[2]))
  ];

  return {
    min: [round4(min[0]), round4(min[1]), round4(min[2])],
    max: [round4(max[0]), round4(max[1]), round4(max[2])],
    size,
    halfExtents: [
      round4(Math.max(0.05, size[0] / 2)),
      round4(Math.max(0.05, size[1] / 2)),
      round4(Math.max(0.05, size[2] / 2))
    ],
    triangles,
    parts
  };
}
