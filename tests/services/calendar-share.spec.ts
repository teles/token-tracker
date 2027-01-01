import {
  buildCalendarShareSvg,
  buildCalendarShareUrl,
  createCalendarSharePayload,
  decodeCalendarSharePayload,
  encodeCalendarSharePayload,
  type CalendarSharePayload
} from '@/services/calendar-share';
import type { CalendarDayModel } from '@/types/token-tracker';

function buildMockDays(): CalendarDayModel[] {
  const rawDays: Array<Omit<CalendarDayModel, 'isCurrentMonth' | 'isInCycle'>> = [
    { date: '2026-04-01', dayNumber: 1, weekdayIndex: 2, isPast: true, isFuture: false, isToday: false, isMeasurementDay: false, hasNote: false, hasEstimatedUsage: true, pastIntensity: 1 as const, planningState: 'off' as const },
    { date: '2026-04-02', dayNumber: 2, weekdayIndex: 3, isPast: true, isFuture: false, isToday: false, isMeasurementDay: false, hasNote: true, hasEstimatedUsage: false, pastIntensity: 2 as const, planningState: 'off' as const },
    { date: '2026-04-03', dayNumber: 3, weekdayIndex: 4, isPast: true, isFuture: false, isToday: false, isMeasurementDay: true, hasNote: false, hasEstimatedUsage: false, pastIntensity: 3 as const, planningState: 'off' as const },
    { date: '2026-04-04', dayNumber: 4, weekdayIndex: 5, isPast: false, isFuture: true, isToday: false, isMeasurementDay: false, hasNote: false, hasEstimatedUsage: false, pastIntensity: 0 as const, planningState: 'on' as const }
  ];

  return rawDays.map((day) => ({
    ...day,
    isCurrentMonth: true,
    isInCycle: true
  }));
}

function buildPayload(): CalendarSharePayload {
  return createCalendarSharePayload({
    language: 'pt-BR',
    accountName: 'Equipe <A>',
    cycleStart: '2026-04-01',
    resetDate: '2026-04-30',
    measurementDate: '2026-04-03',
    monthLabel: 'abril de 2026',
    summary: {
      consumedPercent: 42.5,
      remainingPercent: 57.5,
      plannedUsageDays: 11,
      safeDailyBudgetPlannedDays: 5.2,
      estimatedExhaustionDate: '2026-04-29',
      safetyStatus: 'attention'
    },
    days: buildMockDays()
  });
}

describe('calendar-share service', () => {
  it('encodes and decodes payload with schema validation', () => {
    const payload = buildPayload();
    const encoded = encodeCalendarSharePayload(payload);
    const decoded = decodeCalendarSharePayload(encoded);
    const rawJsonLength = JSON.stringify(payload).length;

    expect(encoded.length).toBeLessThan(rawJsonLength);

    expect(decoded).not.toBeNull();

    if (!decoded) {
      return;
    }

    expect(decoded.schemaVersion).toBe(1);
    expect(decoded.accountName).toBe('Equipe <A>');
    expect(decoded.summary.consumedPercent).toBe(42.5);
    expect(decoded.days.length).toBe(4);
  });

  it('keeps backward compatibility with legacy full-payload encoding', () => {
    const payload = buildPayload();
    const legacyEncoded = Buffer.from(JSON.stringify(payload), 'utf8')
      .toString('base64')
      .replace(/\+/g, '-')
      .replace(/\//g, '_')
      .replace(/=+$/g, '');
    const decoded = decodeCalendarSharePayload(legacyEncoded);

    expect(decoded).not.toBeNull();

    if (!decoded) {
      return;
    }

    expect(decoded.accountName).toBe(payload.accountName);
    expect(decoded.days.length).toBe(payload.days.length);
  });

  it('returns null for invalid payload encoding', () => {
    expect(decodeCalendarSharePayload('@@invalid@@')).toBeNull();
  });

  it('builds share URL with encoded payload', () => {
    const payload = buildPayload();
    const encoded = encodeCalendarSharePayload(payload);
    const url = buildCalendarShareUrl(encoded, 'https://token.example');

    expect(url.startsWith('https://token.example/share#data=')).toBe(true);
    expect(url.endsWith(encoded)).toBe(true);
  });

  it('builds svg image content for shared snapshot', () => {
    const payload = buildPayload();
    const svg = buildCalendarShareSvg(payload);

    expect(svg.startsWith('<svg')).toBe(true);
    expect(svg.includes('Equipe &lt;A&gt;')).toBe(true);
    expect(svg.includes('2026-04-01')).toBe(true);
    expect(svg.includes('2026-04-30')).toBe(true);
    expect(svg.includes('2026-04-03')).toBe(true);
  });
});
