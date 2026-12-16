import * as THREE from 'three';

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

function parseTuple(raw: string): number[] | null {
  const m = raw.trim().match(/^\(([^)]+)\)$/);
  if (!m) return null;
  return m[1].split(',').map(v => parseFloat(v.trim()));
}

function parseCall(expr: string): { name: string; nums: number[]; kwargs: Record<string, string>; firstRaw?: string } {
  const idx = expr.indexOf('(');
  if (idx <= 0 || !expr.endsWith(')')) {
    return { name: 'box', nums: [1, 1, 1], kwargs: {} };
  }
  const name = expr.slice(0, idx).trim();
  const inner = expr.slice(idx + 1, -1).trim();
  const tokens = inner ? splitTopLevel(inner, ',') : [];
  const nums: number[] = [];
  const kwargs: Record<string, string> = {};

  for (const tok of tokens) {
    let eq = -1;
    let d = 0;
    let q: string | null = null;
    for (let i = 0; i < tok.length; i++) {
      const c = tok[i];
      if (q) { if (c === q) q = null; continue; }
      if (c === '"' || c === "'") { q = c; continue; }
      if (c === '(' || c === '[') d++;
      else if (c === ')' || c === ']') d--;
      else if (c === '=' && d === 0) { eq = i; break; }
    }
    if (eq > 0) {
      kwargs[tok.slice(0, eq).trim()] = tok.slice(eq + 1).trim();
    } else {
      const n = parseFloat(tok);
      if (!Number.isNaN(n)) nums.push(n);
    }
  }
  return { name, nums, kwargs, firstRaw: tokens[0] };
}

function createPrimitiveMesh(call: ReturnType<typeof parseCall>, mat: THREE.MeshStandardMaterial): THREE.Mesh {
  const p = call.nums;
  let geo: THREE.BufferGeometry;
  if (call.name === 'cyl' || call.name === 'cylinder') {
    geo = new THREE.CylinderGeometry(p[0] ?? 0.5, p[0] ?? 0.5, p[1] ?? 1, 24);
  } else if (call.name === 'sphere') {
    geo = new THREE.SphereGeometry(p[0] ?? 0.5, 24, 18);
  } else if (call.name === 'cone') {
    geo = new THREE.ConeGeometry(p[0] ?? 0.5, p[1] ?? 1, 24);
  } else if (call.name === 'torus') {
    geo = new THREE.TorusGeometry(p[0] ?? 0.5, p[1] ?? 0.14, 16, 32);
  } else if (call.name === 'capsule') {
    geo = new THREE.CapsuleGeometry(p[0] ?? 0.35, p[1] ?? 0.8, 8, 16);
  } else {
    const w = p[0] ?? 1;
    geo = new THREE.BoxGeometry(w, p[1] ?? w, p[2] ?? w);
  }

  const mesh = new THREE.Mesh(geo, mat);
  mesh.castShadow = true;
  mesh.receiveShadow = true;

  if (call.kwargs.at) {
    const at = parseTuple(call.kwargs.at);
    if (at) mesh.position.set(at[0] || 0, at[1] || 0, at[2] || 0);
  }
  return mesh;
}

export function buildScultaGroup(script: string): { group: THREE.Group; halfExtents: [number, number, number] } {
  const cleaned = script
    .split('\n')
    .map(l => l.replace(/#.*$/, '').trim())
    .filter(Boolean)
    .join(' ')
    .replace(/^[a-zA-Z_][a-zA-Z0-9_]*\s*=\s*/, '');

  const stages = splitTopLevel(cleaned || 'box(1, 1, 1)', '|');
  const root = new THREE.Group();
  let mat = new THREE.MeshStandardMaterial({ color: 0x9fb8d4, metalness: 0.45, roughness: 0.42 });

  root.add(createPrimitiveMesh(parseCall(stages[0]), mat));

  for (let i = 1; i < stages.length; i++) {
    const call = parseCall(stages[i]);
    if (call.name === 'mat') {
      const col = call.kwargs.color ? parseTuple(call.kwargs.color) : null;
      const em = call.kwargs.emissive ? parseTuple(call.kwargs.emissive) : null;
      const metalness = call.kwargs.metallic ? parseFloat(call.kwargs.metallic) : 0.45;
      const roughness = call.kwargs.roughness ? parseFloat(call.kwargs.roughness) : 0.4;
      mat = new THREE.MeshStandardMaterial({
        color: col ? new THREE.Color(col[0], col[1], col[2]) : mat.color.clone(),
        metalness: Number.isNaN(metalness) ? 0.45 : metalness,
        roughness: Number.isNaN(roughness) ? 0.4 : roughness,
        emissive: em ? new THREE.Color(em[0], em[1], em[2]) : new THREE.Color(0x000000),
        emissiveIntensity: em ? 1.2 : 0
      });
      root.traverse(obj => {
        if ((obj as THREE.Mesh).isMesh && !obj.userData.lockedMat) {
          (obj as THREE.Mesh).material = mat;
        }
      });
    } else if (call.name === 'union' && call.firstRaw) {
      const sub = buildScultaGroup(call.firstRaw);
      const hasSubMat = call.firstRaw.includes('mat(');
      sub.group.traverse(obj => {
        if ((obj as THREE.Mesh).isMesh) {
          if (hasSubMat) obj.userData.lockedMat = true;
          else (obj as THREE.Mesh).material = mat;
        }
      });
      root.add(sub.group);
    }
  }

  root.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(root);
  const size = new THREE.Vector3();
  const center = new THREE.Vector3();
  box.getSize(size);
  box.getCenter(center);
  root.children.forEach(c => c.position.sub(center));
  root.updateMatrixWorld(true);

  return {
    group: root,
    halfExtents: [
      Math.max(0.05, Number((size.x / 2).toFixed(4))),
      Math.max(0.05, Number((size.y / 2).toFixed(4))),
      Math.max(0.05, Number((size.z / 2).toFixed(4)))
    ]
  };
}
