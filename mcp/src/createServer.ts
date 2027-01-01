import { readFile as fsReadFile } from 'node:fs/promises';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { systemClock } from './clock';
import { execFileRunner } from './runner';
import { registerTools } from './register';
import type { ServerDeps } from './tools';

export async function readFileOrNull(path: string): Promise<string | null> {
  try {
    return await fsReadFile(path, 'utf8');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
      return null;
    }
    throw error;
  }
}

export function defaultDeps(): ServerDeps {
  return {
    clock: systemClock(),
    run: execFileRunner,
    env: process.env,
    readFile: readFileOrNull
  };
}

export function createMcpServer(deps: ServerDeps = defaultDeps()): McpServer {
  const server = new McpServer({
    name: 'token-tracker-mcp',
    version: '0.1.0'
  });
  registerTools(server, deps);
  return server;
}
