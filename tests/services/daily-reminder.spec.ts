import {
  getDailyReminderTime,
  isDailyReminderEnabled,
  isDailyReminderTimeReached,
  isValidDailyReminderTime,
  markDailyReminderCaptured,
  markDailyReminderPrompted,
  setDailyReminderTime,
  setDailyReminderEnabled,
  shouldOpenDailyReminder
} from '@/services/daily-reminder';

class MemoryStorage implements Storage {
  private map = new Map<string, string>();

  get length(): number {
    return this.map.size;
  }

  clear(): void {
    this.map.clear();
  }

  getItem(key: string): string | null {
    return this.map.get(key) ?? null;
  }

  key(index: number): string | null {
    return Array.from(this.map.keys())[index] ?? null;
  }

  removeItem(key: string): void {
    this.map.delete(key);
  }

  setItem(key: string, value: string): void {
    this.map.set(key, value);
  }
}

describe('daily reminder service', () => {
  beforeEach(() => {
    Object.defineProperty(globalThis, 'localStorage', {
      value: new MemoryStorage(),
      configurable: true,
      writable: true
    });
  });

  it('opens reminder only once per account and day', () => {
    const firstCheck = shouldOpenDailyReminder({
      accountId: 'account-a',
      date: '2026-04-10',
      wasFutureUsagePlanned: true,
      hasMeasurementForDate: false
    });

    markDailyReminderPrompted('account-a', '2026-04-10');

    const secondCheck = shouldOpenDailyReminder({
      accountId: 'account-a',
      date: '2026-04-10',
      wasFutureUsagePlanned: true,
      hasMeasurementForDate: false
    });

    const otherAccountCheck = shouldOpenDailyReminder({
      accountId: 'account-b',
      date: '2026-04-10',
      wasFutureUsagePlanned: true,
      hasMeasurementForDate: false
    });

    expect(firstCheck).toBe(true);
    expect(secondCheck).toBe(false);
    expect(otherAccountCheck).toBe(true);
  });

  it('does not open reminder when day was not planned or already captured', () => {
    const notPlannedCheck = shouldOpenDailyReminder({
      accountId: 'account-a',
      date: '2026-04-10',
      wasFutureUsagePlanned: false,
      hasMeasurementForDate: false
    });

    markDailyReminderCaptured('account-a', '2026-04-10');

    const capturedCheck = shouldOpenDailyReminder({
      accountId: 'account-a',
      date: '2026-04-10',
      wasFutureUsagePlanned: true,
      hasMeasurementForDate: false
    });

    const measuredCheck = shouldOpenDailyReminder({
      accountId: 'account-a',
      date: '2026-04-10',
      wasFutureUsagePlanned: true,
      hasMeasurementForDate: true
    });

    expect(notPlannedCheck).toBe(false);
    expect(capturedCheck).toBe(false);
    expect(measuredCheck).toBe(false);
  });

  it('supports enabling and disabling reminder per account', () => {
    expect(isDailyReminderEnabled('account-a')).toBe(true);

    setDailyReminderEnabled('account-a', false);

    const disabledAccountCheck = shouldOpenDailyReminder({
      accountId: 'account-a',
      date: '2026-04-11',
      wasFutureUsagePlanned: true,
      hasMeasurementForDate: false
    });

    const otherAccountCheck = shouldOpenDailyReminder({
      accountId: 'account-b',
      date: '2026-04-11',
      wasFutureUsagePlanned: true,
      hasMeasurementForDate: false
    });

    setDailyReminderEnabled('account-a', true);

    const reenabledAccountCheck = shouldOpenDailyReminder({
      accountId: 'account-a',
      date: '2026-04-11',
      wasFutureUsagePlanned: true,
      hasMeasurementForDate: false
    });

    expect(disabledAccountCheck).toBe(false);
    expect(otherAccountCheck).toBe(true);
    expect(reenabledAccountCheck).toBe(true);
  });

  it('supports reminder time configuration per account', () => {
    expect(getDailyReminderTime('account-a')).toBe('09:00');
    expect(isValidDailyReminderTime('08:30')).toBe(true);
    expect(isValidDailyReminderTime('08:15')).toBe(false);

    const saved = setDailyReminderTime('account-a', '13:30');
    const invalidSave = setDailyReminderTime('account-a', '13:10');

    const beforeTime = isDailyReminderTimeReached('account-a', new Date('2026-04-12T13:29:00'));
    const atTime = isDailyReminderTimeReached('account-a', new Date('2026-04-12T13:30:00'));

    expect(saved).toBe(true);
    expect(invalidSave).toBe(false);
    expect(getDailyReminderTime('account-a')).toBe('13:30');
    expect(beforeTime).toBe(false);
    expect(atTime).toBe(true);
  });
});
