export type Vec3 = [number, number, number];

export type BodyType = 'static' | 'dynamic' | 'kinematic' | 'trigger';

export type ControllerConfig =
  | { type: 'platformer'; speed?: number; jumpForce?: number }
  | { type: 'patrol'; from?: Vec3; to?: Vec3; speed?: number; faceVelocity?: boolean }
  | { type: 'spinner'; rate?: number };

export interface MarkJEntity {
  id: string;
  tag: string;
  body: BodyType;
  pos: Vec3;
  rot: Vec3;
  vel: Vec3;
  halfExtents: Vec3;
  grounded: boolean;
  contacts: string[];
  scultaPipe: string;
  glbPath?: string;
  controller?: ControllerConfig | null;
  meta?: Record<string, unknown>;
}

export interface MarkJEntityInput {
  id: string;
  tag?: string;
  body?: BodyType;
  pos?: Vec3;
  rot?: Vec3;
  vel?: Vec3;
  halfExtents?: Vec3;
  scultaPipe?: string;
  glbPath?: string;
  controller?: ControllerConfig | null;
  meta?: Record<string, unknown>;
}

export interface MarkJScene {
  schemaVersion: string;
  name: string;
  gravity: number;
  fixedHz: number;
  entities: Array<{
    id: string;
    tag: string;
    body: BodyType;
    pos: Vec3;
    rot?: Vec3;
    halfExtents?: Vec3;
    scultaPipe?: string;
    glbPath?: string;
    controller?: ControllerConfig | null;
    meta?: Record<string, unknown>;
  }>;
}

export interface StepInput {
  keys?: Set<string> | string[];
  moveX?: number;
  moveZ?: number;
  jump?: boolean;
}

export type SceneTxOp =
  | { op: 'upsert'; entity: MarkJEntityInput }
  | { op: 'remove'; id: string };

export interface PlaytestInputSegment {
  from: number;
  to: number;
  keys?: string[];
  moveX?: number;
  moveZ?: number;
  jump?: boolean;
}

export interface PlaytestInvariant {
  label?: string;
  mode?: 'always' | 'eventually';
  entity?: string;
  check: string;
}

export interface PlaytestRequest {
  frames?: number;
  trackEntity?: string;
  inputs?: PlaytestInputSegment[];
  invariants?: PlaytestInvariant[];
}

export interface PlaytestInvariantResult {
  label: string;
  mode: 'always' | 'eventually';
  check: string;
  passed: boolean;
  frame?: number;
  failFrame?: number;
  failAt?: { pos: Vec3; vel: Vec3 };
}

export interface PlaytestResult {
  ok: boolean;
  framesSimulated: number;
  simSeconds: number;
  wallTimeMs: number;
  speedupFactor: number;
  finalState: {
    id: string;
    pos: Vec3;
    vel: Vec3;
    grounded: boolean;
    contacts: string[];
  } | null;
  invariants: PlaytestInvariantResult[];
  trajectory: Vec3[];
}

export interface RaycastHit {
  entityId: string;
  tag: string;
  distance: number;
  point: Vec3;
  normal: Vec3;
}

export interface GapMeasurement {
  from: string;
  to: string;
  centerDistance: number;
  surfaceGap: number;
  axisGaps: { x: number; y: number; z: number };
}
