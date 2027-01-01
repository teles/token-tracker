import { describe, expect, it } from 'vitest';
import { copilotProvider } from '../../mcp/src/providers/copilot';
import { CommandError } from '../../mcp/src/runner';
import { COPILOT_SAMPLE, fixedClock, runnerReturning, runnerThrowing } from './helpers';

const clock = fixedClock('2026-12-20T00:00:00.000Z');

function ctx(run: ReturnType<typeof runnerReturning>) {
  return { clock, run, env: {}, readFile: async () => null };
}

describe('copilotProvider', () => {
  it('parses the documented sample into a credits window', async () => {
    const result = await copilotProvider.fetch(ctx(runnerReturning(JSON.stringify(COPILOT_SAMPLE))));
    expect(result.ok).toBe(true);
    const window = result.snapshot!.windows[0];
    expect(window.id).toBe('premium_interactions');
    expect(window.unit).toBe('credits');
    expect(window.used).toBe(566);
    expect(window.limit).toBe(1500);
    expect(window.remaining).toBe(933);
    expect(window.unlimited).toBe(false);
    expect(window.resetAt).toBe('2027-01-01T00:00:00.000Z');
    // Monthly window start derived from the reset instant.
    expect(window.windowStart).toBe('2026-12-01T00:00:00.000Z');
  });

  it('handles unlimited quota', async () => {
    const payload = {
      quota_reset_date_utc: '2027-01-01T00:00:00.000Z',
      quota_snapshots: { premium_interactions: { unlimited: true, credits_used: 42, entitlement: 0 } }
    };
    const result = await copilotProvider.fetch(ctx(runnerReturning(JSON.stringify(payload))));
    expect(result.ok).toBe(true);
    const window = result.snapshot!.windows[0];
    expect(window.unlimited).toBe(true);
    expect(window.limit).toBeNull();
    expect(window.remaining).toBeNull();
    expect(window.notes.join(' ')).toContain('ilimitada');
  });

  it('handles zero entitlement', async () => {
    const payload = {
      quota_reset_date_utc: '2027-01-01T00:00:00.000Z',
      quota_snapshots: { premium_interactions: { unlimited: false, credits_used: 0, entitlement: 0 } }
    };
    const result = await copilotProvider.fetch(ctx(runnerReturning(JSON.stringify(payload))));
    expect(result.ok).toBe(true);
    const window = result.snapshot!.windows[0];
    expect(window.limit).toBe(0);
    expect(window.remaining).toBe(0);
    expect(window.notes.join(' ')).toContain('entitlement zero');
  });

  it('flags token-based billing with a tokens unit', async () => {
    const payload = {
      quota_reset_date_utc: '2027-01-01T00:00:00.000Z',
      quota_snapshots: {
        premium_interactions: {
          unlimited: false,
          credits_used: 10,
          entitlement: 100,
          remaining: 90,
          token_based_billing: true
        }
      }
    };
    const result = await copilotProvider.fetch(ctx(runnerReturning(JSON.stringify(payload))));
    const window = result.snapshot!.windows[0];
    expect(window.unit).toBe('tokens');
    expect(window.tokenBasedBilling).toBe(true);
    expect(window.notes.join(' ')).toContain('tokens');
  });

  it('derives used from entitlement and remaining when credits_used is missing', async () => {
    const payload = {
      quota_reset_date_utc: '2027-01-01T00:00:00.000Z',
      quota_snapshots: { premium_interactions: { unlimited: false, entitlement: 1500, remaining: 933 } }
    };
    const result = await copilotProvider.fetch(ctx(runnerReturning(JSON.stringify(payload))));
    expect(result.ok).toBe(true);
    const window = result.snapshot!.windows[0];
    expect(window.used).toBe(567); // 1500 - 933, not 0
    expect(window.limit).toBe(1500);
    expect(window.remaining).toBe(933);
    expect(window.notes.join(' ')).toContain('credits_used');
  });

  it('fails instead of reporting a full quota when used and remaining are both missing', async () => {
    const payload = {
      quota_reset_date_utc: '2027-01-01T00:00:00.000Z',
      quota_snapshots: { premium_interactions: { unlimited: false, entitlement: 1500 } }
    };
    const result = await copilotProvider.fetch(ctx(runnerReturning(JSON.stringify(payload))));
    expect(result.ok).toBe(false);
    expect(result.snapshot).toBeUndefined();
    expect(result.error).toContain('credits_used');
    expect(result.error).toContain('premium_interactions');
  });

  it('returns a clear error for malformed JSON', async () => {
    const result = await copilotProvider.fetch(ctx(runnerReturning('not json')));
    expect(result.ok).toBe(false);
    expect(result.error).toContain('JSON');
  });

  it('returns a clear error when quota_snapshots is missing', async () => {
    const result = await copilotProvider.fetch(ctx(runnerReturning(JSON.stringify({ quota_reset_date_utc: '2027-01-01T00:00:00.000Z' }))));
    expect(result.ok).toBe(false);
    expect(result.error).toContain('quota_snapshots');
  });

  it('reports gh missing (ENOENT)', async () => {
    const result = await copilotProvider.fetch(
      ctx(runnerThrowing(new CommandError('not found', { code: 'ENOENT' })))
    );
    expect(result.ok).toBe(false);
    expect(result.error).toContain('não encontrado');
  });

  it('reports gh not authenticated', async () => {
    const result = await copilotProvider.fetch(
      ctx(runnerThrowing(new CommandError('fail', { code: 1, stderr: 'gh auth login required' })))
    );
    expect(result.ok).toBe(false);
    expect(result.error).toContain('autenticado');
  });

  it('reports gh timeout', async () => {
    const result = await copilotProvider.fetch(
      ctx(runnerThrowing(new CommandError('killed', { code: null, timedOut: true })))
    );
    expect(result.ok).toBe(false);
    expect(result.error).toContain('Tempo esgotado');
  });
});
