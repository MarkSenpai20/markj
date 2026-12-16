import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig, type Plugin } from 'vite';

const studioDir = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(studioDir, '../..');
const scenesDir = path.join(repoRoot, 'scenes');
const assetsDir = path.join(repoRoot, 'assets');

/**
 * Vite plugin bridging MarkJ's disk scenes/ and Sculta assets/ directories
 * straight into Studio with real-time HMR hot-reload during development
 * and static bundling for Web / Capacitor mobile builds.
 */
function markjLiveSyncPlugin(): Plugin {
  return {
    name: 'markj-live-sync',
    configureServer(server) {
      fs.mkdirSync(scenesDir, { recursive: true });
      fs.mkdirSync(assetsDir, { recursive: true });

      const startedAt = Date.now();
      server.watcher.add([scenesDir, assetsDir]);

      const notifyChange = (filePath: string, eventKind: 'add' | 'change') => {
        const normalized = path.resolve(filePath);
        if (normalized.startsWith(scenesDir) && normalized.endsWith('.markj.json')) {
          server.ws.send({
            type: 'custom',
            event: 'markj:update',
            data: {
              kind: 'scene',
              file: path.basename(normalized),
              isNew: eventKind === 'add' && (Date.now() - startedAt > 1500),
              ts: Date.now()
            }
          });
        } else if (normalized.startsWith(assetsDir) && /\.(glb|gltf)$/i.test(normalized)) {
          server.ws.send({
            type: 'custom',
            event: 'markj:update',
            data: { kind: 'asset', file: path.basename(normalized), ts: Date.now() }
          });
        }
      };

      server.watcher.on('change', filePath => notifyChange(filePath, 'change'));
      server.watcher.on('add', filePath => notifyChange(filePath, 'add'));

      server.middlewares.use((req, res, next) => {
        if (!req.url || !req.url.startsWith('/__markj/')) {
          next();
          return;
        }

        const url = new URL(req.url, 'http://localhost');

        // List available .markj.json scenes
        if (url.pathname === '/__markj/scenes') {
          const list = fs.existsSync(scenesDir)
            ? fs.readdirSync(scenesDir).filter(f => f.endsWith('.markj.json')).sort()
            : [];
          res.setHeader('Content-Type', 'application/json');
          res.setHeader('Cache-Control', 'no-store');
          res.end(JSON.stringify({ scenes: list }));
          return;
        }

        // Read live scene JSON from scenes/
        if (url.pathname === '/__markj/scene') {
          const file = path.basename(url.searchParams.get('file') || 'gap_verification.markj.json');
          const full = path.join(scenesDir, file);
          if (!fs.existsSync(full)) {
            res.statusCode = 404;
            res.end(JSON.stringify({ error: 'Scene not found: ' + file }));
            return;
          }
          res.setHeader('Content-Type', 'application/json');
          res.setHeader('Cache-Control', 'no-store');
          res.end(fs.readFileSync(full, 'utf-8'));
          return;
        }

        // Stream compiled Sculta .glb/.gltf models from assets/
        if (url.pathname.startsWith('/__markj/assets/')) {
          const file = path.basename(decodeURIComponent(url.pathname.slice('/__markj/assets/'.length)));
          const full = path.join(assetsDir, file);
          if (!fs.existsSync(full)) {
            res.statusCode = 404;
            res.end('Asset not found: ' + file);
            return;
          }
          res.setHeader('Content-Type', file.endsWith('.gltf') ? 'model/gltf+json' : 'model/gltf-binary');
          res.setHeader('Cache-Control', 'no-store');
          fs.createReadStream(full).pipe(res);
          return;
        }

        next();
      });
    },
    closeBundle() {
      const distDir = path.join(studioDir, 'dist');
      for (const [src, sub, filter] of [
        [scenesDir, 'scenes', (f: string) => f.endsWith('.markj.json')],
        [assetsDir, 'assets', (f: string) => /\.(glb|gltf)$/i.test(f)]
      ] as const) {
        if (!fs.existsSync(src)) continue;
        const filesToCopy = fs.readdirSync(src).filter(filter);
        if (filesToCopy.length === 0) continue;
        const target = path.join(distDir, sub);
        fs.mkdirSync(target, { recursive: true });
        for (const f of filesToCopy) {
          fs.copyFileSync(path.join(src, f), path.join(target, f));
        }
      }
    }
  };
}

export default defineConfig({
  base: './',
  plugins: [markjLiveSyncPlugin()],
  build: {
    outDir: 'dist',
    target: 'es2022'
  }
});
