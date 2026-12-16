import { mkdir, readdir, readFile, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { createInterface } from 'node:readline';
import { MarkJWorld, type MarkJScene, type PlaytestRequest, type SceneTxOp, type Vec3 } from '@markj/core';
import { compileScultaAsset, inspectGlbFile } from '@markj/sculta-bridge';
import { MARKJ_MCP_TOOLS } from './tools.js';

interface JsonRpcRequest {
  jsonrpc: '2.0';
  id?: string | number | null;
  method: string;
  params?: Record<string, unknown>;
}

export interface MarkJMcpOptions {
  scenePath?: string | null;
  projectRoot?: string;
  scenesDir?: string;
  assetsDir?: string;
  useScultaCli?: boolean;
}

export class MarkJMcpEngine {
  public world: MarkJWorld;
  public scenePath: string | null;
  public readonly projectRoot: string;
  public readonly scenesDir: string;
  public readonly assetsDir: string;
  public readonly useScultaCli: boolean;
  private lastLoadedMtimeMs = 0;

  constructor(scene: Partial<MarkJScene>, options: string | null | MarkJMcpOptions = null) {
    const opts: MarkJMcpOptions = typeof options === 'string' || options === null
      ? { scenePath: options }
      : options;

    this.world = new MarkJWorld(scene);
    this.scenePath = opts.scenePath ? path.resolve(opts.scenePath) : null;
    this.projectRoot = opts.projectRoot
      ? path.resolve(opts.projectRoot)
      : this.scenePath
        ? path.resolve(path.dirname(this.scenePath), '..')
        : process.cwd();
    this.scenesDir = opts.scenesDir
      ? path.resolve(opts.scenesDir)
      : this.scenePath
        ? path.dirname(this.scenePath)
        : path.join(this.projectRoot, 'scenes');
    this.assetsDir = opts.assetsDir
      ? path.resolve(opts.assetsDir)
      : path.join(this.projectRoot, 'assets');
    this.useScultaCli = opts.useScultaCli ?? false;
  }

  public static async fromFile(scenePath: string, opts: Omit<MarkJMcpOptions, 'scenePath'> = {}): Promise<MarkJMcpEngine> {
    const resolved = path.resolve(scenePath);
    const raw = await readFile(resolved, 'utf-8');
    const st = await stat(resolved);
    const engine = new MarkJMcpEngine(JSON.parse(raw) as MarkJScene, { ...opts, scenePath: resolved });
    engine.lastLoadedMtimeMs = st.mtimeMs;
    return engine;
  }

  public static async fromProject(projectRoot: string, opts: Omit<MarkJMcpOptions, 'projectRoot'> = {}): Promise<MarkJMcpEngine> {
    const resolvedRoot = path.resolve(projectRoot);
    const scenesDir = opts.scenesDir ? path.resolve(opts.scenesDir) : path.join(resolvedRoot, 'scenes');
    let sceneFiles: string[] = [];
    try {
      sceneFiles = (await readdir(scenesDir)).filter(f => f.endsWith('.markj.json')).sort();
    } catch {
      sceneFiles = [];
    }

    const defaultFile = sceneFiles.includes('gap_verification.markj.json')
      ? 'gap_verification.markj.json'
      : sceneFiles[0];

    if (defaultFile) {
      return MarkJMcpEngine.fromFile(path.join(scenesDir, defaultFile), {
        ...opts,
        projectRoot: resolvedRoot,
        scenesDir
      });
    }

    return new MarkJMcpEngine(
      { name: 'empty_markj_world', entities: [] },
      { ...opts, projectRoot: resolvedRoot, scenesDir, scenePath: null }
    );
  }

  public resolveScenePath(sceneArg: string): string {
    const base = path.basename(sceneArg.trim());
    if (!base || base === '.' || base === '..') {
      throw new Error('Invalid scene filename: ' + sceneArg);
    }
    const normalized = base.endsWith('.markj.json')
      ? base
      : base.replace(/\.json$/i, '') + '.markj.json';
    return path.join(this.scenesDir, normalized);
  }

  public async listScenes(): Promise<string[]> {
    try {
      const entries = await readdir(this.scenesDir);
      return entries.filter(f => f.endsWith('.markj.json')).sort();
    } catch {
      return [];
    }
  }

  private async ensureSceneLoaded(
    sceneArg: unknown,
    options: { allowCreate?: boolean; resetScene?: boolean; name?: string; gravity?: number } = {}
  ): Promise<void> {
    const hasSceneArg = typeof sceneArg === 'string' && sceneArg.trim().length > 0;
    const targetPath = hasSceneArg ? this.resolveScenePath(sceneArg as string) : this.scenePath;

    if (options.resetScene) {
      const sceneName = options.name
        ?? (targetPath ? path.basename(targetPath, '.markj.json') : this.world.name);
      this.world = new MarkJWorld({
        name: sceneName,
        gravity: options.gravity ?? -24,
        fixedHz: 60,
        entities: []
      });
      if (targetPath) {
        this.scenePath = targetPath;
      }
      this.lastLoadedMtimeMs = 0;
      return;
    }

    if (!targetPath) return;

    try {
      const st = await stat(targetPath);
      if (this.scenePath !== targetPath || st.mtimeMs !== this.lastLoadedMtimeMs) {
        const raw = await readFile(targetPath, 'utf-8');
        this.world = new MarkJWorld(JSON.parse(raw) as MarkJScene);
        this.scenePath = targetPath;
        this.lastLoadedMtimeMs = st.mtimeMs;
      }
    } catch (err) {
      const code = (err as NodeJS.ErrnoException)?.code;
      if (code === 'ENOENT' && options.allowCreate) {
        this.world = new MarkJWorld({
          name: options.name ?? path.basename(targetPath, '.markj.json'),
          gravity: options.gravity ?? -24,
          fixedHz: 60,
          entities: []
        });
        this.scenePath = targetPath;
        this.lastLoadedMtimeMs = 0;
        return;
      }
      if (code === 'ENOENT' && hasSceneArg) {
        throw new Error('Scene not found in scenes/: ' + path.basename(targetPath));
      }
      throw err;
    }
  }

  public async persist(): Promise<void> {
    if (!this.scenePath) return;
    await mkdir(path.dirname(this.scenePath), { recursive: true });
    await writeFile(this.scenePath, JSON.stringify(this.world.toJSON(), null, 2) + '\n', 'utf-8');
    const st = await stat(this.scenePath);
    this.lastLoadedMtimeMs = st.mtimeMs;
  }

  private resolveAssetPath(glbPath: string): string {
    if (path.isAbsolute(glbPath)) return glbPath;
    return path.resolve(this.projectRoot, glbPath);
  }

  public async handleToolCall(name: string, args: Record<string, unknown> = {}): Promise<Record<string, unknown>> {
    if (name === 'scene_tx') {
      await this.ensureSceneLoaded(args.scene, {
        allowCreate: true,
        resetScene: Boolean(args.resetScene),
        name: typeof args.name === 'string' ? args.name : undefined,
        gravity: typeof args.gravity === 'number' ? args.gravity : undefined
      });
      if (typeof args.name === 'string') this.world.name = args.name;
      if (typeof args.gravity === 'number') this.world.gravity = args.gravity;

      const ops = (args.ops as SceneTxOp[]) ?? [];
      const shouldCompileGlb = Boolean(args.compileGlb) || this.useScultaCli;
      const applied: Array<Record<string, unknown>> = [];

      for (const item of ops) {
        if (item.op === 'upsert' && item.entity) {
          const entInput = { ...item.entity };
          let assetSource: string | undefined;
          let assetNote: string | undefined;

          if (entInput.glbPath) {
            if (!entInput.halfExtents) {
              const bounds = await inspectGlbFile(this.resolveAssetPath(entInput.glbPath));
              entInput.halfExtents = bounds.halfExtents;
            }
            assetSource = 'glb-file';
          } else if (entInput.scultaPipe) {
            const safeName = entInput.id.replace(/[^a-zA-Z0-9_-]/g, '_');
            const outGlbPath = path.join(this.assetsDir, safeName + '.glb');
            const compiled = await compileScultaAsset({
              script: entInput.scultaPipe,
              outGlbPath: shouldCompileGlb ? outGlbPath : undefined,
              useExternalCli: shouldCompileGlb
            });
            assetSource = compiled.source;
            assetNote = compiled.note;
            if (compiled.source === 'sculta-cli' && compiled.glbPath) {
              entInput.glbPath = 'assets/' + safeName + '.glb';
            }
            if (!entInput.halfExtents) {
              entInput.halfExtents = compiled.bounds.halfExtents;
            }
          }

          const ent = this.world.upsertEntity(entInput);
          applied.push({
            op: 'upsert',
            id: ent.id,
            halfExtents: ent.halfExtents,
            ...(ent.glbPath ? { glbPath: ent.glbPath } : {}),
            ...(assetSource ? { assetSource } : {}),
            ...(assetNote ? { note: assetNote } : {})
          });
        } else if (item.op === 'remove' && item.id) {
          this.world.removeEntity(item.id);
          applied.push({ op: 'remove', id: item.id });
        }
      }

      await this.persist();
      return {
        ok: true,
        scene: this.scenePath ? path.basename(this.scenePath) : null,
        applied,
        entityCount: this.world.entities.size
      };
    }

    if (name === 'sim_step') {
      await this.ensureSceneLoaded(args.scene);
      const res = this.world.runHeadlessPlaytest(args as PlaytestRequest);
      return {
        ok: res.ok,
        scene: this.scenePath ? path.basename(this.scenePath) : null,
        framesSimulated: res.framesSimulated,
        simSeconds: res.simSeconds,
        wallTimeMs: res.wallTimeMs,
        speedupFactor: res.speedupFactor,
        finalState: res.finalState,
        invariants: res.invariants,
        trajectorySamples: res.trajectory.length
      };
    }

    if (name === 'sim_inspect') {
      await this.ensureSceneLoaded(args.scene);
      const out: Record<string, unknown> = {
        activeScene: this.scenePath ? path.basename(this.scenePath) : null,
        availableScenes: await this.listScenes(),
        tick: this.world.tick,
        entityCount: this.world.entities.size
      };

      if (typeof args.entityId === 'string') {
        const ent = this.world.entities.get(args.entityId);
        out.entity = ent
          ? {
              id: ent.id,
              tag: ent.tag,
              body: ent.body,
              pos: ent.pos,
              vel: ent.vel,
              halfExtents: ent.halfExtents,
              grounded: ent.grounded,
              contacts: ent.contacts
            }
          : { error: 'Unknown entity: ' + args.entityId };
      } else {
        out.entities = [...this.world.entities.values()].map(e => ({
          id: e.id,
          body: e.body,
          pos: e.pos,
          halfExtents: e.halfExtents,
          grounded: e.grounded
        }));
      }

      if (Array.isArray(args.measureGap) && args.measureGap.length === 2) {
        out.gap = this.world.measureGap(String(args.measureGap[0]), String(args.measureGap[1]));
      }

      if (args.raycast && typeof args.raycast === 'object') {
        const rc = args.raycast as { origin: Vec3; dir: Vec3; maxDist?: number; ignoreId?: string };
        out.raycastHit = this.world.raycast(rc.origin, rc.dir, rc.maxDist ?? 40, rc.ignoreId ?? null);
      }

      return out;
    }

    if (name === 'sim_render') {
      await this.ensureSceneLoaded(args.scene);
      return {
        ok: true,
        scene: this.scenePath ? path.basename(this.scenePath) : null,
        mode: 'headless-summary',
        cameraPos: args.cameraPos ?? [1.5, 6.0, 13.0],
        lookAt: args.lookAt ?? [0.5, 0.8, 0],
        entities: [...this.world.entities.values()].map(e => ({
          id: e.id,
          pos: e.pos,
          halfExtents: e.halfExtents,
          glbPath: e.glbPath ?? null
        }))
      };
    }

    throw new Error('Unknown MCP tool: ' + name);
  }
}

export function startStdioMcpServer(engine: MarkJMcpEngine): void {
  const rl = createInterface({ input: process.stdin, crlfDelay: Infinity });

  const writeResponse = (msg: Record<string, unknown>) => {
    process.stdout.write(JSON.stringify(msg) + '\n');
  };

  rl.on('line', async line => {
    const trimmed = line.trim();
    if (!trimmed) return;

    let req: JsonRpcRequest;
    try {
      req = JSON.parse(trimmed) as JsonRpcRequest;
    } catch {
      return;
    }

    const id = req.id ?? null;

    try {
      if (req.method === 'initialize') {
        writeResponse({
          jsonrpc: '2.0',
          id,
          result: {
            protocolVersion: '2024-11-05',
            capabilities: { tools: {} },
            serverInfo: { name: 'markj-mcp', version: '0.1.0' }
          }
        });
      } else if (req.method === 'notifications/initialized') {
        // No response required for notifications
      } else if (req.method === 'ping') {
        writeResponse({ jsonrpc: '2.0', id, result: {} });
      } else if (req.method === 'tools/list') {
        writeResponse({ jsonrpc: '2.0', id, result: { tools: MARKJ_MCP_TOOLS } });
      } else if (req.method === 'tools/call') {
        const params = req.params ?? {};
        const name = String(params.name ?? '');
        const toolArgs = (params.arguments as Record<string, unknown>) ?? {};
        const data = await engine.handleToolCall(name, toolArgs);
        writeResponse({
          jsonrpc: '2.0',
          id,
          result: {
            content: [{ type: 'text', text: JSON.stringify(data, null, 2) }]
          }
        });
      } else if (id !== null) {
        writeResponse({
          jsonrpc: '2.0',
          id,
          error: { code: -32601, message: 'Method not found: ' + req.method }
        });
      }
    } catch (err) {
      if (id !== null) {
        writeResponse({
          jsonrpc: '2.0',
          id,
          error: { code: -32000, message: err instanceof Error ? err.message : String(err) }
        });
      }
    }
  });
}
