import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { createMcpServer } from './createServer';

async function main(): Promise<void> {
  const server = createMcpServer();
  const transport = new StdioServerTransport();
  await server.connect(transport);
  // Never write to stdout: it carries the MCP protocol over stdio.
  process.stderr.write('token-tracker-mcp pronto (stdio).\n');
}

main().catch((error) => {
  process.stderr.write(`Falha ao iniciar token-tracker-mcp: ${String(error)}\n`);
  process.exit(1);
});
