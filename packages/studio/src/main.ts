import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MarkJWorld, type MarkJEntity, type MarkJScene } from '@markj/core';
import { buildScultaGroup } from './sculta-mesh.js';

const FALLBACK_SCENE: MarkJScene = {
  schemaVersion: 'markj/1.0',
  name: 'platformer_gap_verification',
  gravity: -24,
  fixedHz: 60,
  entities: [
    {
      id: 'start_pad',
      tag: 'ground',
      body: 'static',
      pos: [-5.2, -0.4, 0],
      halfExtents: [2.45, 0.46, 1.65],
      scultaPipe: 'box(4.8, 0.8, 3.2) | mat("slate", color=(0.24, 0.30, 0.42), metallic=0.6, roughness=0.45) | union(box(4.9, 0.12, 3.3, at=(0,0.4,0)) | mat("cyan", color=(0.15, 0.65, 0.92), metallic=0.8, roughness=0.25))'
    },
    {
      id: 'goal_pad',
      tag: 'ground',
      body: 'static',
      pos: [6.4, -0.4, 0],
      halfExtents: [2.45, 0.46, 1.65],
      scultaPipe: 'box(4.8, 0.8, 3.2) | mat("slate", color=(0.24, 0.30, 0.42), metallic=0.6, roughness=0.45) | union(box(4.9, 0.12, 3.3, at=(0,0.4,0)) | mat("emerald", color=(0.08, 0.78, 0.52), metallic=0.8, roughness=0.25))'
    },
    {
      id: 'player',
      tag: 'player',
      body: 'dynamic',
      pos: [-6.0, 0.85, 0],
      halfExtents: [0.38, 0.53, 0.38],
      scultaPipe: 'box(0.76, 1.05, 0.72) | mat("mech", color=(0.86, 0.92, 0.98), metallic=0.55, roughness=0.28) | union(box(0.58, 0.24, 0.24, at=(0,0.22,0.34)) | mat("visor", color=(0.1, 0.88, 1.0), emissive=(0.1, 0.75, 0.95)))',
      controller: { type: 'platformer', speed: 6.8, jumpForce: 11.4 }
    },
    {
      id: 'goal_beacon',
      tag: 'goal',
      body: 'trigger',
      pos: [7.2, 1.05, 0],
      halfExtents: [0.66, 0.9, 0.66],
      scultaPipe: 'torus(0.55, 0.11) | mat("ring", color=(0.12, 0.95, 0.62), emissive=(0.08, 0.7, 0.45)) | union(cyl(0.14, 1.4, at=(0,-0.2,0)) | mat("core", color=(0.85, 1.0, 0.95)))',
      controller: { type: 'spinner', rate: 2.2 }
    }
  ]
};

// Setup Three.js Viewport
const container = document.getElementById('viewport')!;
const scene = new THREE.Scene();
scene.background = new THREE.Color(0x090c12);
scene.fog = new THREE.FogExp2(0x090c12, 0.02);

const camera = new THREE.PerspectiveCamera(50, window.innerWidth / window.innerHeight, 0.1, 180);
camera.position.set(1.2, 6.2, 13.5);

const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.12;
container.appendChild(renderer.domElement);

const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;
controls.target.set(0.5, 0.8, 0);

scene.add(new THREE.HemisphereLight(0xcbe8ff, 0x162033, 0.85));
const sun = new THREE.DirectionalLight(0xffffff, 2.2);
sun.position.set(12, 20, 12);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
sun.shadow.camera.near = 1;
sun.shadow.camera.far = 64;
const shadowExtent = 18;
sun.shadow.camera.left = -shadowExtent;
sun.shadow.camera.right = shadowExtent;
sun.shadow.camera.top = shadowExtent;
sun.shadow.camera.bottom = -shadowExtent;
sun.shadow.bias = -0.0006;
sun.shadow.normalBias = 0.02;
scene.add(sun);

const rim = new THREE.DirectionalLight(0x38bdf8, 0.65);
rim.position.set(-10, 6, -8);
scene.add(rim);

const grid = new THREE.GridHelper(48, 48, 0x26354d, 0x141c2b);
grid.position.y = -2.2;
scene.add(grid);

// ECS World + Decoupled Mesh & GLB Loader Registry
const gltfLoader = new GLTFLoader();
const droppedGlbCache = new Map<string, { group: THREE.Group; halfExtents: [number, number, number] }>();

let activeSceneFile = 'gap_verification.markj.json';
let snapshot: MarkJScene = structuredClone(FALLBACK_SCENE);
let world = new MarkJWorld(snapshot);
const meshMap = new Map<string, THREE.Group>();
const aabbMap = new Map<string, THREE.LineSegments>();
let trajectoryLine: THREE.Line | null = null;
let showAabbs = true;
let isPlaying = false;
let syncVersion = 0;

function normalizeLoadedGltf(root: THREE.Object3D): { group: THREE.Group; halfExtents: [number, number, number] } {
  root.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(root);
  const size = new THREE.Vector3();
  const center = new THREE.Vector3();
  box.getSize(size);
  box.getCenter(center);

  const wrapper = new THREE.Group();
  root.position.sub(center);
  root.traverse(obj => {
    if ((obj as THREE.Mesh).isMesh) {
      obj.castShadow = true;
      obj.receiveShadow = true;
    }
  });
  wrapper.add(root);
  wrapper.updateMatrixWorld(true);

  return {
    group: wrapper,
    halfExtents: [
      Math.max(0.05, Number((size.x / 2).toFixed(4))),
      Math.max(0.05, Number((size.y / 2).toFixed(4))),
      Math.max(0.05, Number((size.z / 2).toFixed(4)))
    ]
  };
}

function resolveGlbUrl(glbPath: string): string {
  if (/^https?:\/\//.test(glbPath) || glbPath.startsWith('blob:') || glbPath.startsWith('/__markj/')) {
    return glbPath;
  }
  const cleanName = glbPath.replace(/^\.?\/?assets\//, '');
  if (import.meta.env.DEV) {
    return '/__markj/assets/' + encodeURIComponent(cleanName) + '?t=' + Date.now();
  }
  return './assets/' + encodeURIComponent(cleanName);
}

async function buildEntityVisual(ent: MarkJEntity): Promise<{ group: THREE.Group; halfExtents: [number, number, number]; fromGlb: boolean }> {
  if (ent.glbPath) {
    if (droppedGlbCache.has(ent.glbPath)) {
      const cached = droppedGlbCache.get(ent.glbPath)!;
      return { group: cached.group.clone(true), halfExtents: [...cached.halfExtents], fromGlb: true };
    }
    try {
      const url = resolveGlbUrl(ent.glbPath);
      const gltf = await gltfLoader.loadAsync(url);
      const normalized = normalizeLoadedGltf(gltf.scene);
      return { ...normalized, fromGlb: true };
    } catch (err) {
      console.warn('[MarkJ Studio] Could not load GLB "' + ent.glbPath + '", falling back to Sculta-Pipe:', err);
    }
  }
  const built = buildScultaGroup(ent.scultaPipe);
  return { ...built, fromGlb: false };
}

async function syncWorldMeshes(): Promise<void> {
  const version = ++syncVersion;
  const entries = [...world.entities.values()];
  const builtList = await Promise.all(
    entries.map(async ent => ({ ent, visual: await buildEntityVisual(ent) }))
  );

  // Abort if a newer sync started while awaiting GLB fetches
  if (version !== syncVersion) return;

  for (const m of meshMap.values()) scene.remove(m);
  for (const c of aabbMap.values()) scene.remove(c);
  meshMap.clear();
  aabbMap.clear();

  for (const { ent, visual } of builtList) {
    if (visual.fromGlb && ent.halfExtents[0] === 0.5 && ent.halfExtents[1] === 0.5 && ent.halfExtents[2] === 0.5) {
      ent.halfExtents = [...visual.halfExtents];
    } else if (!visual.fromGlb) {
      ent.halfExtents = [...visual.halfExtents];
    }

    visual.group.position.set(...ent.pos);
    visual.group.rotation.set(...ent.rot);
    scene.add(visual.group);
    meshMap.set(ent.id, visual.group);

    const [hx, hy, hz] = ent.halfExtents;
    const wireColor = ent.body === 'dynamic'
      ? 0x10b981
      : ent.body === 'trigger'
        ? 0xa78bfa
        : ent.body === 'kinematic'
          ? 0xf59e0b
          : 0x38bdf8;

    const wire = new THREE.LineSegments(
      new THREE.EdgesGeometry(new THREE.BoxGeometry(hx * 2, hy * 2, hz * 2)),
      new THREE.LineBasicMaterial({ color: wireColor, transparent: true, opacity: 0.45 })
    );
    wire.visible = showAabbs;
    wire.position.set(...ent.pos);
    scene.add(wire);
    aabbMap.set(ent.id, wire);
  }
}

function showTrajectory(pts: [number, number, number][], ok: boolean): void {
  if (trajectoryLine) scene.remove(trajectoryLine);
  const geo = new THREE.BufferGeometry().setFromPoints(pts.map(p => new THREE.Vector3(...p)));
  trajectoryLine = new THREE.Line(geo, new THREE.LineBasicMaterial({ color: ok ? 0x10b981 : 0xf43f5e }));
  scene.add(trajectoryLine);
}

// Toast & Live Sync Badge helpers
const toastEl = document.getElementById('toast')!;
const syncBadge = document.getElementById('sync-badge')!;
const sceneSelect = document.getElementById('scene-select') as HTMLSelectElement;
let toastTimer: number | undefined;

function toast(msg: string): void {
  toastEl.textContent = msg;
  toastEl.classList.add('show');
  window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => toastEl.classList.remove('show'), 2600);
}

function pulseSyncBadge(label: string): void {
  syncBadge.textContent = '● ' + label;
  syncBadge.classList.add('pulse');
  window.setTimeout(() => {
    syncBadge.textContent = '● LIVE';
    syncBadge.classList.remove('pulse');
  }, 1100);
}

// Load scene list & live disk JSON (with static fallback for production/mobile)
async function refreshSceneSelector(): Promise<void> {
  let scenes = ['gap_verification.markj.json', 'arena_patrol.markj.json'];
  if (import.meta.env.DEV) {
    try {
      const res = await fetch('/__markj/scenes');
      if (res.ok) {
        const data = (await res.json()) as { scenes: string[] };
        if (data.scenes.length > 0) scenes = data.scenes;
      }
    } catch {
      // keep defaults
    }
  }

  sceneSelect.innerHTML = '';
  for (const file of scenes) {
    const opt = document.createElement('option');
    opt.value = file;
    opt.textContent = file.replace(/\.markj\.json$/, '');
    sceneSelect.appendChild(opt);
  }
  if (scenes.includes(activeSceneFile)) {
    sceneSelect.value = activeSceneFile;
  } else if (scenes[0]) {
    activeSceneFile = scenes[0];
    sceneSelect.value = activeSceneFile;
  }
}

async function loadSceneFromDisk(file: string, silent = false): Promise<void> {
  activeSceneFile = file;
  const url = import.meta.env.DEV
    ? '/__markj/scene?file=' + encodeURIComponent(file) + '&t=' + Date.now()
    : './scenes/' + encodeURIComponent(file);

  try {
    const res = await fetch(url);
    if (!res.ok) throw new Error('HTTP ' + res.status);
    const parsed = (await res.json()) as MarkJScene;
    snapshot = parsed;
    world = new MarkJWorld(snapshot);
    await syncWorldMeshes();
    if (!silent) toast('Loaded ' + file);
  } catch {
    snapshot = structuredClone(FALLBACK_SCENE);
    world = new MarkJWorld(snapshot);
    await syncWorldMeshes();
  }
}

sceneSelect.addEventListener('change', () => {
  if (trajectoryLine) { scene.remove(trajectoryLine); trajectoryLine = null; }
  void loadSceneFromDisk(sceneSelect.value);
});

// Real-time HMR Hot-Reload whenever an AI agent calls scene_tx or Sculta exports a .glb
if (import.meta.hot) {
  import.meta.hot.on('markj:update', async (payload: { kind: 'scene' | 'asset'; file: string; isNew?: boolean }) => {
    if (payload.kind === 'scene') {
      await refreshSceneSelector();
      if (payload.isNew || payload.file === activeSceneFile) {
        activeSceneFile = payload.file;
        sceneSelect.value = activeSceneFile;
        await loadSceneFromDisk(activeSceneFile, true);
        pulseSyncBadge(payload.isNew ? 'NEW SCENE' : 'SYNCED');
        toast((payload.isNew ? 'Auto-switched to new scene: ' : 'Live synced ') + payload.file);
      }
    } else if (payload.kind === 'asset') {
      await syncWorldMeshes();
      pulseSyncBadge('GLB RELOAD');
      toast('Hot-reloaded Sculta GLB: ' + payload.file);
    }
  });
} else {
  syncBadge.textContent = '● BUNDLE';
}

// Drag-and-Drop .GLB preview directly onto Studio viewport
const dropHint = document.getElementById('drop-hint')!;
window.addEventListener('dragover', e => {
  e.preventDefault();
  dropHint.classList.add('show');
});
window.addEventListener('dragleave', e => {
  if (e.relatedTarget === null) dropHint.classList.remove('show');
});
window.addEventListener('drop', async e => {
  e.preventDefault();
  dropHint.classList.remove('show');
  const file = e.dataTransfer?.files?.[0];
  if (!file || !/\.(glb|gltf)$/i.test(file.name)) return;

  try {
    const buf = await file.arrayBuffer();
    const gltf = await gltfLoader.parseAsync(buf, '');
    const normalized = normalizeLoadedGltf(gltf.scene);
    const key = 'drop://' + file.name + '_' + Date.now();
    droppedGlbCache.set(key, normalized);

    const safeId = file.name.replace(/\.[^.]+$/, '').replace(/[^a-zA-Z0-9_]/g, '_') || 'sculta_mesh';
    world.applyTx([{
      op: 'upsert',
      entity: {
        id: safeId,
        tag: 'sculta_glb',
        body: 'dynamic',
        pos: [0.5, 3.0, 0],
        halfExtents: normalized.halfExtents,
        glbPath: key,
        scultaPipe: '# Dropped Sculta GLB: ' + file.name
      }
    }]);
    snapshot = world.toJSON();
    await syncWorldMeshes();
    toast('Spawned ' + file.name + ' with auto-AABB');
  } catch (err) {
    toast('Failed to parse GLB: ' + (err instanceof Error ? err.message : String(err)));
  }
});

// Input state (Desktop Keyboard + Mobile Touch Joystick)
const keys = new Set<string>();
let touchMoveX = 0;
let touchMoveZ = 0;
let touchJump = false;

window.addEventListener('keydown', e => keys.add(e.code));
window.addEventListener('keyup', e => keys.delete(e.code));

// Touch Controls Setup
const touchWrap = document.getElementById('touch-controls')!;
const isTouchDevice = 'ontouchstart' in window || navigator.maxTouchPoints > 0;
if (!isTouchDevice) touchWrap.classList.add('hidden');

const stickBase = document.getElementById('stick-base')!;
const stickKnob = document.getElementById('stick-knob')!;
let stickPointerId: number | null = null;

function updateStick(clientX: number, clientY: number): void {
  const rect = stickBase.getBoundingClientRect();
  const cx = rect.left + rect.width / 2;
  const cy = rect.top + rect.height / 2;
  const maxR = rect.width * 0.36;
  let dx = clientX - cx;
  let dy = clientY - cy;
  const dist = Math.hypot(dx, dy);
  if (dist > maxR) {
    dx = (dx / dist) * maxR;
    dy = (dy / dist) * maxR;
  }
  stickKnob.style.transform = 'translate(' + dx + 'px, ' + dy + 'px)';
  touchMoveX = dx / maxR;
  touchMoveZ = dy / maxR;
}

stickBase.addEventListener('pointerdown', e => {
  stickPointerId = e.pointerId;
  stickBase.setPointerCapture(e.pointerId);
  updateStick(e.clientX, e.clientY);
});
stickBase.addEventListener('pointermove', e => {
  if (e.pointerId === stickPointerId) updateStick(e.clientX, e.clientY);
});
const resetStick = (): void => {
  stickPointerId = null;
  touchMoveX = 0;
  touchMoveZ = 0;
  stickKnob.style.transform = 'translate(0px, 0px)';
};
stickBase.addEventListener('pointerup', resetStick);
stickBase.addEventListener('pointercancel', resetStick);

const jumpBtn = document.getElementById('jump-btn')!;
jumpBtn.addEventListener('pointerdown', () => { touchJump = true; });
jumpBtn.addEventListener('pointerup', () => { touchJump = false; });
jumpBtn.addEventListener('pointercancel', () => { touchJump = false; });

// UI Buttons
const btnPlay = document.getElementById('btn-play')!;
const hudTick = document.getElementById('hud-tick')!;
const hudCount = document.getElementById('hud-count')!;
const hudSim = document.getElementById('hud-sim')!;

btnPlay.addEventListener('click', () => {
  isPlaying = !isPlaying;
  btnPlay.textContent = isPlaying ? '⏸ Pause' : '▶ Play';
  btnPlay.className = isPlaying ? 'btn amber' : 'btn emerald';
});

document.getElementById('btn-reset')!.addEventListener('click', () => {
  world = new MarkJWorld(snapshot);
  void syncWorldMeshes();
  if (trajectoryLine) { scene.remove(trajectoryLine); trajectoryLine = null; }
  toast('World reset');
});

document.getElementById('btn-aabb')!.addEventListener('click', () => {
  showAabbs = !showAabbs;
  for (const c of aabbMap.values()) c.visible = showAabbs;
});

document.getElementById('btn-touch')!.addEventListener('click', () => {
  touchWrap.classList.toggle('hidden');
});

document.getElementById('btn-autofix')!.addEventListener('click', async () => {
  world.applyTx([{
    op: 'upsert',
    entity: {
      id: 'bridge_pad',
      tag: 'ground',
      body: 'static',
      pos: [0.6, 0.35, 0],
      scultaPipe: 'box(3.2, 0.42, 2.5) | mat("amber", color=(0.95, 0.65, 0.16), metallic=0.65, roughness=0.32) | union(box(3.3, 0.1, 2.6, at=(0,0.22,0)) | mat("stripe", color=(0.14, 0.18, 0.24)))'
    }
  }]);
  await syncWorldMeshes();
  snapshot = world.toJSON();
  const res = world.runHeadlessPlaytest({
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
  showTrajectory(res.trajectory, res.ok);
  hudSim.textContent = res.wallTimeMs + 'ms (' + res.speedupFactor + 'x)';
  toast(res.ok ? 'Bridge patched & verified headlessly!' : 'Invariants failed');
});

window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
});

// Initial boot: load scene list & active .markj.json from disk
void (async () => {
  await refreshSceneSelector();
  await loadSceneFromDisk(activeSceneFile, true);
})();

// Fixed-timestep 60Hz loop
let last = performance.now();
let acc = 0;
function loop(now: number): void {
  requestAnimationFrame(loop);
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;

  if (isPlaying) {
    acc += dt;
    while (acc >= world.dt) {
      world.step({ keys, moveX: touchMoveX, moveZ: touchMoveZ, jump: touchJump });
      acc -= world.dt;
    }
  }

  for (const ent of world.entities.values()) {
    const m = meshMap.get(ent.id);
    if (m) {
      m.position.set(...ent.pos);
      m.rotation.set(...ent.rot);
    }
    const c = aabbMap.get(ent.id);
    if (c) c.position.set(...ent.pos);
  }

  hudTick.textContent = String(world.tick);
  hudCount.textContent = String(world.entities.size);
  controls.update();
  renderer.render(scene, camera);
}
requestAnimationFrame(loop);
