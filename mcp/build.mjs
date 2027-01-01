import { build } from 'esbuild';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '..');

/**
 * Bundles the MCP server and the Claude status line helper into single,
 * self-contained Node 22 files. The `@` alias is mapped to the web app's
 * `src/` so the MCP code can reuse the pure domain functions directly.
 */
const alias = { '@': resolve(root, 'src') };

const shared = {
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node22',
  alias,
  logLevel: 'info',
  banner: { js: '#!/usr/bin/env node' }
};

await Promise.all([
  build({
    ...shared,
    entryPoints: [resolve(here, 'src/server.ts')],
    outfile: resolve(here, 'dist/server.js')
  }),
  build({
    ...shared,
    entryPoints: [resolve(here, 'src/statusline.ts')],
    outfile: resolve(here, 'dist/statusline.js')
  })
]);

console.log('MCP build complete: mcp/dist/server.js, mcp/dist/statusline.js');
