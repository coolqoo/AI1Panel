// Writes a minimal package.json for the runtime image: the server's npm
// dependencies (workspace packages are already bundled into dist/index.js),
// pinned to the exact versions resolved in the build stage.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const out = process.argv[2] ?? '/runtime';
const server = JSON.parse(readFileSync('apps/server/package.json', 'utf8'));
const deps = {};
for (const name of Object.keys(server.dependencies ?? {})) {
  if (name.startsWith('@ai1panel/')) continue;
  const installed = JSON.parse(readFileSync(join('node_modules', name, 'package.json'), 'utf8'));
  deps[name] = installed.version;
}
mkdirSync(out, { recursive: true });
writeFileSync(
  join(out, 'package.json'),
  JSON.stringify({ name: 'ai1panel-runtime', private: true, type: 'module', dependencies: deps }, null, 2),
);
console.log('runtime dependencies:', deps);
