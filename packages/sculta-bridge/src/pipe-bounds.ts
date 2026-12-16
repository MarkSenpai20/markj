import type { AssetBounds } from './glb-bounds.js';

function round4(n: number): number {
  return Math.round(n * 10000) / 10000;
}

function splitTopLevel(str: string, delim: string): string[] {
  const out: string[] = [];
  let depth = 0;
  let quote: string | null = null;
  let cur = '';
  for (let i = 0; i < str.length; i++) {
    const ch = str[i];
    if (quote) {
      cur += ch;
      if (ch === quote && str[i - 1] !== '\\') quote = null;
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      cur += ch;
      continue;
    }
    if (ch === '(' || ch === '[') depth++;
    else if (ch === ')' || ch === ']') depth--;

    if (ch === delim && depth === 0) {
      out.push(cur.trim());
      cur = '';
    } else {
      cur += ch;
    }
  }
  if (cur.trim()) out.push(cur.trim());
  return out;
}

function extractPrimitiveBounds(expr: string): { min: [number, number, number]; max: [number, number, number] } | null {
  const idx = expr.indexOf('(');
  if (idx <= 0 || !expr.endsWith(')')) return null;
  const fn = expr.slice(0, idx).trim();
  const inner = expr.slice(idx + 1, -1).trim();
  const tokens = splitTopLevel(inner, ',');

  const nums: number[] = [];
  let offset: [number, number, number] = [0, 0, 0];

  for (const tok of tokens) {
    const atMatch = tok.match(/^at\s*=\s*\(([^)]+)\)$/);
    if (atMatch) {
      const vals = atMatch[1].split(',').map(v => parseFloat(v.trim()));
      offset = [vals[0] || 0, vals[1] || 0, vals[2] || 0];
    } else if (!tok.includes('=')) {
      const n = parseFloat(tok);
      if (!Number.isNaN(n)) nums.push(n);
    }
  }

  let hx = 0.5;
  let hy = 0.5;
  let hz = 0.5;

  if (fn === 'box') {
    const w = nums[0] ?? 1;
    const h = nums[1] ?? w;
    const d = nums[2] ?? w;
    hx = w / 2;
    hy = h / 2;
    hz = d / 2;
  } else if (fn === 'cyl' || fn === 'cylinder' || fn === 'cone') {
    const r = nums[0] ?? 0.5;
    const h = nums[1] ?? 1;
    hx = r;
    hy = h / 2;
    hz = r;
  } else if (fn === 'sphere') {
    const r = nums[0] ?? 0.5;
    hx = r;
    hy = r;
    hz = r;
  } else if (fn === 'torus') {
    const r = nums[0] ?? 0.5;
    const tube = nums[1] ?? 0.14;
    hx = r + tube;
    hy = r + tube;
    hz = tube;
  } else if (fn === 'capsule') {
    const r = nums[0] ?? 0.35;
    const h = nums[1] ?? 0.8;
    hx = r;
    hy = h / 2 + r;
    hz = r;
  } else {
    return null;
  }

  return {
    min: [offset[0] - hx, offset[1] - hy, offset[2] - hz],
    max: [offset[0] + hx, offset[1] + hy, offset[2] + hz]
  };
}

/**
 * Lightweight static AABB estimator for Sculta-Pipe expressions.
 * Provides instant sub-millisecond collider bounds even when external `sculta-3d` CLI is not invoked.
 */
export function estimateScultaPipeBounds(script: string): AssetBounds {
  const cleaned = script
    .split('\n')
    .map(l => l.replace(/#.*$/, '').trim())
    .filter(Boolean)
    .join(' ')
    .replace(/^[a-zA-Z_][a-zA-Z0-9_]*\s*=\s*/, '');

  const stages = splitTopLevel(cleaned, '|');
  const min: [number, number, number] = [Infinity, Infinity, Infinity];
  const max: [number, number, number] = [-Infinity, -Infinity, -Infinity];
  let parts = 0;

  const include = (b: { min: [number, number, number]; max: [number, number, number] } | null) => {
    if (!b) return;
    parts++;
    for (let i = 0; i < 3; i++) {
      min[i] = Math.min(min[i], b.min[i]);
      max[i] = Math.max(max[i], b.max[i]);
    }
  };

  if (stages[0]) {
    include(extractPrimitiveBounds(stages[0]));
  }

  for (let i = 1; i < stages.length; i++) {
    const st = stages[i];
    if (st.startsWith('union(') && st.endsWith(')')) {
      const inner = st.slice('union('.length, -1).trim();
      const subStages = splitTopLevel(inner, '|');
      if (subStages[0]) {
        include(extractPrimitiveBounds(subStages[0]));
      }
    }
  }

  if (!Number.isFinite(min[0])) {
    return {
      min: [-0.5, -0.5, -0.5],
      max: [0.5, 0.5, 0.5],
      size: [1, 1, 1],
      halfExtents: [0.5, 0.5, 0.5],
      triangles: 12,
      parts: 1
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
    triangles: parts * 24,
    parts
  };
}
