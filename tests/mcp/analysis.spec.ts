import { describe, expect, it } from 'vitest';
import { analyzeBudget, analyzeProjection, analyzeRemaining } from '../../mcp/src/analysis';
import { fixedClock, makeSnapshot, makeWindow } from './helpers';

describe('analyzeRemaining', () => {
  it('derives remaining from used and limit', () => {
    const window = makeWindow({ used: 566, limit: 1500, remaining: 933 });
    const view = analyzeRemaining(window, makeSnapshot([window]), fixedClock('2026-12-20T00:00:00Z'));
    expect(view.remaining).toBe(934); // 1500 - 566 via domain quota helper
    expect(view.usedPercent).toBeCloseTo(37.73, 1);
  });
});

describe('analyzeBudget', () => {
  it('spreads remaining across days (mid-cycle)', () => {
    const window = makeWindow({ used: 500, limit: 1500, resetAt: '2027-01-11T00:00:00Z' });
    const view = analyzeBudget(window, makeSnapshot([window]), fixedClock('2027-01-01T00:00:00Z'));
    expect(view.daysRemaining).toBe(10);
    expect(view.budgetPerRemainingDay).toBeCloseTo(100, 5); // 1000 / 10
  });

  it('gives the whole remainder on the last day (<24h left)', () => {
    const window = makeWindow({ used: 1400, limit: 1500, resetAt: '2027-01-01T00:00:00Z' });
    const view = analyzeBudget(window, makeSnapshot([window]), fixedClock('2026-12-31T12:00:00Z'));
    expect(view.daysRemaining).toBe(1);
    expect(view.budgetPerRemainingDay).toBeCloseTo(100, 5); // all 100 remaining today
  });

  it('counts planned weekdays only', () => {
    // 2027-01-01 is a Friday; reset on the following Friday 2027-01-08.
    const window = makeWindow({ used: 0, limit: 500, resetAt: '2027-01-08T00:00:00Z' });
    const view = analyzeBudget(window, makeSnapshot([window]), fixedClock('2027-01-01T00:00:00Z'), {
      weekdaysOnly: true
    });
    // Fri 1, Mon 4, Tue 5, Wed 6, Thu 7, Fri 8 => 6 weekdays
    expect(view.plannedUsageDays).toBe(6);
    expect(view.budgetPerPlannedDay).toBeCloseTo(500 / 6, 5);
  });

  it('counts explicit planned dates within the cycle', () => {
    const window = makeWindow({ used: 0, limit: 300, resetAt: '2027-01-10T00:00:00Z' });
    const view = analyzeBudget(window, makeSnapshot([window]), fixedClock('2027-01-01T00:00:00Z'), {
      dates: ['2027-01-02', '2027-01-05', '2027-01-99', '2027-02-01']
    });
    expect(view.plannedUsageDays).toBe(2); // only the two valid in-range dates
    expect(view.budgetPerPlannedDay).toBeCloseTo(150, 5);
  });

  it('counts today as planned in the clock timezone late in the evening', () => {
    // 2027-01-02T01:00Z is still 22:00 of 2027-01-01 in America/Sao_Paulo.
    const window = makeWindow({ used: 0, limit: 300, resetAt: '2027-01-10T03:00:00Z' });
    const snapshot = makeSnapshot([window]);
    const planned = { dates: ['2027-01-01'] };
    const sao = analyzeBudget(window, snapshot, fixedClock('2027-01-02T01:00:00Z', 'America/Sao_Paulo'), planned);
    expect(sao.plannedUsageDays).toBe(1);
    expect(sao.budgetPerPlannedDay).toBeCloseTo(300, 5);
    // In UTC the same instant is already 2027-01-02, so that date is in the past.
    const utc = analyzeBudget(window, snapshot, fixedClock('2027-01-02T01:00:00Z', 'UTC'), planned);
    expect(utc.plannedUsageDays).toBe(0);
  });

  it('computes reset time from instants regardless of timezone', () => {
    const window = makeWindow({ resetAt: '2027-01-01T00:00:00.000Z' });
    const snapshot = makeSnapshot([window], { dataCapturedAt: '2026-12-31T23:00:00Z' });
    const utc = analyzeBudget(window, snapshot, fixedClock('2026-12-31T23:00:00Z', 'UTC'));
    const sao = analyzeBudget(window, snapshot, fixedClock('2026-12-31T23:00:00Z', 'America/Sao_Paulo'));
    // One hour left in both cases (instant math is timezone independent).
    expect(utc.timeToResetMs).toBe(sao.timeToResetMs);
    expect(utc.timeToResetMs).toBe(60 * 60 * 1000);
    // But the reset instant renders in local time: 21:00 of the previous day in BRT.
    expect(sao.resetAtLocal).toContain('31/12/2026');
    expect(sao.resetAtLocal).toContain('21:00');
    expect(utc.resetAtLocal).toContain('01/01/2027');
  });
});

describe('analyzeProjection', () => {
  const clock = fixedClock('2027-01-16T00:00:00Z');

  it('warns when quota will likely expire unused', () => {
    // Monthly window, half elapsed, barely used.
    const window = makeWindow({
      used: 100,
      limit: 1500,
      windowStart: '2027-01-01T00:00:00Z',
      resetAt: '2027-02-01T00:00:00Z'
    });
    const view = analyzeProjection(window, makeSnapshot([window]), clock);
    expect(view.hasEnoughData).toBe(true);
    expect(view.estimatedExhaustionAt).toBeNull();
    expect(view.projectedLeftover).toBeGreaterThan(0);
    expect(view.willExpireUnused).toBe(true);
    expect(view.assumptions.length).toBeGreaterThan(0);
  });

  it('projects exhaustion before reset at a heavy pace', () => {
    const window = makeWindow({
      used: 1200,
      limit: 1500,
      windowStart: '2027-01-01T00:00:00Z',
      resetAt: '2027-02-01T00:00:00Z'
    });
    const view = analyzeProjection(window, makeSnapshot([window]), clock);
    expect(view.hasEnoughData).toBe(true);
    expect(view.estimatedExhaustionAt).not.toBeNull();
    expect(view.willExpireUnused).toBe(false);
    expect(view.safetyStatus).toBe('risk');
  });

  it('refuses to guess with too little data (no usage yet)', () => {
    const window = makeWindow({ used: 0, windowStart: '2027-01-01T00:00:00Z', resetAt: '2027-02-01T00:00:00Z' });
    const view = analyzeProjection(window, makeSnapshot([window]), clock);
    expect(view.hasEnoughData).toBe(false);
    expect(view.reason).toContain('Nenhum consumo');
  });

  it('reports unlimited windows as not projectable', () => {
    const window = makeWindow({ unlimited: true, limit: null, remaining: null });
    const view = analyzeProjection(window, makeSnapshot([window]), clock);
    expect(view.hasEnoughData).toBe(false);
    expect(view.reason).toContain('ilimitada');
  });
});
