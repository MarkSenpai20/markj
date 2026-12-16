import { spawn } from 'node:child_process';
import { mkdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { parseGlbBounds, type AssetBounds } from './glb-bounds.js';
import { estimateScultaPipeBounds } from './pipe-bounds.js';

export interface ScultaCompileResult {
  source: 'sculta-cli' | 'pipe-estimator';
  glbPath?: string;
  bounds: AssetBounds;
  note?: string;
}

/**
 * Spawns `sculta-3d eval --strict --out <file>` and pipes the Sculta-Pipe script
 * over stdin. Executes with `cwd` set to the output directory so Windows paths
 * containing spaces work reliably even through .cmd shims.
 */
function runScultaEvalStdin(
  cliCommand: string,
  outGlbPath: string,
  script: string,
  timeoutMs = 20_000
): Promise<{ stdout: string; stderr: string }> {
  return new Promise((resolve, reject) => {
    const outDir = path.dirname(outGlbPath);
    const outFile = path.basename(outGlbPath);
    const safeOutArg = process.platform === 'win32' && /\s/.test(outFile) ? '"' + outFile + '"' : outFile;

    const child = spawn(cliCommand, ['eval', '--strict', '--out', safeOutArg], {
      cwd: outDir,
      shell: process.platform === 'win32',
      stdio: ['pipe', 'pipe', 'pipe']
    });

    let stdout = '';
    let stderr = '';
    let settled = false;

    const timer = setTimeout(() => {
      if (!settled) {
        settled = true;
        child.kill();
        reject(new Error('sculta-3d timed out after ' + timeoutMs + 'ms'));
      }
    }, timeoutMs);

    child.stdout.on('data', chunk => { stdout += String(chunk); });
    child.stderr.on('data', chunk => { stderr += String(chunk); });

    child.on('error', err => {
      if (!settled) {
        settled = true;
        clearTimeout(timer);
        reject(err);
      }
    });

    child.on('close', code => {
      if (!settled) {
        settled = true;
        clearTimeout(timer);
        if (code === 0) {
          resolve({ stdout, stderr });
        } else {
          reject(new Error('sculta-3d exited with code ' + code + (stderr ? ': ' + stderr.trim() : '')));
        }
      }
    });

    child.stdin.write(script.endsWith('\n') ? script : script + '\n');
    child.stdin.end();
  });
}

/**
 * Out-of-process bridge to the external `sculta-3d` CLI.
 * Keeps MarkJ cleanly MIT-licensed while seamlessly compiling Sculta-Pipe scripts
 * into watertight .glb files via stdin and extracting exact AABB bounds.
 */
export async function compileScultaAsset(options: {
  script: string;
  outGlbPath?: string;
  useExternalCli?: boolean;
  cliCommand?: string;
  timeoutMs?: number;
}): Promise<ScultaCompileResult> {
  const {
    script,
    outGlbPath,
    useExternalCli = false,
    cliCommand = 'sculta-3d',
    timeoutMs = 20_000
  } = options;

  if (useExternalCli && outGlbPath) {
    try {
      await mkdir(path.dirname(outGlbPath), { recursive: true });
      await runScultaEvalStdin(cliCommand, outGlbPath, script, timeoutMs);
      const bytes = await readFile(outGlbPath);
      return {
        source: 'sculta-cli',
        glbPath: outGlbPath,
        bounds: parseGlbBounds(bytes)
      };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      return {
        source: 'pipe-estimator',
        bounds: estimateScultaPipeBounds(script),
        note: 'sculta-3d CLI unavailable or failed; fell back to static Sculta-Pipe bounds estimator (' + msg + ')'
      };
    }
  }

  return {
    source: 'pipe-estimator',
    bounds: estimateScultaPipeBounds(script)
  };
}

export async function inspectGlbFile(glbPath: string): Promise<AssetBounds> {
  const bytes = await readFile(glbPath);
  return parseGlbBounds(bytes);
}
