import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { chmod, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { ensureMcpBuilt, SERVER_DIST } from './helpers';

let workdir: string;
let client: Client;
let transport: StdioClientTransport;

const COPILOT_JSON = JSON.stringify({
  copilot_plan: 'individual_pro',
  quota_reset_date_utc: '2027-01-01T00:00:00.000Z',
  quota_snapshots: {
    premium_interactions: {
      credits_used: 566,
      entitlement: 1500,
      has_quota: true,
      remaining: 933,
      token_based_billing: false,
      unlimited: false
    }
  }
});

describe('end-to-end stdio server', () => {
  beforeAll(async () => {
    ensureMcpBuilt();
    workdir = await mkdtemp(join(tmpdir(), 'tt-e2e-'));

    // Fake `gh`: a chmod +x node script (shebang) that ignores args and prints the payload.
    const fakeGh = join(workdir, 'fake-gh.js');
    await writeFile(fakeGh, `#!/usr/bin/env node\nprocess.stdout.write(${JSON.stringify(COPILOT_JSON)});\n`);
    await chmod(fakeGh, 0o755);

    // Valid Claude data with a far-future reset.
    const claudeFile = join(workdir, 'claude.json');
    const future = Math.floor(Date.parse('2030-01-01T00:00:00Z') / 1000);
    await writeFile(
      claudeFile,
      JSON.stringify({
        capturedAt: new Date().toISOString(),
        rate_limits: { seven_day: { used_percentage: 30, resets_at: future } }
      })
    );

    transport = new StdioClientTransport({
      command: 'node',
      args: [SERVER_DIST],
      env: {
        ...(process.env as Record<string, string>),
        TOKEN_TRACKER_GH_BIN: fakeGh,
        TOKEN_TRACKER_CLAUDE_DATA_FILE: claudeFile,
        TOKEN_TRACKER_TZ: 'America/Sao_Paulo'
      }
    });

    client = new Client({ name: 'e2e-test', version: '0.0.0' });
    await client.connect(transport);
  }, 60_000);

  afterAll(async () => {
    await client?.close();
    await rm(workdir, { recursive: true, force: true });
  });

  it('lists the three Portuguese tools', async () => {
    const { tools } = await client.listTools();
    const names = tools.map((t) => t.name).sort();
    expect(names).toEqual(['posso_gastar_hoje', 'quanto_resta', 'vai_sobrar']);
  });

  it('calls quanto_resta and returns text + structured content', async () => {
    const result = await client.callTool({ name: 'quanto_resta', arguments: {} });
    const content = result.content as Array<{ type: string; text?: string }>;
    const text = content.find((c) => c.type === 'text')?.text ?? '';
    expect(text).toContain('GitHub Copilot');
    expect(text).toContain('Interações premium');
    expect(text).toContain('Claude Code');

    const structured = result.structuredContent as { provedores: Array<{ providerId: string; ok: boolean }> };
    expect(structured.provedores).toHaveLength(2);
    const copilot = structured.provedores.find((p) => p.providerId === 'copilot')!;
    expect(copilot.ok).toBe(true);
  });

  it('calls posso_gastar_hoje with planned weekdays', async () => {
    const result = await client.callTool({
      name: 'posso_gastar_hoje',
      arguments: { dias_uteis: true }
    });
    const structured = result.structuredContent as { ferramenta: string };
    expect(structured.ferramenta).toBe('posso_gastar_hoje');
  });
});
