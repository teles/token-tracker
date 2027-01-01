/**
 * Injectable clock so time-dependent logic (budgets, data age, window resets)
 * can be tested deterministically without touching the real wall clock.
 */
export interface Clock {
  now(): Date;
  /** IANA timezone used to render instants for the user, e.g. "America/Sao_Paulo". */
  timeZone(): string;
}

export function systemClock(timeZoneOverride?: string): Clock {
  const resolvedTimeZone =
    timeZoneOverride ||
    process.env.TOKEN_TRACKER_TZ ||
    Intl.DateTimeFormat().resolvedOptions().timeZone ||
    'UTC';

  return {
    now: () => new Date(),
    timeZone: () => resolvedTimeZone
  };
}
