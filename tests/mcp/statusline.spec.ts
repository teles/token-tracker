import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { execFile } from 'node:child_process';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ensureMcpBuilt, STATUSLINE_DIST } from './helpers';

let workdir: string;

const SAMPLE_INPUT = JSON.stringify({
  model: { display_name: 'Opus' },
  rate_limits: {
    five_hour: { used_percentage: 23.5, resets_at: 1893456000 },
    seven_day: { used_percentage: 41.2, resets_at: 1893456000 },
    spend_limit: { used_percentage: 62.8, resets_at: 1893456000, used_usd: 314.12, limit_usd: 500, period: 'monthly' }
  },
  // Fields that must NOT be persisted:
  transcript_path: '/secret/path',
  session_id: 'abc'
});

function runStatusline(input: string, env: NodeJS.ProcessEnv, args: string[] = []): Promise<{ stdout: string }> {
  return new Promise((resolvePromise, reject) => {
    const child = execFile('node', [STATUSLINE_DIST, ...args], { env }, (error, stdout) => {
      if (error) {
        reject(error);
        return;
      }
      resolvePromise({ stdout });
    });
    child.stdin!.write(input);
    child.stdin!.end();
  });
}

describe('claude statusline helper', () => {
  beforeAll(async () => {
    ensureMcpBuilt();
    workdir = await mkdtemp(join(tmpdir(), 'tt-statusline-'));
  });

  afterAll(async () => {
    await rm(workdir, { recursive: true, force: true });
  });

  it('persists only the documented rate-limit fields atomically', async () => {
    const dataFile = join(workdir, 'claude.json');
    await runStatusline(SAMPLE_INPUT, { ...process.env, TOKEN_TRACKER_CLAUDE_DATA_FILE: dataFile });

    const saved = JSON.parse(await readFile(dataFile, 'utf8'));
    expect(saved.rate_limits.five_hour.used_percentage).toBe(23.5);
    expect(saved.rate_limits.spend_limit.used_usd).toBe(314.12);
    expect(typeof saved.capturedAt).toBe('string');
    // Sensitive / unrelated fields are not persisted.
    const serialized = JSON.stringify(saved);
    expect(serialized).not.toContain('transcript_path');
    expect(serialized).not.toContain('secret');
    expect(serialized).not.toContain('session_id');
  });

  it('passes stdin through to an existing status line command', async () => {
    const dataFile = join(workdir, 'claude2.json');
    const { stdout } = await runStatusline(SAMPLE_INPUT, { ...process.env, TOKEN_TRACKER_CLAUDE_DATA_FILE: dataFile }, [
      '--passthrough',
      'cat'
    ]);
    // `cat` echoes the original JSON back as the status line output.
    expect(stdout).toContain('rate_limits');
  });

  it('does not crash on malformed input', async () => {
    const dataFile = join(workdir, 'claude3.json');
    await expect(
      runStatusline('not json at all', { ...process.env, TOKEN_TRACKER_CLAUDE_DATA_FILE: dataFile })
    ).resolves.toBeDefined();
  });
});
