import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

// Fixed reviewed tree. Never accept an arbitrary revision or a user-supplied module path.
export const pushed = 'a60ef994962d74c5800ccc578915c82b5e91b04c';
export function originalFind() {
  const dir = mkdtempSync(join(tmpdir(), 'find-original-'));
  const cleanup = () => rmSync(dir, { recursive: true, force: true });
  try {
    const archive = execFileSync('git', ['archive', pushed, 'backend/src'], {
      cwd: resolve(__dirname, '../..'),
      maxBuffer: 64 * 1024 * 1024,
    });
    execFileSync('tar', ['-xf', '-', '-C', dir], { input: archive });
    symlinkSync(resolve(__dirname, '../node_modules'), join(dir, 'backend/node_modules'), 'dir');
    const load = (name: string) => require(join(dir, 'backend/src', name + '.ts'));
    // Use the same revision's metering context, parsers and limits as its extractor.
    const modules = {
      request: load('providers/video/geminiRequest') as typeof import('../src/providers/video/geminiRequest'),
      extract: load('stages/progressiveExtract') as typeof import('../src/stages/progressiveExtract'),
      meter: load('finops/meter') as typeof import('../src/finops/meter'),
      video: load(
        'providers/video/geminiFindVideo',
      ) as typeof import('../src/providers/video/geminiFindVideo'),
      config: load('config/pipelineConfig') as typeof import('../src/config/pipelineConfig'),
      map: load(
        'content-source/processing/mapCandidates',
      ) as typeof import('../src/content-source/processing/mapCandidates'),
      places: load(
        'place/dropProductsMatchingKeptPlaces',
      ) as typeof import('../src/place/dropProductsMatchingKeptPlaces'),
    };
    process.once('exit', cleanup);
    return modules;
  } catch (error) {
    cleanup();
    throw error;
  }
}
