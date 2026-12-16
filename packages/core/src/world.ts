import type {
  GapMeasurement,
  MarkJEntity,
  MarkJEntityInput,
  MarkJScene,
  PlaytestInvariantResult,
  PlaytestRequest,
  PlaytestResult,
  RaycastHit,
  SceneTxOp,
  StepInput,
  Vec3
} from './types.js';

interface OverlapResult {
  axis: 0 | 1 | 2;
  pen: number;
  dir: 1 | -1;
}

function round(n: number, places = 4): number {
  const f = 10 ** places;
  return Math.round(n * f) / f;
}

function roundVec3(v: Vec3, places = 4): Vec3 {
  return [round(v[0], places), round(v[1], places), round(v[2], places)];
}

/**
 * Headless, deterministic 60Hz ECS & AABB physics simulation world.
 * Zero browser or GPU dependencies — runs identically in Node.js, browsers, and mobile runtimes.
 */
export class MarkJWorld {
  public readonly dt: number;
  public readonly fixedHz: number;
  public tick = 0;
  public gravity: number;
  public name: string;
  public entities = new Map<string, MarkJEntity>();

  constructor(scene: Partial<MarkJScene> = {}) {
    this.fixedHz = scene.fixedHz ?? 60;
    this.dt = 1 / this.fixedHz;
    this.gravity = scene.gravity ?? -24;
    this.name = scene.name ?? 'untitled_markj_world';
    this.loadFromScene(scene);
  }

  public loadFromScene(scene: Partial<MarkJScene>): void {
    this.tick = 0;
    this.gravity = scene.gravity ?? -24;
    this.name = scene.name ?? 'untitled_markj_world';
    this.entities.clear();
    for (const raw of scene.entities ?? []) {
      this.upsertEntity(raw);
    }
  }

  public upsertEntity(raw: MarkJEntityInput): MarkJEntity {
    const prev = this.entities.get(raw.id);
    const ent: MarkJEntity = {
      id: raw.id,
      tag: raw.tag ?? prev?.tag ?? 'prop',
      body: raw.body ?? prev?.body ?? 'static',
      pos: raw.pos ? [raw.pos[0], raw.pos[1], raw.pos[2]] : prev ? [...prev.pos] : [0, 0, 0],
      rot: raw.rot ? [raw.rot[0], raw.rot[1], raw.rot[2]] : prev ? [...prev.rot] : [0, 0, 0],
      vel: raw.vel ? [raw.vel[0], raw.vel[1], raw.vel[2]] : prev ? [...prev.vel] : [0, 0, 0],
      halfExtents: raw.halfExtents
        ? [raw.halfExtents[0], raw.halfExtents[1], raw.halfExtents[2]]
        : prev
          ? [...prev.halfExtents]
          : [0.5, 0.5, 0.5],
      grounded: prev?.grounded ?? false,
      contacts: prev ? [...prev.contacts] : [],
      scultaPipe: raw.scultaPipe ?? prev?.scultaPipe ?? 'box(1, 1, 1)',
      glbPath: raw.glbPath ?? prev?.glbPath,
      controller: raw.controller !== undefined
        ? (raw.controller ? structuredClone(raw.controller) : null)
        : (prev?.controller ? structuredClone(prev.controller) : null),
      meta: raw.meta ? structuredClone(raw.meta) : (prev?.meta ? structuredClone(prev.meta) : undefined)
    };
    this.entities.set(ent.id, ent);
    return ent;
  }

  public removeEntity(id: string): boolean {
    return this.entities.delete(id);
  }

  public applyTx(ops: SceneTxOp[]): Array<{ op: 'upsert' | 'remove'; id: string }> {
    const applied: Array<{ op: 'upsert' | 'remove'; id: string }> = [];
    for (const item of ops) {
      if (item.op === 'upsert') {
        const ent = this.upsertEntity(item.entity);
        applied.push({ op: 'upsert', id: ent.id });
      } else if (item.op === 'remove') {
        this.removeEntity(item.id);
        applied.push({ op: 'remove', id: item.id });
      }
    }
    return applied;
  }

  public toJSON(): MarkJScene {
    const entities: MarkJScene['entities'] = [];
    for (const ent of this.entities.values()) {
      entities.push({
        id: ent.id,
        tag: ent.tag,
        body: ent.body,
        pos: roundVec3(ent.pos, 4),
        rot: roundVec3(ent.rot, 4),
        halfExtents: roundVec3(ent.halfExtents, 4),
        scultaPipe: ent.scultaPipe,
        ...(ent.glbPath ? { glbPath: ent.glbPath } : {}),
        ...(ent.controller ? { controller: structuredClone(ent.controller) } : {}),
        ...(ent.meta ? { meta: structuredClone(ent.meta) } : {})
      });
    }
    return {
      schemaVersion: 'markj/1.0',
      name: this.name,
      gravity: this.gravity,
      fixedHz: this.fixedHz,
      entities
    };
  }

  public clone(): MarkJWorld {
    const copy = new MarkJWorld(this.toJSON());
    copy.tick = this.tick;
    for (const [id, ent] of this.entities) {
      const target = copy.entities.get(id);
      if (target) {
        target.vel = [...ent.vel];
        target.grounded = ent.grounded;
        target.contacts = [...ent.contacts];
      }
    }
    return copy;
  }

  public step(input: StepInput = {}): void {
    const dt = this.dt;
    this.tick++;

    const keySet = input.keys instanceof Set ? input.keys : new Set(input.keys ?? []);

    // 1. Controllers
    for (const ent of this.entities.values()) {
      const ctrl = ent.controller;
      if (!ctrl) continue;

      if (ctrl.type === 'platformer') {
        const speed = ctrl.speed ?? 6.8;
        const jumpForce = ctrl.jumpForce ?? 11.4;
        let ix = input.moveX ?? 0;
        let iz = input.moveZ ?? 0;

        if (keySet.has('KeyD') || keySet.has('ArrowRight')) ix += 1;
        if (keySet.has('KeyA') || keySet.has('ArrowLeft')) ix -= 1;
        if (keySet.has('KeyS') || keySet.has('ArrowDown')) iz += 1;
        if (keySet.has('KeyW') || keySet.has('ArrowUp')) iz -= 1;

        const len = Math.hypot(ix, iz);
        if (len > 1) {
          ix /= len;
          iz /= len;
        }
        if (len > 0.05) {
          ent.rot[1] = Math.atan2(ix, iz);
        }

        const accel = ent.grounded ? 0.42 : 0.24;
        ent.vel[0] += (ix * speed - ent.vel[0]) * accel;
        ent.vel[2] += (iz * speed - ent.vel[2]) * accel;

        const wantsJump = Boolean(input.jump) || keySet.has('Space');
        if (wantsJump && ent.grounded) {
          ent.vel[1] = jumpForce;
          ent.grounded = false;
        }
      } else if (ctrl.type === 'patrol') {
        const from = ctrl.from ?? [-3, ent.pos[1], 0];
        const to = ctrl.to ?? [3, ent.pos[1], 0];
        const speed = ctrl.speed ?? 1.4;
        const t = (Math.sin(this.tick * dt * speed) + 1) * 0.5;
        const nx = from[0] + (to[0] - from[0]) * t;
        const ny = from[1] + (to[1] - from[1]) * t;
        const nz = from[2] + (to[2] - from[2]) * t;
        ent.vel[0] = (nx - ent.pos[0]) / dt;
        ent.vel[1] = (ny - ent.pos[1]) / dt;
        ent.vel[2] = (nz - ent.pos[2]) / dt;
        ent.pos[0] = nx;
        ent.pos[1] = ny;
        ent.pos[2] = nz;
        if (ctrl.faceVelocity && Math.hypot(ent.vel[0], ent.vel[2]) > 0.05) {
          ent.rot[1] = Math.atan2(ent.vel[0], ent.vel[2]);
        }
      } else if (ctrl.type === 'spinner') {
        ent.rot[1] += (ctrl.rate ?? 1.8) * dt;
      }
    }

    // 2. Integrate dynamic bodies
    const dynamics: MarkJEntity[] = [];
    const solids: MarkJEntity[] = [];
    for (const ent of this.entities.values()) {
      ent.contacts = [];
      if (ent.body === 'dynamic') {
        ent.vel[1] += this.gravity * dt;
        if (!ent.controller) {
          ent.vel[0] *= 0.94;
          ent.vel[2] *= 0.94;
        }
        ent.pos[0] += ent.vel[0] * dt;
        ent.pos[1] += ent.vel[1] * dt;
        ent.pos[2] += ent.vel[2] * dt;
        ent.grounded = false;
        dynamics.push(ent);
        solids.push(ent);
      } else if (ent.body === 'static' || ent.body === 'kinematic') {
        solids.push(ent);
      }
    }

    // 3. Deterministic AABB resolution (2 solver passes)
    for (let pass = 0; pass < 2; pass++) {
      for (const a of dynamics) {
        for (const b of solids) {
          if (a.id === b.id) continue;
          const overlap = this.computeAABBOverlap(a, b);
          if (!overlap) continue;

          if (!a.contacts.includes(b.id)) a.contacts.push(b.id);
          if (!b.contacts.includes(a.id)) b.contacts.push(a.id);

          const { axis, pen, dir } = overlap;
          if (b.body === 'dynamic') {
            a.pos[axis] += dir * pen * 0.5;
            b.pos[axis] -= dir * pen * 0.5;
            if (axis === 1) {
              if (dir > 0) {
                a.grounded = true;
                if (a.vel[1] < b.vel[1]) a.vel[1] = b.vel[1];
              } else {
                b.grounded = true;
                if (b.vel[1] < a.vel[1]) b.vel[1] = a.vel[1];
              }
            } else {
              const avg = (a.vel[axis] + b.vel[axis]) * 0.5;
              a.vel[axis] = avg;
              b.vel[axis] = avg;
            }
          } else {
            a.pos[axis] += dir * pen;
            if (axis === 1) {
              if (dir > 0) {
                a.grounded = true;
                if (a.vel[1] < 0) a.vel[1] = 0;
                if (b.body === 'kinematic') {
                  a.pos[0] += b.vel[0] * dt;
                  a.pos[2] += b.vel[2] * dt;
                }
              } else if (a.vel[1] > 0) {
                a.vel[1] = 0;
              }
            } else {
              a.vel[axis] = 0;
            }
          }
        }
      }
    }

    // 4. Trigger overlaps
    for (const a of dynamics) {
      for (const b of this.entities.values()) {
        if (b.body !== 'trigger') continue;
        if (this.computeAABBOverlap(a, b)) {
          if (!a.contacts.includes(b.id)) a.contacts.push(b.id);
          if (!b.contacts.includes(a.id)) b.contacts.push(a.id);
        }
      }
    }
  }

  private computeAABBOverlap(a: MarkJEntity, b: MarkJEntity): OverlapResult | null {
    const dx = a.pos[0] - b.pos[0];
    const px = (a.halfExtents[0] + b.halfExtents[0]) - Math.abs(dx);
    if (px <= 0) return null;

    const dy = a.pos[1] - b.pos[1];
    const py = (a.halfExtents[1] + b.halfExtents[1]) - Math.abs(dy);
    if (py <= 0) return null;

    const dz = a.pos[2] - b.pos[2];
    const pz = (a.halfExtents[2] + b.halfExtents[2]) - Math.abs(dz);
    if (pz <= 0) return null;

    if (py <= px && py <= pz) return { axis: 1, pen: py, dir: dy >= 0 ? 1 : -1 };
    if (px <= pz) return { axis: 0, pen: px, dir: dx >= 0 ? 1 : -1 };
    return { axis: 2, pen: pz, dir: dz >= 0 ? 1 : -1 };
  }

  public raycast(origin: Vec3, dir: Vec3, maxDist = 50, ignoreId: string | null = null): RaycastHit | null {
    const len = Math.hypot(dir[0], dir[1], dir[2]) || 1;
    const d: Vec3 = [dir[0] / len, dir[1] / len, dir[2] / len];
    let best: RaycastHit | null = null;

    for (const ent of this.entities.values()) {
      if (ent.id === ignoreId) continue;
      let tmin = 0;
      let tmax = maxDist;
      let hitNormal: Vec3 = [0, 0, 0];
      let hit = true;

      for (let axis = 0; axis < 3; axis++) {
        const minB = ent.pos[axis] - ent.halfExtents[axis];
        const maxB = ent.pos[axis] + ent.halfExtents[axis];
        if (Math.abs(d[axis]) < 1e-8) {
          if (origin[axis] < minB || origin[axis] > maxB) {
            hit = false;
            break;
          }
        } else {
          const invD = 1 / d[axis];
          let t1 = (minB - origin[axis]) * invD;
          let t2 = (maxB - origin[axis]) * invD;
          let nSign = -1;
          if (t1 > t2) {
            const tmp = t1;
            t1 = t2;
            t2 = tmp;
            nSign = 1;
          }
          if (t1 > tmin) {
            tmin = t1;
            hitNormal = [0, 0, 0];
            hitNormal[axis] = nSign;
          }
          tmax = Math.min(tmax, t2);
          if (tmin > tmax) {
            hit = false;
            break;
          }
        }
      }

      if (hit && tmin >= 0 && (!best || tmin < best.distance)) {
        best = {
          entityId: ent.id,
          tag: ent.tag,
          distance: round(tmin, 3),
          point: roundVec3([
            origin[0] + d[0] * tmin,
            origin[1] + d[1] * tmin,
            origin[2] + d[2] * tmin
          ], 3),
          normal: hitNormal
        };
      }
    }
    return best;
  }

  public measureGap(idA: string, idB: string): GapMeasurement | { error: string } {
    const a = this.entities.get(idA);
    const b = this.entities.get(idB);
    if (!a || !b) {
      return { error: 'Entity not found: ' + (!a ? idA : idB) };
    }

    const dx = Math.abs(a.pos[0] - b.pos[0]);
    const dy = Math.abs(a.pos[1] - b.pos[1]);
    const dz = Math.abs(a.pos[2] - b.pos[2]);

    const gapX = Math.max(0, dx - (a.halfExtents[0] + b.halfExtents[0]));
    const gapY = Math.max(0, dy - (a.halfExtents[1] + b.halfExtents[1]));
    const gapZ = Math.max(0, dz - (a.halfExtents[2] + b.halfExtents[2]));

    return {
      from: idA,
      to: idB,
      centerDistance: round(Math.hypot(dx, dy, dz), 3),
      surfaceGap: round(Math.hypot(gapX, gapY, gapZ), 3),
      axisGaps: { x: round(gapX, 3), y: round(gapY, 3), z: round(gapZ, 3) }
    };
  }

  public runHeadlessPlaytest(req: PlaytestRequest = {}): PlaytestResult {
    const frames = req.frames ?? 180;
    const trackEntity = req.trackEntity ?? 'player';
    const inputs = req.inputs ?? [];
    const invariants = req.invariants ?? [];

    const t0 = performance.now();
    const sim = this.clone();
    const trajectory: Vec3[] = [];

    const trackedInvariants = invariants.map(inv => ({
      label: inv.label ?? inv.check,
      mode: (inv.mode ?? 'eventually') as 'always' | 'eventually',
      entity: inv.entity ?? trackEntity,
      check: inv.check,
      passed: (inv.mode ?? 'eventually') === 'always',
      firstTriggeredFrame: null as number | null,
      failFrame: null as number | null,
      failAt: null as { pos: Vec3; vel: Vec3 } | null
    }));

    for (let f = 0; f < frames; f++) {
      const keys = new Set<string>();
      let moveX = 0;
      let moveZ = 0;
      let jump = false;

      for (const seg of inputs) {
        if (f >= seg.from && f <= seg.to) {
          for (const k of seg.keys ?? []) keys.add(k);
          if (seg.moveX !== undefined) moveX = seg.moveX;
          if (seg.moveZ !== undefined) moveZ = seg.moveZ;
          if (seg.jump) jump = true;
        }
      }

      sim.step({ keys, moveX, moveZ, jump });

      const tracked = sim.entities.get(trackEntity);
      if (tracked && (f % 3 === 0 || f === frames - 1)) {
        trajectory.push(roundVec3(tracked.pos, 3));
      }

      for (const inv of trackedInvariants) {
        const ent = sim.entities.get(inv.entity);
        if (!ent) continue;
        const ok = MarkJWorld.evalCheck(ent, inv.check);
        if (inv.mode === 'always') {
          if (!ok && inv.passed) {
            inv.passed = false;
            inv.failFrame = f;
            inv.failAt = { pos: roundVec3(ent.pos, 2), vel: roundVec3(ent.vel, 2) };
          }
        } else if (ok && !inv.passed) {
          inv.passed = true;
          inv.firstTriggeredFrame = f;
        }
      }
    }

    const wallTimeMs = round(performance.now() - t0, 2);
    const finalTracked = sim.entities.get(trackEntity);
    const invariantResults: PlaytestInvariantResult[] = trackedInvariants.map(i => ({
      label: i.label,
      mode: i.mode,
      check: i.check,
      passed: i.passed,
      ...(i.firstTriggeredFrame !== null ? { frame: i.firstTriggeredFrame } : {}),
      ...(i.failFrame !== null && i.failAt ? { failFrame: i.failFrame, failAt: i.failAt } : {})
    }));

    return {
      ok: invariantResults.every(i => i.passed),
      framesSimulated: frames,
      simSeconds: round(frames * sim.dt, 2),
      wallTimeMs,
      speedupFactor: wallTimeMs > 0 ? Math.round((frames * sim.dt * 1000) / wallTimeMs) : 10000,
      finalState: finalTracked
        ? {
            id: finalTracked.id,
            pos: roundVec3(finalTracked.pos, 3),
            vel: roundVec3(finalTracked.vel, 3),
            grounded: finalTracked.grounded,
            contacts: [...finalTracked.contacts]
          }
        : null,
      invariants: invariantResults,
      trajectory
    };
  }

  private static evalCheck(ent: MarkJEntity, check: string): boolean {
    if (check.startsWith('overlap:')) {
      return ent.contacts.includes(check.slice('overlap:'.length));
    }
    const m = check.match(/^([xyz])\s*(>=|<=|>|<)\s*(-?\d+(?:\.\d+)?)$/);
    if (m) {
      const idx = m[1] === 'x' ? 0 : m[1] === 'y' ? 1 : 2;
      const val = ent.pos[idx];
      const target = parseFloat(m[3]);
      if (m[2] === '>') return val > target;
      if (m[2] === '>=') return val >= target;
      if (m[2] === '<') return val < target;
      if (m[2] === '<=') return val <= target;
    }
    return false;
  }
}
