import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

/** Hash the actual runtime, independent of checkout path, timestamps and source maps.
 * Capture once at process start so rebuilding underneath an old worker cannot update its identity. */
export function findBuildId(root: string, extension = '.js'): string {
  const hash = createHash('sha256');
  const files = readdirSync(root, { recursive: true, encoding: 'utf8' })
    .filter(
      (name) => (name.endsWith(extension) || name.endsWith('.json')) && !name.endsWith('.test' + extension),
    )
    .sort();
  if (!files.includes('stages/progressiveExtract' + extension)) throw Error('Missing Find runtime');
  for (const file of files) {
    const bytes = readFileSync(join(root, file));
    hash.update(JSON.stringify([file, bytes.length])).update(bytes);
  }
  return hash.digest('hex').slice(0, 32);
}

let release: string | undefined;
export function runningFindBuild() {
  return (release ??= findBuildId(resolve(__dirname, '../..'), __filename.endsWith('.ts') ? '.ts' : '.js'));
}

export function verifyFindBuild(expected: string, api: unknown, clients: string, queue: string, db: number) {
  if (api !== expected) throw Error('Find API build differs from release target');
  const prefix = 'bull:' + Buffer.from(queue).toString('base64');
  const names = clients.split(/\r?\n/).flatMap((line) => {
    const fields = line.split(' ');
    if (!fields.includes('db=' + db)) return [];
    const name = fields.find((part) => part.startsWith('name='))?.slice(5);
    return name && (name === prefix || name.startsWith(prefix + ':w:')) ? [name] : [];
  });
  if (!names.length || names.some((name) => name !== prefix + ':w:' + expected))
    throw Error('Missing, stale or mixed Find worker builds');
}
