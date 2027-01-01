import type { Clock } from '../../mcp/src/clock';
import { CommandError, type CommandRunner } from '../../mcp/src/runner';
import type { ProviderSnapshot, UsageWindow } from '../../mcp/src/providers/types';
import type { ServerDeps } from '../../mcp/src/tools';
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';

const HERE = dirname(fileURLToPath(import.meta.url));
export const REPO_ROOT = resolve(HERE, '..', '..');
export const SERVER_DIST = resolve(REPO_ROOT, 'mcp/dist/server.js');
export const STATUSLINE_DIST = resolve(REPO_ROOT, 'mcp/dist/statusline.js');

/** Builds the MCP bundle once if the dist artifacts are missing (tests may run before mcp:build). */
export function ensureMcpBuilt(): void {
  if (existsSync(SERVER_DIST) && existsSync(STATUSLINE_DIST)) {
    return;
  }
  execFileSync('node', [resolve(REPO_ROOT, 'mcp/build.mjs')], { stdio: 'ignore' });
}

export function fixedClock(nowIso: string, timeZone = 'UTC'): Clock {
  const instant = new Date(nowIso);
  return {
    now: () => new Date(instant.getTime()),
    timeZone: () => timeZone
  };
}

export function runnerReturning(stdout: string, stderr = ''): CommandRunner {
  return async () => ({ stdout, stderr });
}

export function runnerThrowing(error: CommandError): CommandRunner {
  return async () => {
    throw error;
  };
}

export function readFileMap(map: Record<string, string | null>) {
  return async (path: string): Promise<string | null> =>
    Object.prototype.hasOwnProperty.call(map, path) ? map[path] : null;
}

export function makeDeps(partial: Partial<ServerDeps> & { clock: Clock }): ServerDeps {
  return {
    clock: partial.clock,
    run: partial.run ?? runnerThrowing(new CommandError('ENOENT', { code: 'ENOENT' })),
    env: partial.env ?? {},
    readFile: partial.readFile ?? (async () => null)
  };
}

export function makeWindow(overrides: Partial<UsageWindow> = {}): UsageWindow {
  return {
    id: 'premium_interactions',
    label: 'Interações premium',
    unit: 'credits',
    used: 100,
    limit: 1500,
    remaining: 1400,
    resetAt: '2027-02-01T00:00:00.000Z',
    windowStart: '2027-01-01T00:00:00.000Z',
    unlimited: false,
    tokenBasedBilling: false,
    notes: [],
    ...overrides
  };
}

export function makeSnapshot(windows: UsageWindow[], overrides: Partial<ProviderSnapshot> = {}): ProviderSnapshot {
  return {
    providerId: 'copilot',
    providerLabel: 'GitHub Copilot',
    windows,
    dataCapturedAt: '2027-01-16T00:00:00.000Z',
    warnings: [],
    ...overrides
  };
}

export const COPILOT_SAMPLE = {
  copilot_plan: 'individual_pro',
  quota_reset_date: '2027-01-01',
  quota_reset_date_utc: '2027-01-01T00:00:00.000Z',
  quota_snapshots: {
    premium_interactions: {
      credits_used: 566,
      entitlement: 1500,
      has_quota: true,
      overage_count: 0,
      overage_permitted: true,
      percent_remaining: 62.2,
      quota_remaining: 933.6,
      remaining: 933,
      token_based_billing: false,
      unlimited: false
    }
  }
};
