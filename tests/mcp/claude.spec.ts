import { describe, expect, it } from 'vitest';
import { claudeProvider } from '../../mcp/src/providers/claude';
import { fixedClock, readFileMap } from './helpers';

const DATA_FILE = '/tmp/claude-statusline.json';
const env = { TOKEN_TRACKER_CLAUDE_DATA_FILE: DATA_FILE };

function epoch(iso: string): number {
  return Math.floor(Date.parse(iso) / 1000);
}

function ctx(content: string | null, nowIso: string) {
  return {
    clock: fixedClock(nowIso),
    run: async () => ({ stdout: '', stderr: '' }),
    env,
    readFile: readFileMap({ [DATA_FILE]: content })
  };
}

describe('claudeProvider', () => {
  it('reads fresh rate-limit windows', async () => {
    const data = {
      capturedAt: '2027-01-16T00:00:00.000Z',
      rate_limits: {
        five_hour: { used_percentage: 20, resets_at: epoch('2027-01-16T02:00:00.000Z') },
        seven_day: { used_percentage: 40, resets_at: epoch('2027-01-20T00:00:00.000Z') }
      }
    };
    const result = await claudeProvider.fetch(ctx(JSON.stringify(data), '2027-01-16T00:30:00.000Z'));
    expect(result.ok).toBe(true);
    const five = result.snapshot!.windows.find((w) => w.id === 'five_hour')!;
    expect(five.unit).toBe('percent');
    expect(five.used).toBe(20);
    expect(five.remaining).toBe(80);
    expect(five.notes).toHaveLength(0);
  });

  it('maps spend_limit in USD when amounts are present', async () => {
    const data = {
      capturedAt: '2027-01-16T00:00:00.000Z',
      rate_limits: {
        spend_limit: {
          used_percentage: 50,
          resets_at: epoch('2027-02-01T00:00:00.000Z'),
          used_usd: 250,
          limit_usd: 500,
          period: 'monthly'
        }
      }
    };
    const result = await claudeProvider.fetch(ctx(JSON.stringify(data), '2027-01-16T00:05:00.000Z'));
    const spend = result.snapshot!.windows[0];
    expect(spend.unit).toBe('usd');
    expect(spend.used).toBe(250);
    expect(spend.limit).toBe(500);
    expect(spend.remaining).toBe(250);
  });

  it('marks stale data and already-reset windows', async () => {
    const data = {
      capturedAt: '2027-01-01T00:00:00.000Z',
      rate_limits: {
        five_hour: { used_percentage: 90, resets_at: epoch('2027-01-01T01:00:00.000Z') }
      }
    };
    // Now is far after both capture time and the window reset.
    const result = await claudeProvider.fetch(ctx(JSON.stringify(data), '2027-01-10T00:00:00.000Z'));
    const five = result.snapshot!.windows[0];
    const notes = five.notes.join(' ');
    expect(notes).toContain('já resetou');
    expect(notes).toContain('desatualizados');
  });

  it('errors clearly when the data file is missing', async () => {
    const result = await claudeProvider.fetch(ctx(null, '2027-01-16T00:00:00.000Z'));
    expect(result.ok).toBe(false);
    expect(result.error).toContain('Sem dados do Claude');
  });

  it('errors on malformed JSON', async () => {
    const result = await claudeProvider.fetch(ctx('{bad', '2027-01-16T00:00:00.000Z'));
    expect(result.ok).toBe(false);
    expect(result.error).toContain('inválido');
  });

  it('errors when no windows are recognized', async () => {
    const data = { capturedAt: '2027-01-16T00:00:00.000Z', rate_limits: {} };
    const result = await claudeProvider.fetch(ctx(JSON.stringify(data), '2027-01-16T00:00:00.000Z'));
    expect(result.ok).toBe(false);
    expect(result.error).toContain('Nenhuma janela');
  });
});
